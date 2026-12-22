/**
 * Pi's web search. Pure module: pass in fetch and (optionally) Firecrawl credentials.
 * Free path: Wikipedia + DuckDuckGo instant answers. Full web path: Firecrawl search when linked.
 */

export type SearchResult = { title: string; url: string; snippet: string; source: string };
export type SearchOutcome = { query: string; results: SearchResult[] };
export type FirecrawlConfig = { apiKey: string; lovableKey?: string | undefined };

const MAX_RESULTS = 5;
const UA = "PiPersonalCompanion/1.0 (private companion app)";

const TRIGGER =
  /\b(search|google|look\s*(it\s*)?up|internet|on the web|online|latest|news)\b|सर्च|गूगल|शोध|खोज|ढूंढ|ढूँढ|बातमी|खबर/i;

/** Real-time facts and current events: Pi looks these up on its own. */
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

async function getJson(fetchImpl: typeof fetch, url: string, init: RequestInit = {}, ms = 6000): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetchImpl(url, { ...init, signal: ctrl.signal });
    if (!res.ok) {
      console.warn(`[pi] search source failed [${res.status}]: ${(await res.text().catch(() => "")).slice(0, 200)}`);
      return null;
    }
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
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
      title: p.title ?? "",
      url: p.fullurl ?? `https://en.wikipedia.org/wiki/${encodeURIComponent(p.title ?? "")}`,
      snippet: (p.extract ?? "").replace(/\s+/g, " ").slice(0, 600),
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
  if (data.Answer) out.push({ title: data.Heading || query, url: `https://duckduckgo.com/?q=${encodeURIComponent(query)}`, snippet: String(data.Answer).slice(0, 400), source: "DuckDuckGo" });
  if (data.AbstractText && data.AbstractURL && !/wikipedia\.org/.test(data.AbstractURL)) {
    out.push({ title: data.Heading || query, url: data.AbstractURL, snippet: data.AbstractText.slice(0, 600), source: data.AbstractSource || hostOf(data.AbstractURL) });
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
      title: r.title ?? hostOf(r.url ?? ""),
      url: r.url ?? "",
      snippet: (r.description ?? "").slice(0, 500),
      source: hostOf(r.url ?? ""),
    }));
}

const POLLINATIONS_SEARCH_URL = "https://text.pollinations.ai/openai";
const POLLINATIONS_GROUNDED_MODELS = ["gemini", "searchgpt"] as const;

/** One-tap link so Abhiraj can see live Google results for the query himself. */
export function googleSearchUrl(query: string): string {
  return `https://www.google.com/search?q=${encodeURIComponent(query.trim())}`;
}

/** Zero-key search-grounded summary from Pollinations (no API key, no credits). */
async function pollinationsGrounded(query: string, fetchImpl: typeof fetch): Promise<SearchResult[]> {
  for (const model of POLLINATIONS_GROUNDED_MODELS) {
    const data = (await getJson(
      fetchImpl,
      POLLINATIONS_SEARCH_URL,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          stream: false,
          seed: Math.floor(Math.random() * 2_147_483_647),
          messages: [
            {
              role: "system",
              content:
                "You are a warm research helper. Use live web search to find current, true facts. Give a short, clear summary in 4 to 6 sentences with concrete details and dates. If you know source links, list up to 3 as plain URLs. If unsure, say so plainly.",
            },
            { role: "user", content: query },
          ],
        }),
      },
      8000,
    )) as { choices?: { message?: { content?: string } }[] } | null;
    const summary = data?.choices?.[0]?.message?.content?.trim();
    if (summary) {
      return [
        {
          title: `Live web summary for "${query}"`,
          url: googleSearchUrl(query),
          snippet: summary.replace(/\s+/g, " ").slice(0, 1200),
          source: "Google Search",
        },
      ];
    }
  }
  return [];
}

export async function webSearch(
  text: string,
  opts: { fetchImpl?: typeof fetch; firecrawl?: FirecrawlConfig | undefined } = {},
): Promise<SearchOutcome> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const query = searchQuery(text);
  const [grounded, full, wiki, duck] = await Promise.all([
    pollinationsGrounded(query, fetchImpl).catch(() => []),
    opts.firecrawl ? firecrawl(query, opts.firecrawl, fetchImpl).catch(() => []) : Promise.resolve([]),
    wikipedia(query, fetchImpl).catch(() => []),
    duckInstant(query, fetchImpl).catch(() => []),
  ]);
  const seen = new Set<string>();
  const results = [...grounded, ...duck.filter((r) => r.source === "DuckDuckGo"), ...full, ...wiki, ...duck]
    .filter((r) => (seen.has(r.url) ? false : (seen.add(r.url), true)))
    .slice(0, MAX_RESULTS);
  return { query, results };
}

/** What Pi is told about the search, appended to Abhiraj's latest message. */
export function searchNote(outcome: SearchOutcome): string {
  if (outcome.results.length === 0) {
    return `[You searched the web for "${outcome.query}" for Abhiraj, but nothing useful came back. Tell him gently, share only what you truly know, and never make up facts.]`;
  }
  const lines = outcome.results.map((r, i) => `${i + 1}. ${r.title} (${r.source}) ${r.url}: ${r.snippet}`);
  return `[You just ran a live Google-grounded web search for "${outcome.query}" for Abhiraj. Here is what came back:\n${lines.join("\n")}\nTell him what you found warmly, clearly and concisely in your loving big-brother voice, with soft emojis, no technical jargon and no lists. When a source link truly helps him check it, share it as one clean clickable markdown link like [source](url); otherwise keep it simple. Stay true to these results; if they don't fully answer him, say so gently instead of guessing.]`;
}
