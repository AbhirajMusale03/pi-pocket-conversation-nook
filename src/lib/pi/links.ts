/**
 * Reads the music/video links Abhiraj shares (YouTube, Spotify, SoundCloud, Vimeo, any web page)
 * so Pi knows what they are. Pure module: pass in fetch; used by the server route.
 */
import type { LinkContext } from "./convert";
import { cleanText, readWebPage } from "./search";
import { safeEncodeURIComponent } from "./uri";

const URL_RE = /https?:\/\/[^\s<>"')]+/gi;
const MAX_LINKS = 3;
const MAX_HTML_BYTES = 400_000;

function isPublicHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    const h = u.hostname.toLowerCase();
    if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) return false;
    if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h)) return false;
    if (h.startsWith("[")) return false; // IPv6 literals
    return true;
  } catch {
    return false;
  }
}

export function extractUrls(text: string): string[] {
  const found = text.match(URL_RE) ?? [];
  return [...new Set(found.map((u) => u.replace(/[.,!?;:]+$/, "")))].filter(isPublicHttpUrl).slice(0, MAX_LINKS);
}

type Platform = { name: string; oembed?: (url: string) => string; watchable?: boolean; kind: "music" | "video" | "page" };

export function platformOf(rawUrl: string): Platform {
  let host = "";
  try {
    host = new URL(rawUrl).hostname.replace(/^www\.|^m\./, "");
  } catch {
    return { name: "link", kind: "page" };
  }
  const enc = safeEncodeURIComponent;
  if (host === "music.youtube.com")
    return { name: "YouTube Music", kind: "music", watchable: true, oembed: (u) => `https://www.youtube.com/oembed?format=json&url=${enc(u.replace("music.youtube.com", "www.youtube.com"))}` };
  if (host === "youtube.com" || host === "youtu.be")
    return { name: "YouTube", kind: "video", watchable: true, oembed: (u) => `https://www.youtube.com/oembed?format=json&url=${enc(u)}` };
  if (host === "open.spotify.com")
    return { name: "Spotify", kind: "music", oembed: (u) => `https://open.spotify.com/oembed?url=${enc(u)}` };
  if (host === "soundcloud.com")
    return { name: "SoundCloud", kind: "music", oembed: (u) => `https://soundcloud.com/oembed?format=json&url=${enc(u)}` };
  if (host === "vimeo.com")
    return { name: "Vimeo", kind: "video", oembed: (u) => `https://vimeo.com/api/oembed.json?url=${enc(u)}` };
  if (host.endsWith("music.apple.com")) return { name: "Apple Music", kind: "music" };
  if (host.endsWith("jiosaavn.com")) return { name: "JioSaavn", kind: "music" };
  if (host.endsWith("gaana.com")) return { name: "Gaana", kind: "music" };
  if (host.endsWith("instagram.com")) return { name: "Instagram", kind: "video" };
  return { name: host, kind: "page" };
}

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

export function readMeta(html: string): Record<string, string> {
  const meta: Record<string, string> = {};
  const tagRe = /<meta\s+[^>]*>/gi;
  for (const tag of html.match(tagRe) ?? []) {
    const key = /(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase();
    const content = /content\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1];
    if (key && content && !(key in meta)) meta[key] = decodeEntities(content);
  }
  const title = /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1];
  if (title && !meta["title"]) meta["title"] = decodeEntities(title);
  return meta;
}

async function fetchWithTimeout(fetchImpl: typeof fetch, url: string, ms: number): Promise<Response | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetchImpl(url, {
      signal: ctrl.signal,
      headers: { "User-Agent": "Mozilla/5.0 (compatible; PersonalPi/1.0)", Accept: "text/html,application/json" },
      redirect: "follow",
    });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function readLimited(res: Response): Promise<string> {
  if (!res.body) return res.text();
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let out = "";
  let bytes = 0;
  while (bytes < MAX_HTML_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    out += decoder.decode(value, { stream: true });
  }
  void reader.cancel().catch(() => {});
  return out;
}

async function describe(url: string, fetchImpl: typeof fetch): Promise<string> {
  const platform = platformOf(url);
  const facts: string[] = [];

  if (platform.oembed) {
    const res = await fetchWithTimeout(fetchImpl, platform.oembed(url), 5000);
    if (res?.ok) {
      try {
        const data = (await res.json()) as { title?: string; author_name?: string; provider_name?: string };
        if (data.title) facts.push(`title "${data.title}"`);
        if (data.author_name) facts.push(`by ${data.author_name}`);
      } catch {
        /* fall through to page metadata */
      }
    }
  }

  // Any shared webpage is read as clean Markdown through Jina's zero-key reader.
  let pageText = "";
  if (platform.kind === "page") {
    pageText = await readWebPage(url, fetchImpl, 7000).catch(() => "");
    if (pageText) facts.push(`page text: ${pageText.slice(0, 900)}`);
  }

  if (!pageText) {
    const res = await fetchWithTimeout(fetchImpl, url, 6000);
    if (res?.ok && (res.headers.get("content-type") ?? "").includes("html")) {
      const meta = readMeta(await readLimited(res));
      const title = meta["og:title"] ?? meta["twitter:title"] ?? meta["title"];
      const desc = meta["og:description"] ?? meta["description"] ?? meta["twitter:description"];
      if (title && !facts.some((f) => f.includes(title))) facts.push(`title "${cleanText(title)}"`);
      if (desc) facts.push(`description: ${cleanText(desc).slice(0, 500)}`);
      const artist = meta["music:musician_description"] ?? meta["music:creator"];
      if (artist) facts.push(`artist ${cleanText(artist)}`);
    }
  }

  const what = platform.kind === "music" ? "a song/music link" : platform.kind === "video" ? "a video link" : "a link";
  if (facts.length === 0) {
    return `[Abhiraj shared ${what} from ${platform.name}: ${url} — you couldn't open its details, so ask him what it is and how it makes him feel.]`;
  }
  return `[Abhiraj shared ${what} from ${platform.name}: ${url} — ${facts.join(", ")}. Respond to it like you just listened/watched together, but don't invent details beyond these.]`;
}

export async function readLinks(text: string, fetchImpl: typeof fetch = fetch): Promise<LinkContext> {
  const urls = extractUrls(text);
  if (urls.length === 0) return { notes: [], videoUrls: [] };
  const notes = await Promise.all(urls.map((u) => describe(u, fetchImpl).catch(() => `[Abhiraj shared a link: ${u}]`)));
  const videoUrls = urls.filter((u) => platformOf(u).watchable);
  return { notes, videoUrls };
}
