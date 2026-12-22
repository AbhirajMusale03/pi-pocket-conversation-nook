/**
 * Pi's zero-key web research engine. Pure module: pass in fetch.
 * Direct Google Search through Jina's clean Markdown reader, plus clean JSON/XML fallbacks:
 * Google News RSS, Wikipedia Search API and DuckDuckGo Instant Answer API.
 * Raw HTML (<!doctype html> or <html) is always discarded and never shown.
 */

export type SearchResult = { title: string; url: string; snippet: string; source: string };
export type SearchOutcome = { query: string; results: SearchResult[] };
export type FirecrawlConfig = { apiKey: string; lovableKey?: string | undefined };

const MAX_RESULTS = 5;
const UA = "PiPersonalCompanion/1.0 (private companion app)";
const JINA_READER = "https://r.jina.ai/";
const READER_HEADERS: Record<string, string> = {
  "User-Agent": UA,
  Accept: "text/markdown, text/plain;q=0.9, */*;q=0.5",
  "X-Return-Format": "markdown",
};

const TRIGGER =
  /\b(search|google|look\s*(it\s*)?up|internet|on the web|online|latest|news)\b|सर्च|गूगल|शोध|खोज|ढूंढ|ढूँढ|बातमी|खबर/i;

/** Real-time facts and current events: Pi needs live research for these. */
const REALTIME =
  /\b(current|currently|right now|today's|tonight|breaking|live|recent|recently|this (week|month|year)|update|updates|score|scores|match|matches|weather|temperature|forecast|price|prices|cost|rate|rates|stock|stocks|market|result|results|schedule|timetable|exam|exams|syllabus|admission|cutoff|merit list|release date|launch date|2025|2026|2027)\b|आज|आताच|सध्याच|हवामान|बातमी|खबर|निकाल/i;

/** Study topics and specific factual queries. */
const FACTUAL =
  /\b(who is|who was|what is|what are|where is|when is|when was|when will|which is|how many|how much|how old|tell me about|explain|define|meaning of|difference between|how does|how do|how to|why does|why do|compare|vs\.?)\b|कोण आहे|काय आहे|कधी आहे|कुठे आहे|कसे|का\b/i;

/** Heart-to-heart words: don't interrupt these with a web search unless he asked. */
const EMOTIONAL =
  /\b(i feel|i'm feeling|feeling|heart|sad|lonely|happy|love|miss (you|him|her)|my (dream|day|mood|life)|your (day|mood|favourite|favorite)|good morning|good night)\b/i;

/** True when Abhiraj asks Pi to look something up, or asks about live facts, current events or study topics. */
export function wantsSearch(text: string): boolean {
  if (TRIGGER.test(text)) return true;
  if (EMOTIONAL.test(text)) return false;
  return REALTIME.test(text) || FACTUAL.test(text);
}

const FILLER =
  /\b(hey|hi|hello|pi|please|pls|plz|can you|could you|would you|will you|for me|search(ing)?|google|look\s*(it\s*)?up|on (the )?(google|internet|web)|online|internet|tell me|let me know|bhai|bro|yaar|karo|kar|kardo|na|zara|about|for|and|then)\b/gi;

/** Turns a chatty message into a short search query. */
export function searchQuery(text: string): string {
  const cleaned = text
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, " ")
    .replace(/सर्च|गूगल|करो|कर दो|शोधा|खोजो|ढूंढो|ढूँढो/g, " ")
    .replace(FILLER, " ")
    .replace(/[?!.,;:"'()[\]{}]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  return cleaned.length >= 2 ? cleaned : text.trim().slice(0, 120);
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "web";
  }
}

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ");
}

const HTML_DOC = /<!doctype\s+html\b|<html[\s>]/i;
const HTML_TAG = /<\/?[a-z][^>]*>/gi;

/** True when the text contains a raw HTML document. */
export function hasRawHtml(value: string): boolean {
  return HTML_DOC.test(value);
}

/** Removes HTML tags and entities from a short text. Raw HTML documents become empty. */
export function cleanText(value: string): string {
  if (!value) return "";
  if (hasRawHtml(value)) return "";
  const withoutBlocks = value.replace(/<(script|style|noscript)[^>]*>[\s\S]*?<\/\1>/gi, " ");
  return decodeEntities(withoutBlocks.replace(HTML_TAG, " "))
    .replace(/[ \t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Discards raw HTML from a reply so <!doctype html> or <html> never shows in the chat bubble. */
export function stripRawHtml(text: string): string {
  if (!text || !hasRawHtml(text)) return text;
  const match = HTML_DOC.exec(text);
  if (!match) return text;
  const before = cleanText(text.slice(0, match.index));
  return before.length >= 12 ? before : "";
}

async function getText(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit = {},
  ms = 7000,
): Promise<string | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetchImpl(url, { ...init, signal: ctrl.signal });
    if (!res.ok) {
      console.warn(`[pi] reader failed [${res.status}]: ${url.slice(0, 120)}`);
      return null;
    }
    const text = await res.text();
    if (!text || hasRawHtml(text)) return null;
    return text;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function getJson(fetchImpl: typeof fetch, url: string, init: RequestInit = {}, ms = 6000): Promise<unknown> {
  const text = await getText(fetchImpl, url, init, ms);
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** One-tap link so Abhiraj can see live Google results for the query himself. */
export function googleSearchUrl(query: string): string {
  return `https://www.google.com/search?q=${encodeURIComponent(query.trim())}`;
}

/** Jina's zero-key clean Markdown reader for any public URL (Google Search or a shared webpage). */
export function jinaReaderUrl(target: string): string {
  return `${JINA_READER}${target}`;
}

/** Reads a webpage as clean Markdown text through Jina. Returns empty on failures or raw HTML. */
export async function readWebPage(url: string, fetchImpl: typeof fetch = fetch, ms = 7000): Promise<string> {
  if (!/^https?:\/\//i.test(url)) return "";
  const markdown = await getText(fetchImpl, jinaReaderUrl(url), { headers: READER_HEADERS }, ms);
  if (!markdown) return "";
  return cleanText(markdown).slice(0, 1400);
}

function isGoogleInternal(url: string): boolean {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "").toLowerCase();
    return /(^|\.)google\.[a-z.]+$/.test(host) || host.endsWith("googleusercontent.com") || host.endsWith("gstatic.com");
  } catch {
    return true;
  }
}

/** Direct Google Search results and clean webpage text via Jina's reader. Zero API key. */
async function jinaGoogle(query: string, fetchImpl: typeof fetch): Promise<SearchResult[]> {
  const markdown = await getText(
    fetchImpl,
    jinaReaderUrl(googleSearchUrl(query)),
    { headers: READER_HEADERS },
    9000,
  );
  if (!markdown) return [];

  const links: { title: string; url: string; snippet: string }[] = [];
  const seen = new Set<string>();
  const linkRe = /\[([^\]\n]{3,180})\]\((https?:\/\/[^)\s]+)\)/g;
  let match: RegExpExecArray | null;
  while ((match = linkRe.exec(markdown)) && links.length < 3) {
    const title = cleanText(match[1] ?? "").slice(0, 160);
    const url = (match[2] ?? "").replace(/[).,]+$/, "");
    if (!title || !url || isGoogleInternal(url) || seen.has(url)) continue;
    seen.add(url);
    const after = markdown.slice(match.index + match[0].length, match.index + match[0].length + 500);
    links.push({ title, url, snippet: cleanText(after).slice(0, 500) });
  }

  if (links.length === 0) {
    const overview = cleanText(markdown);
    if (overview.length < 40) return [];
    return [
      {
        title: `Google Search overview for "${query}"`,
        url: googleSearchUrl(query),
        snippet: overview.slice(0, 900),
        source: "Google Search",
      },
    ];
  }

  // Read the top results with the clean Markdown reader so Pi has real webpage text.
  return Promise.all(
    links.map(async (link, index) => {
      const page = index < 2 ? await readWebPage(link.url, fetchImpl, 6500).catch(() => "") : "";
      const snippet = cleanText(page || link.snippet || link.title).slice(0, 800);
      return { title: link.title, url: link.url, snippet, source: hostOf(link.url) };
    }),
  );
}

function xmlTag(block: string, tag: string): string {
  const match = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i").exec(block);
  return (match?.[1] ?? "")
    .replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/, "$1")
    .trim();
}

/** Clean JSON/XML fallback: Google News RSS headlines (zero API key). */
async function googleNews(query: string, fetchImpl: typeof fetch): Promise<SearchResult[]> {
  const params = new URLSearchParams({ q: query, hl: "en-IN", gl: "IN", ceid: "IN:en" });
  const xml = await getText(
    fetchImpl,
    `https://news.google.com/rss/search?${params}`,
    { headers: { "User-Agent": UA, Accept: "application/rss+xml, application/xml, text/xml" } },
    6000,
  );
  if (!xml) return [];
  const items = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? [];
  const out: SearchResult[] = [];
  for (const item of items.slice(0, 4)) {
    const title = cleanText(xmlTag(item, "title")).slice(0, 180);
    let link = xmlTag(item, "link");
    if (!/^https?:\/\//i.test(link)) {
      const guid = xmlTag(item, "guid");
      if (/^https?:\/\//i.test(guid)) link = guid;
    }
    if (!title || !/^https?:\/\//i.test(link)) continue;
    const snippet = cleanText(xmlTag(item, "description")).slice(0, 400) || title;
    out.push({ title, url: link, snippet, source: "Google News" });
  }
  return out;
}

async function wikipedia(query: string, fetchImpl: typeof fetch): Promise<SearchResult[]> {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    generator: "search",
    gsrsearch: query,
    gsrlimit: "3",
    prop: "extracts|info",
    exintro: "1",
    explaintext: "1",
    exsentences: "4",
    inprop: "url",
    utf8: "1",
    origin: "*",
  });
  const data = (await getJson(fetchImpl, `https://en.wikipedia.org/w/api.php?${params}`, {
    headers: { "User-Agent": UA, "Api-User-Agent": UA },
  })) as { query?: { pages?: Record<string, { title?: string; extract?: string; fullurl?: string; index?: number }> } } | null;
  const pages = Object.values(data?.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  return pages
    .filter((p) => p.title && p.extract)
    .map((p) => ({
      title: cleanText(p.title ?? ""),
      url: p.fullurl ?? `https://en.wikipedia.org/wiki/${encodeURIComponent(p.title ?? "")}`,
      snippet: cleanText(p.extract ?? "").slice(0, 600),
      source: "Wikipedia",
    }));
}

async function duckInstant(query: string, fetchImpl: typeof fetch): Promise<SearchResult[]> {
  const params = new URLSearchParams({ q: query, format: "json", no_html: "1", skip_disambig: "1" });
  const data = (await getJson(fetchImpl, `https://api.duckduckgo.com/?${params}`, {
    headers: { "User-Agent": UA },
  })) as { Answer?: string; AbstractText?: string; AbstractURL?: string; Heading?: string; AbstractSource?: string } | null;
  if (!data) return [];
  const out: SearchResult[] = [];
  if (data.Answer) {
    out.push({
      title: cleanText(data.Heading || query),
      url: `https://duckduckgo.com/?q=${encodeURIComponent(query)}`,
      snippet: cleanText(String(data.Answer)).slice(0, 400),
      source: "DuckDuckGo",
    });
  }
  if (data.AbstractText && data.AbstractURL && !/wikipedia\.org/.test(data.AbstractURL)) {
    out.push({
      title: cleanText(data.Heading || query),
      url: data.AbstractURL,
      snippet: cleanText(data.AbstractText).slice(0, 600),
      source: cleanText(data.AbstractSource || hostOf(data.AbstractURL)) || hostOf(data.AbstractURL),
    });
  }
  return out;
}

async function firecrawl(query: string, config: FirecrawlConfig, fetchImpl: typeof fetch): Promise<SearchResult[]> {
  const viaGateway = config.apiKey.startsWith("lovc_");
  if (viaGateway && !config.lovableKey) return [];
  const url = viaGateway ? "https://connector-gateway.lovable.dev/firecrawl/v2/search" : "https://api.firecrawl.dev/v2/search";
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (viaGateway) {
    headers["Authorization"] = `Bearer ${config.lovableKey}`;
    headers["X-Connection-Api-Key"] = config.apiKey;
  } else {
    headers["Authorization"] = `Bearer ${config.apiKey}`;
  }
  const data = (await getJson(
    fetchImpl,
    url,
    { method: "POST", headers, body: JSON.stringify({ query, limit: MAX_RESULTS }) },
    12000,
  )) as { data?: { web?: { url?: string; title?: string; description?: string }[] } } | null;
  return (data?.data?.web ?? [])
    .filter((r) => r.url && (r.title || r.description))
    .map((r) => ({
      title: cleanText(r.title ?? hostOf(r.url ?? "")),
      url: r.url ?? "",
      snippet: cleanText(r.description ?? "").slice(0, 500),
      source: hostOf(r.url ?? ""),
    }));
}

export async function webSearch(
  text: string,
  opts: { fetchImpl?: typeof fetch; firecrawl?: FirecrawlConfig | undefined } = {},
): Promise<SearchOutcome> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const query = searchQuery(text);
  const [google, news, full, wiki, duck] = await Promise.all([
    jinaGoogle(query, fetchImpl).catch(() => []),
    googleNews(query, fetchImpl).catch(() => []),
    opts.firecrawl ? firecrawl(query, opts.firecrawl, fetchImpl).catch(() => []) : Promise.resolve([]),
    wikipedia(query, fetchImpl).catch(() => []),
    duckInstant(query, fetchImpl).catch(() => []),
  ]);
  const seen = new Set<string>();
  const results = [...google, ...news, ...full, ...wiki, ...duck]
    .map((r) => ({
      title: cleanText(r.title).slice(0, 180),
      url: /^https?:\/\//i.test(r.url) ? r.url : "",
      snippet: cleanText(r.snippet).slice(0, 800),
      source: cleanText(r.source) || hostOf(r.url),
    }))
    .filter((r) => r.url && r.title && r.snippet && !hasRawHtml(`${r.title} ${r.snippet}`))
    .filter((r) => (seen.has(r.url) ? false : (seen.add(r.url), true)))
    .slice(0, MAX_RESULTS);
  return { query, results };
}

/** What Pi is told about the search, appended to Abhiraj's latest message. */
export function searchNote(outcome: SearchOutcome): string {
  if (outcome.results.length === 0) {
    return `[You searched Google and read real websites for "${outcome.query}" for Abhiraj, but nothing useful came back. Tell him gently, share only what you truly know, and never make up facts.]`;
  }
  const lines = outcome.results.map((r, i) => `${i + 1}. ${r.title} (${r.source}) ${r.url}: ${r.snippet}`);
  return `[You just researched "${outcome.query}" for Abhiraj via Google Search and read these real websites:\n${lines.join("\n")}\nTell him what you found warmly, clearly and concisely in your loving big-brother voice, with soft emojis, no technical jargon and no lists. Use only these real findings; if they don't fully answer him, say so gently instead of guessing. When a source link truly helps him check it, share it as one clean clickable markdown link like [source](url). Never output raw HTML, code tags, <!doctype html> or <html>.]`;
}

/** Told to Pi when Abhiraj asks for live research while the Google Search toggle is OFF. */
export function searchOffNote(query: string): string {
  return `[The 🌐 Google Search toggle is OFF right now, and Abhiraj asked for real-world or current information about "${query}". Do NOT guess, invent or pretend to know. Warmly and honestly ask him to turn ON the 🌐 Google Search button below so you can search Google live and read real websites for him. A subtle one-tap "🌐 Turn On Google Search & Research" button appears right inside your reply, so keep your answer short, honest and loving. Never output raw HTML.]`;
}
