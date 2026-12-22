/**
 * Pi's zero-key web research engine. Pure module: pass in fetch.
 * Zero-key sources, run in parallel:
 *  - Wikipedia Search API + Summary REST API (clean JSON, CORS-friendly),
 *  - DuckDuckGo Instant Answer JSON API (no_html=1, related topics included),
 *  - Jina Markdown reader over Google Search (plus Bing as a clean fallback),
 *  - Google News RSS, and optional Firecrawl through the connector gateway.
 * Raw HTML (<!doctype html> or <html) is always discarded and never shown.
 */

export type SearchResult = { title: string; url: string; snippet: string; source: string };
export type SearchOutcome = { query: string; results: SearchResult[] };
export type FirecrawlConfig = { apiKey: string; lovableKey?: string | undefined };

const MAX_RESULTS = 6;
const UA = "PiPersonalCompanion/1.0 (private companion app)";
const JINA_READER = "https://r.jina.ai/";
const WIKI_API = "https://en.wikipedia.org/w/api.php";
const WIKI_SUMMARY = "https://en.wikipedia.org/api/rest_v1/page/summary/";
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

const QUESTION_FILLER =
  /\b(who is|who was|who are|what is|what are|what was|where is|where was|when is|when was|when will|which is|how many|how much|how old|tell me about|explain|define|meaning of|difference between|compare)\b/gi;

const FILLER =
  /\b(hey|hi|hello|pi|please|pls|plz|can you|could you|would you|will you|for me|search(ing)?|google|look\s*(it\s*)?up|on (the )?(google|internet|web)|online|internet|tell me|let me know|bhai|bro|yaar|karo|kar|kardo|na|zara|about|for|and|then)\b/gi;

/** Turns a chatty message into a short search query. */
export function searchQuery(text: string): string {
  const cleaned = text
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, " ")
    .replace(/सर्च|गूगल|करो|कर दो|शोधा|खोजो|ढूंढो|ढूँढो/g, " ")
    .replace(QUESTION_FILLER, " ")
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
  ms = 6000,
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

async function getJson(fetchImpl: typeof fetch, url: string, init: RequestInit = {}, ms = 5500): Promise<unknown> {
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

/** Clean Bing search link used as a zero-key fallback when Google blocks the reader. */
export function bingSearchUrl(query: string): string {
  return `https://www.bing.com/search?q=${encodeURIComponent(query.trim())}`;
}

/** Jina's zero-key clean Markdown reader for any public URL (Google Search or a shared webpage). */
export function jinaReaderUrl(target: string): string {
  return `${JINA_READER}${target}`;
}

/** Reads a webpage as clean Markdown text through Jina. Returns empty on failures or raw HTML. */
export async function readWebPage(url: string, fetchImpl: typeof fetch = fetch, ms = 6000): Promise<string> {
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

function isBingInternal(url: string): boolean {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "").toLowerCase();
    return host === "bing.com" || host.endsWith(".bing.com") || host === "go.microsoft.com" || host.endsWith("bing.net");
  } catch {
    return true;
  }
}

/** Bing wraps results in bing.com/ck/a?…&u=a1<base64url>. Decode back to the real source URL. */
export function resolveResultUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (/(^|\.)bing\.com$/i.test(parsed.hostname) && parsed.pathname.startsWith("/ck/a")) {
      const raw = parsed.searchParams.get("u") ?? "";
      if (raw.startsWith("a1")) {
        const b64 = raw.slice(2).replace(/-/g, "+").replace(/_/g, "/");
        const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
        const decoded = atob(padded);
        if (/^https?:\/\//i.test(decoded)) return decoded;
      }
    }
  } catch {
    /* keep the original URL */
  }
  return url;
}

/** Google/DuckDuckGo "sorry" or captcha pages must never reach Pi as facts. */
const SEARCH_BLOCKED =
  /google\.[a-z.]+\/sorry|unusual traffic|not a robot|select all squares|complete the following challenge|enablejs|target url returned error (401|403|429|500|502|503)|before you continue to google|please verify you are a human/i;

const SEARCH_NAV =
  /^(skip to content|accessibility feedback|images|videos|maps|news|web|all|more|tools|sign in|share|feedback|next|previous|shopping|flights|travel|copilot|ai mode)$/i;

const BREADCRUMB_TITLE = /^(?:[a-z0-9-]+\.)+[a-z]{2,}\s|^https?:\/\/|\s›\s/i;

/**
 * Reads a search engine results page as clean Markdown through Jina and extracts
 * real source links with their snippets. Blocked/captcha pages return nothing.
 */
async function jinaSearch(
  engineUrl: string,
  query: string,
  engineName: string,
  fetchImpl: typeof fetch,
  isInternal: (url: string) => boolean,
): Promise<SearchResult[]> {
  const markdown = await getText(
    fetchImpl,
    jinaReaderUrl(engineUrl),
    { headers: READER_HEADERS },
    6500,
  );
  if (!markdown || SEARCH_BLOCKED.test(markdown)) return [];
  const body = markdown.replace(/^[\s\S]*?Markdown Content:\s*/i, "");

  const links: SearchResult[] = [];
  const seen = new Set<string>();
  const linkRe = /\[([^\]\n]{3,180})\]\((https?:\/\/[^)\s]+)\)/g;
  let match: RegExpExecArray | null;
  while ((match = linkRe.exec(body)) && links.length < 4) {
    const title = cleanText((match[1] ?? "").replace(/\*\*/g, "")).slice(0, 160);
    const url = resolveResultUrl((match[2] ?? "").replace(/[).,]+$/, ""));
    if (!title || !url || isInternal(url) || seen.has(url)) continue;
    if (SEARCH_NAV.test(title) || BREADCRUMB_TITLE.test(title)) continue;
    seen.add(url);
    const after = body.slice(match.index + match[0].length, match.index + match[0].length + 480);
    const firstChunk = after.split(/\n(?=\s*(?:\d+\.|#{1,6}\s|\[))/)[0] ?? after;
    const snippet = cleanText(firstChunk.replace(/\[[^\]]*\]\([^)]*\)/g, " ")).slice(0, 500);
    links.push({ title, url, snippet: snippet || title, source: hostOf(url) });
  }
  if (links.length > 0) return links;

  // No result links: keep only a clean text overview. Captcha/junk pages already returned above.
  const overview = cleanText(
    body
      .replace(/^Title:.*$/gim, "")
      .replace(/^URL Source:.*$/gim, "")
      .replace(/^Final URL:.*$/gim, "")
      .replace(/^Warning:.*$/gim, "")
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/^#{1,6}\s*/gm, ""),
  );
  if (overview.length < 60 || SEARCH_BLOCKED.test(overview)) return [];
  return [
    {
      title: `${engineName} overview for "${query}"`,
      url: engineName === "Google Search" ? googleSearchUrl(query) : engineUrl,
      snippet: overview.slice(0, 900),
      source: engineName,
    },
  ];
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
    5500,
  );
  if (!xml) return [];
  const items = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? [];
  const out: SearchResult[] = [];
  for (const item of items.slice(0, 3)) {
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

/**
 * Wikipedia Search API (list=search, format=json, origin=*) + Summary REST API.
 * Returns real encyclopedic facts with the canonical article link.
 */
async function wikipedia(query: string, fetchImpl: typeof fetch): Promise<SearchResult[]> {
  const params = new URLSearchParams({
    action: "query",
    list: "search",
    srsearch: query,
    srlimit: "2",
    format: "json",
    origin: "*",
    utf8: "1",
  });
  const data = (await getJson(fetchImpl, `${WIKI_API}?${params}`, {
    headers: { "User-Agent": UA, "Api-User-Agent": UA },
  })) as { query?: { search?: { title?: string; snippet?: string }[] } } | null;
  const hits = data?.query?.search ?? [];
  const out = await Promise.all(
    hits.slice(0, 2).map(async (hit): Promise<SearchResult | null> => {
      const title = cleanText(hit.title ?? "");
      if (!title) return null;
      const summary = (await getJson(
        fetchImpl,
        `${WIKI_SUMMARY}${encodeURIComponent(title.replace(/ /g, "_"))}?redirect=true`,
        { headers: { "User-Agent": UA, "Api-User-Agent": UA } },
      ).catch(() => null)) as
        | { extract?: string; description?: string; content_urls?: { desktop?: { page?: string } } }
        | null;
      const extract = cleanText(summary?.extract ?? summary?.description ?? hit.snippet ?? "");
      if (!extract) return null;
      return {
        title,
        url:
          summary?.content_urls?.desktop?.page ??
          `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`,
        snippet: extract.slice(0, 650),
        source: "Wikipedia",
      };
    }),
  );
  return out.filter((r): r is SearchResult => r !== null);
}

type DdgTopic = { Text?: string; FirstURL?: string; Topics?: DdgTopic[] };

function ddgTopics(topics: DdgTopic[] | undefined): DdgTopic[] {
  const flat: DdgTopic[] = [];
  for (const topic of topics ?? []) {
    if (topic.Topics?.length) flat.push(...ddgTopics(topic.Topics));
    else if (topic.Text && topic.FirstURL) flat.push(topic);
  }
  return flat;
}

/** DuckDuckGo Instant Answer JSON API (no_html=1): answer, abstract and related topics. */
async function duckInstant(query: string, fetchImpl: typeof fetch): Promise<SearchResult[]> {
  const params = new URLSearchParams({ q: query, format: "json", no_html: "1", skip_disambig: "1" });
  const data = (await getJson(fetchImpl, `https://api.duckduckgo.com/?${params}`, {
    headers: { "User-Agent": UA },
  })) as {
    Answer?: string;
    AbstractText?: string;
    AbstractURL?: string;
    Heading?: string;
    AbstractSource?: string;
    RelatedTopics?: DdgTopic[];
    Results?: DdgTopic[];
  } | null;
  if (!data) return [];
  const out: SearchResult[] = [];
  const ddgUrl = `https://duckduckgo.com/?q=${encodeURIComponent(query)}`;
  if (data.Answer) {
    out.push({
      title: cleanText(data.Heading || query),
      url: ddgUrl,
      snippet: cleanText(String(data.Answer)).slice(0, 400),
      source: "DuckDuckGo",
    });
  }
  if (data.AbstractText && data.AbstractURL) {
    out.push({
      title: cleanText(data.Heading || query),
      url: data.AbstractURL,
      snippet: cleanText(data.AbstractText).slice(0, 600),
      source: cleanText(data.AbstractSource || "") || hostOf(data.AbstractURL),
    });
  }
  for (const topic of [...(data.Results ?? []), ...ddgTopics(data.RelatedTopics)].slice(0, 2)) {
    const text = cleanText(topic.Text ?? "");
    const url = topic.FirstURL ?? "";
    if (!text || !/^https?:\/\//i.test(url)) continue;
    out.push({
      title: cleanText(topic.Text?.split(" - ")[0] ?? query).slice(0, 160),
      url,
      snippet: text.slice(0, 500),
      source: hostOf(url),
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
    10000,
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

  // All zero-key sources run in parallel so real live facts arrive before the model is called.
  const [google, bing, wiki, duck, news, full] = await Promise.all([
    jinaSearch(googleSearchUrl(query), query, "Google Search", fetchImpl, isGoogleInternal).catch(() => []),
    jinaSearch(bingSearchUrl(query), query, "Bing", fetchImpl, isBingInternal).catch(() => []),
    wikipedia(query, fetchImpl).catch(() => []),
    duckInstant(query, fetchImpl).catch(() => []),
    googleNews(query, fetchImpl).catch(() => []),
    opts.firecrawl ? firecrawl(query, opts.firecrawl, fetchImpl).catch(() => []) : Promise.resolve([]),
  ]);

  // Read the top real webpages with Jina so Pi gets actual article text, not just snippets.
  const web = [...google, ...bing].slice(0, 3);
  const enriched = await Promise.all(
    web.map(async (result, index) => {
      if (index >= 2 || result.source === "Google Search" || result.source === "Bing") return result;
      const page = await readWebPage(result.url, fetchImpl, 4000).catch(() => "");
      if (page.length < 40) return result;
      return { ...result, snippet: page.slice(0, 800) };
    }),
  );

  const seen = new Set<string>();
  const results = [...enriched, ...wiki, ...duck, ...full, ...news]
    .map((r) => ({
      title: cleanText(r.title).slice(0, 180),
      url: /^https?:\/\//i.test(r.url) ? r.url : "",
      snippet: cleanText(r.snippet).slice(0, 800),
      source: cleanText(r.source) || hostOf(r.url),
    }))
    .filter((r) => r.url && r.title && r.snippet && !hasRawHtml(`${r.title} ${r.snippet}`))
    .filter((r) => !SEARCH_BLOCKED.test(`${r.title} ${r.snippet}`))
    .filter((r) => (seen.has(r.url) ? false : (seen.add(r.url), true)))
    .slice(0, MAX_RESULTS);
  return { query, results };
}

function resultLines(outcome: SearchOutcome): string {
  return outcome.results
    .map(
      (r, i) =>
        `${i + 1}. ${r.title} — ${r.source}\n   URL: ${r.url}\n   Title: ${r.title}\n   Summary: ${r.snippet}`,
    )
    .join("\n");
}

/**
 * Live research block added to Pi's system prompt and user context, so OpenRouter
 * always receives the real facts and never says it sees no search results.
 */
export function liveSearchContext(outcome: SearchOutcome): string {
  if (outcome.results.length === 0) {
    return `[LIVE WEB SEARCH RESULTS]: A live web search for "${outcome.query}" ran just now, but no usable results came back. Tell Abhiraj gently that you could not find live results right now, share only what you truly know, and never invent facts or say you had no search tool.`;
  }
  return `[LIVE WEB SEARCH RESULTS]: Live web results fetched just now for "${outcome.query}" for Abhiraj:\n${resultLines(outcome)}\nThese are real live search results. Read them carefully and answer from them. When a source link helps him check it, share it as one clean clickable markdown link like [source](url). Never output raw HTML, code tags, <!doctype html> or <html>.`;
}

/** What Pi is told about the search, appended to Abhiraj's latest message. */
export function searchNote(outcome: SearchOutcome): string {
  if (outcome.results.length === 0) {
    return `[LIVE WEB SEARCH RESULTS]: A live web search for "${outcome.query}" ran just now, but no usable results came back. Tell Abhiraj gently that you could not find live results right now, share only what you truly know, and never invent facts or say you had no search tool.`;
  }
  return `[LIVE WEB SEARCH RESULTS]: You just researched "${outcome.query}" live for Abhiraj and these real websites were read:\n${resultLines(outcome)}\nTell him what you found warmly, clearly and concisely in your loving big-brother voice, with soft emojis, no technical jargon and no lists. Use only these real findings; if they don't fully answer him, say so gently instead of guessing. Never say you do not see any search results — they are right here in this message. When a source link truly helps him check it, share it as one clean clickable markdown link like [source](url). Never output raw HTML, code tags, <!doctype html> or <html>.`;
}

/** Told to Pi when Abhiraj asks for live research while the Google Search toggle is OFF. */
export function searchOffNote(query: string): string {
  return `[The 🌐 Google Search toggle is OFF right now, and Abhiraj asked for real-world or current information about "${query}". Do NOT guess, invent or pretend to know. Warmly and honestly ask him to turn ON the 🌐 Google Search button below so you can search Google live and read real websites for him. A subtle one-tap "🌐 Turn On Google Search & Research" button appears right inside your reply, so keep your answer short, honest and loving. Never output raw HTML.]`;
}
