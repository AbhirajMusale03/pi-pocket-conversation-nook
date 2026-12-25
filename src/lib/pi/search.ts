/**
 * Pi's zero-key research engine (Google Search & Knowledge Collector). Pure module: pass in fetch.
 *
 * Zero-key sources, run in parallel:
 *  - Google Search via the Jina Markdown reader (English/India locale) and Bing as a clean fallback,
 *  - Google News via the Jina Markdown reader (India English locale) and direct RSS as a fallback,
 *  - DuckDuckGo live web search via the Jina reader plus the Instant Answer JSON API,
 *  - Wikipedia Search + Summary REST APIs,
 *  - Fandom Wiki Search API (mediawiki api.php) with clean wikitext extracts,
 *  - optional Firecrawl through the connector gateway.
 *
 * Every query is converted to clean, focused English first (Marathi, Hinglish, voice typing and
 * phonetic names such as "डायरोथ / डायलॉग" become "Dyrroth Mobile Legends Bang Bang").
 * Non-English/Spanish spam and unrelated pages are discarded, and all facts are synthesized into
 * one cohesive brief that Pi keeps in mind across the conversation.
 */

import { istTimeSnapshot, wantsLiveTime } from "./awareness";

export type SearchResult = { title: string; url: string; snippet: string; source: string };
export type SearchOutcome = { query: string; results: SearchResult[]; brief?: string };
export type FirecrawlConfig = { apiKey: string; lovableKey?: string | undefined };

const MAX_RESULTS = 8;
const MAX_BRIEF_CHARS = 1000;
const UA = "PiPersonalCompanion/1.0 (private companion app)";
const JINA_READER = "https://r.jina.ai/";
const WIKI_API = "https://en.wikipedia.org/w/api.php";
const WIKI_SUMMARY = "https://en.wikipedia.org/api/rest_v1/page/summary/";
const READER_HEADERS: Record<string, string> = {
  "User-Agent": UA,
  Accept: "text/markdown, text/plain;q=0.9, */*;q=0.5",
  "X-Return-Format": "markdown",
};
const JSON_HEADERS: Record<string, string> = { "User-Agent": UA, Accept: "application/json" };

const TRIGGER =
  /\b(search|google|look\s*(it\s*)?up|internet|on the web|online|latest|news|batao|bata\s*do|bata\s*de)\b|सर्च|गूगल|गुगल|शोध|खोज|ढूंढ|ढूँढ|बातमी|खबर|सांग|बद्दल|माहिती/i;

/** Real-time facts and current events: Pi needs live research for these. */
const REALTIME =
  /\b(current|currently|right now|today's|tonight|breaking|live|recent|recently|this (week|month|year)|update|updates|score|scores|match|matches|weather|temperature|forecast|price|prices|cost|rate|rates|stock|stocks|market|result|results|schedule|timetable|exam|exams|syllabus|admission|cutoff|merit list|release date|launch date|2025|2026|2027)\b|\b(?:what\s+(?:time|date|day)|which\s+day|current\s+(?:time|date)|today'?s?\s+(?:date|time)|time\s+now|date\s+today|day\s+today|clock)\b|आज|आताच|सध्याच|हवामान|बातमी|खबर|निकाल/i;

/** Study topics and specific factual queries. */
const FACTUAL =
  /\b(who is|who was|what is|what are|where is|when is|when was|when will|which is|how many|how much|how old|tell me about|explain|define|meaning of|difference between|how does|how do|how to|why does|why do|compare|vs\.?|lore|backstory|biography)\b|कोण आहे|काय आहे|कधी आहे|कुठे आहे|कसे|का\b|बद्दल|माहिती/i;

/** Heart-to-heart words: don't interrupt these with a web search unless he asked. */
const EMOTIONAL =
  /\b(i feel|i'm feeling|feeling|heart|sad|lonely|happy|love|miss (you|him|her)|my (dream|day|mood|life)|your (day|mood|favourite|favorite)|good morning|good night)\b/i;

/** True when Abhiraj asks Pi to look something up, or asks about live facts, current events or study topics. */
export function wantsSearch(text: string): boolean {
  if (TRIGGER.test(text)) return true;
  if (EMOTIONAL.test(text)) return false;
  return REALTIME.test(text) || FACTUAL.test(text);
}

/* ------------------------------------------------------------------ */
/* Clean English query extraction (Marathi, Hindi, Hinglish, voice)   */
/* ------------------------------------------------------------------ */

const DEVANAGARI_CONSONANTS: Record<string, string> = {
  क: "k", ख: "kh", ग: "g", घ: "gh", ङ: "ng",
  च: "ch", छ: "chh", ज: "j", झ: "jh", ञ: "ny",
  ट: "t", ठ: "th", ड: "d", ढ: "dh", ण: "n",
  त: "t", थ: "th", द: "d", ध: "dh", न: "n",
  प: "p", फ: "ph", ब: "b", भ: "bh", म: "m",
  य: "y", र: "r", ल: "l", व: "v", श: "sh", ष: "sh", स: "s", ह: "h",
  ळ: "l", क़: "q", ख़: "kh", ग़: "gh", ज़: "z", ड़: "r", ढ़: "rh", फ़: "f",
  क़: "q", ख़: "kh", ग़: "gh", ज़: "z", ड़: "r", ढ़: "rh", फ़: "f",
};

const DEVANAGARI_VOWELS: Record<string, string> = {
  अ: "a", आ: "aa", इ: "i", ई: "ee", उ: "u", ऊ: "oo", ऋ: "ri",
  ए: "e", ऐ: "ai", ओ: "o", औ: "au", ऑ: "o", ऍ: "e", ऎ: "e", ऒ: "o",
};

const DEVANAGARI_MATRAS: Record<string, string> = {
  "ा": "aa", "ि": "i", "ी": "ee", "ु": "u", "ू": "oo", "ृ": "ri",
  "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ॉ": "o", "ॅ": "e", "ॆ": "e", "ॊ": "o",
};

const DEVANAGARI_RANGE = /[\u0900-\u097F]/;

/** Romanizes Devanagari (Marathi/Hindi voice typing) into readable Latin letters. */
export function toLatin(text: string): string {
  const chars = Array.from(text.normalize("NFC"));
  let out = "";
  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i] ?? "";
    const next = chars[i + 1] ?? "";
    // Combined consonant + nukta (e.g. क़) is one sound.
    const combined = next === "\u093C" ? ch + next : ch;
    const consonant = DEVANAGARI_CONSONANTS[combined] ?? DEVANAGARI_CONSONANTS[ch];
    if (consonant) {
      if (combined !== ch) i += 1;
      const after = chars[i + 1] ?? "";
      if (after && DEVANAGARI_MATRAS[after] !== undefined) {
        out += consonant + (DEVANAGARI_MATRAS[after] ?? "");
        i += 1;
      } else if (after === "\u094D") {
        out += consonant;
        i += 1;
      } else if (after && DEVANAGARI_RANGE.test(after) && after !== "\u0902" && after !== "\u0901" && after !== "\u0903") {
        // Inherent 'a' only inside a word; word-final consonants stay crisp (डायरोथ -> dayaroth).
        out += consonant + "a";
      } else {
        out += consonant;
      }
      continue;
    }
    if (DEVANAGARI_VOWELS[ch] !== undefined) {
      out += DEVANAGARI_VOWELS[ch] ?? "";
      continue;
    }
    if (ch === "ं" || ch === "ँ") out += "n";
    else if (ch === "ः") out += "h";
    else if (ch === "ॐ") out += "om";
    else if (ch === "।" || ch === "॥" || ch === "\u200C" || ch === "\u200D") out += " ";
    else if (ch >= "०" && ch <= "९") out += String(ch.charCodeAt(0) - 0x0966);
    else if (ch === "\u094D" || ch === "\u093C") continue;
    else out += ch;
  }
  return out.replace(/\s+/g, " ").trim();
}

const DEV_WORD_START = "(?<![\\u0900-\\u097F])";
const DEV_WORD_END = "(?![\\u0900-\\u097F])";
const devWord = (pattern: string) => new RegExp(`${DEV_WORD_START}(?:${pattern})${DEV_WORD_END}`, "g");

/** Direct Marathi/Hindi wording -> clear English meaning, applied before romanization. */
const DEV_PHRASES: Array<[RegExp, string]> = [
  [/ताज्या?\s*(?:बातमी|बातम्या|खबर)|ताजी\s*(?:खबर|बातमी)|बातमी|बातम्या|खबर/g, " latest news "],
  [/हवामान|मौसम/g, " weather "],
  [/किंमत|किमत|भाव/g, " price "],
  [/निकाल|नतीजा/g, " result "],
  [/वेळापत्रक|टाइमटेबल/g, " schedule "],
  [/मोबाइल\s*लेजेंड्स|मोबाईल\s*लेजेंड्स/g, " Mobile Legends "],
  [/बँग\s*बँग|बांग\s*बांग/g, " Bang Bang "],
  [/कोण\s*आहेस?|कोण\s*आहेत/g, " who is "],
  [/काय\s*आहेस?|काय\s*आहेत/g, " what is "],
  [/कधी\s*आहे/g, " when "],
  [/कुठे\s*आहे/g, " where "],
  [/कसे\s*आहे|कसे|कसा|कशी/g, " how "],
  [/बद्दल|विषयी|बाबत/g, " about "],
  [/माहिती/g, " information "],
  [/सविस्तर/g, " details "],
  [/सांगा\s*का|सांगा|सांगू|सांग/g, " "],
  [/मला|माझ्या|माझी|माझं|थोडी|थोडं|थोडा|कृपया|प्लीज|द्या|दे/g, " "],
  [/आहेस|आहेत|आहे/g, " "],
  [/सर्च|गूगल|गुगल|शोधा|शोध|खोजा|खोज|ढूंढा|ढूंढ|ढूँढ/g, " "],
  [/डायलॉग्स|डायलॉग|संवाद/g, " dialogue "],
  [/आणि|व/g, " "],
  [devWord("चा|ची|चे|च्या"), " "],
  [devWord("का"), " why "],
];

/** Hinglish/Marathi-in-Latin wording -> clear English meaning. */
const LATIN_PHRASES: Array<[RegExp, string]> = [
  [/\b(?:ke\s*baare\s*(?:me|mein|m)?|ke\s*bare\s*(?:me|mein|m)?|baare\s*me|bare\s*me|baddal|vishayi|babat)\b/gi, " about "],
  [/\b(?:kaun\s*hai|kon\s*hai|kaun|kon)\b/gi, " who is "],
  [/\b(?:kya\s*hai|kya\s*he)\b/gi, " what is "],
  [/\b(?:kab\s*hai|kab)\b/gi, " when "],
  [/\b(?:kahan\s*hai|kaha\s*hai|kahan|kaha)\b/gi, " where "],
  [/\b(?:kase\s*aahe|kasa\s*aahe|kashi\s*aahe|kase\s*ahe|kaise\s*hai|kaisa\s*hai)\b/gi, " how is "],
  [/\b(?:kaise|kaisa|kasi|kese)\b/gi, " how "],
  [/\b(?:kyun|kyon|kyu)\b/gi, " why "],
  [/\b(?:taja\s*khabar|tazi\s*khabar|taja\s*news|latest\s*khabar|khabar|khabrein|khabarein)\b/gi, " latest news "],
  [/\b(?:mausam|mausum|havaman|havaamaan|havaaman)\b/gi, " weather "],
  [/\b(?:kimat|keemat|bhav)\b/gi, " price "],
  [/\b(?:natija|parinam)\b/gi, " result "],
  [/\b(?:timetable|samay\s*sarni)\b/gi, " schedule "],
  [/\b(?:mobile\s*legends?|mobile\s*legend)\b/gi, " Mobile Legends "],
  [/\bmlbb\b/gi, " Mobile Legends Bang Bang "],
  [/\b(?:dialogue|dialog|dailog|dayalog|dayalag|dlg)\b/gi, " dialogue "],
];

const QUESTION_FILLER =
  /\b(who is|who was|who are|what is|what are|what was|where is|where was|when is|when was|when will|which is|how is|how are|how many|how much|how old|tell me about|explain|define|meaning of|difference between|compare)\b/gi;

const FILLER =
  /\b(hey|hi|hello|pi|please|pls|plz|can you|could you|would you|will you|for me|search(ing)?|research(ing)?|google|look\s*(it\s*)?up|find\s*out|find|on (the )?(google|internet|web)|online|internet|tell me|let me know|again|regarding|regd|of|the|this|that|these|those|show|give|send|share|info|more|know|bhai|bro|yaar|zara|karo|kar do|kardo|kar|de do|dedo|dya|batao|bata do|bata de|bata|sanga|sang|cha|chi|che|chya|ahe|aahe|ahet|mala|majha|majhi|thoda|thodi|krupaya|na|about|for|and|then)\b/gi;

/** Ask words that describe the request rather than the subject: stripped so the query stays locked to the exact topic or person. */
const RESEARCH_NOISE = new Set([
  "personality", "personalities", "values", "genuine", "real", "real-life", "reallife",
  "story", "stories", "traits", "characteristics", "characteristic", "nature", "qualities",
  "behaviour", "behavior", "manner", "demeanor", "demeanour", "thorough", "detailed",
  "deep", "complete", "full", "briefly", "summary", "character", "characters",
]);

/** True when Abhiraj is asking about a real person, so the study leans into their life, values and story. */
const PERSON_ASK =
  /\b(who\s+(?:is|was|are)|biography|biographical|real[- ]life|personality|values|his life|her life|life story|life of|about\s+(?:a\s+|the\s+)?(?:person|man|woman|girl|boy|lady|guy)|person)\b/i;

/** Story, lore and character wording: points research at the fictional or narrative universe. */
const FICTIONAL_HINT =
  /\b(lore|backstory|character|characters|anime|manga|game|fandom|novel|movie|film|series|comics?|legend|myth|mythology)\b/i;

/** Live, time-sensitive wording: one fresh query is enough; no need to widen into study angles. */
const REALTIME_QUERY =
  /\b(latest|news|weather|temperature|forecast|price|prices|cost|rate|rates|stock|stocks|market|score|scores|match|matches|result|results|schedule|timetable|exam|exams|syllabus|admission|cutoff|merit|release|launch|today|tonight|current|currently|now)\b/i;

/** Generic angle words that never count as the locked subject in a result. */
const ANGLE_WORDS = new Set(["lore", "story", "biography", "personality", "values", "background", "explained", "history", "full"]);

/** Phonetic/voice-typing spellings mapped to the real English name. */
const DYRROTH_VARIANTS = new Set([
  "dyrroth", "dyaroth", "dayaroth", "daayaroth", "daiyaroth", "dairoth", "dayroth",
  "daroth", "diroth", "dirroth", "dyrath", "diaroth", "deyaroth", "dayaroth", "daiaroth",
  "dayarot", "dayaroth",
]);

const DIALOGUE_WORDS = new Set(["dialogue", "dialog", "dailog", "dayalog", "dayalag", "dlg", "dialogue.", "quotes"]);

/** Known Ars Goetia demon names, keyed by lowercase spelling, mapped to canonical English. */
const GOETIA_DEMONS: Record<string, string> = {
  aamon: "Aamon", agares: "Agares", aim: "Aim", alloces: "Alloces", amdusias: "Amdusias", amon: "Amon", amy: "Amy",
  andras: "Andras", andrealphus: "Andrealphus", andromalius: "Andromalius", asmoday: "Asmoday", astaroth: "Astaroth",
  bael: "Bael", balam: "Balam", barbatos: "Barbatos", bathin: "Bathin", beleth: "Beleth", belial: "Belial",
  berith: "Berith", bifrons: "Bifrons", botis: "Botis", buer: "Buer", bune: "Bune", caim: "Caim", cimejes: "Cimejes",
  crocell: "Crocell", dantalion: "Dantalion", decarabia: "Decarabia", eligos: "Eligos", focalor: "Focalor", foras: "Foras",
  forneus: "Forneus", furcas: "Furcas", furfur: "Furfur", gaap: "Gaap", gamigin: "Gamigin", glasya: "Glasya-Labolas",
  gremory: "Gremory", gusion: "Gusion", haagenti: "Haagenti", halphas: "Halphas", haures: "Haures", ipos: "Ipos",
  leraje: "Leraje", malphas: "Malphas", marax: "Marax", marbas: "Marbas", marchosias: "Marchosias", murmus: "Murmur",
  naberius: "Naberius", orias: "Orias", orobas: "Orobas", ose: "Ose", paimon: "Paimon", phenex: "Phenex", purson: "Purson",
  raum: "Raum", ronove: "Ronove", sabnock: "Sabnock", sallos: "Sallos", samigina: "Samigina", seere: "Seere",
  shax: "Shax", sitri: "Sitri", stolas: "Stolas", uvall: "Uvall", valefor: "Valefor", vapula: "Vapula",
  vassago: "Vassago", vepar: "Vepar", vine: "Vine", volac: "Volac", zagan: "Zagan", zepar: "Zepar",
};

function normalizePhoneticNames(tokens: string[]): { tokens: string[]; hasDyrroth: boolean } {
  let hasDyrroth = false;
  const mapped: string[] = [];
  for (const token of tokens) {
    const bare = token.toLowerCase().replace(/[^a-z]/g, "");
    if (DYRROTH_VARIANTS.has(bare)) {
      hasDyrroth = true;
      mapped.push("Dyrroth");
    } else {
      mapped.push(token);
    }
  }
  let out = mapped;
  if (hasDyrroth) {
    // "Dyrroth dialogue" style voice notes become the clean canonical research query.
    out = out.filter((token) => !DIALOGUE_WORDS.has(token.toLowerCase().replace(/[^a-z]/g, "")));
    const joined = out.join(" ");
    if (!/\bmobile\s*legends\b/i.test(joined)) {
      out = [...out, "Mobile", "Legends", "Bang", "Bang"];
    }
  }
  return { tokens: out, hasDyrroth };
}

/** Turns any chatty message (typed or voice-typed, Marathi/Hinglish/English) into a clean English search query. */
export function searchQuery(text: string): string {
  let query = text.replace(/https?:\/\/\S+/g, " ").replace(/[?!.,;:"'()[\]{}]+/g, " ");

  // 1. Translate known Marathi/Hindi words into clear English before romanizing the rest.
  for (const [pattern, replacement] of DEV_PHRASES) query = query.replace(pattern, replacement);
  const latinSource = /\p{Script=Devanagari}/u.test(query) ? toLatin(query) : query;
  let prepared = latinSource;
  for (const [pattern, replacement] of LATIN_PHRASES) prepared = prepared.replace(pattern, replacement);

  // 2. Strip emojis, question fillers and chatty words.
  prepared = prepared
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, " ")
    .replace(QUESTION_FILLER, " ")
    .replace(FILLER, " ")
    .replace(/[^A-Za-z0-9\s'-]/g, " ")
    .replace(/'s\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();

  // 3. Fix phonetic names (डायरोथ -> Dyrroth) and add the canonical universe when missing.
  let tokens = prepared.split(" ").filter(Boolean);
  // Drop standalone fruitless filler tokens left by transliteration.
  tokens = tokens.filter((t) => !/^(about|information|details)$/i.test(t) || tokens.length === 1);
  // Drop ask words like "personality" or "story" so the query stays locked to the exact subject.
  const focused = tokens.filter((t) => !RESEARCH_NOISE.has(t.toLowerCase()));
  if (focused.length > 0) tokens = focused;
  const normalized = normalizePhoneticNames(tokens);
  let outTokens = normalized.tokens;

  // 4. Known Ars Goetia demon names become a focused encyclopedia query.
  const goetiaToken = outTokens.find((token) => GOETIA_DEMONS[token.toLowerCase().replace(/[^a-z-]/g, "")]);
  if (goetiaToken) {
    const key = goetiaToken.toLowerCase().replace(/[^a-z-]/g, "");
    const canonical = GOETIA_DEMONS[key] ?? goetiaToken;
    const extras = outTokens
      .filter((token) => token !== goetiaToken && !/^(the|of|in|on|a|an|ars|goetia|demons?|devil|spirit)$/i.test(token))
      .slice(0, 1);
    outTokens = [canonical, "demon", ...extras, "Ars", "Goetia"];
  }

  // 5. Keep only 2 to 5 clean keyword words, never a full sentence.
  let words = outTokens.join(" ").replace(/\s+/g, " ").trim().split(" ").filter(Boolean).slice(0, 5);
  while (words.length > 2 && /^(in|on|of|about|for|and|the|a|an)$/i.test(words[words.length - 1] ?? "")) words.pop();
  let cleaned = words.join(" ").trim().slice(0, 140);

  if (cleaned.length >= 2) return cleaned;

  // Fallback: romanized or original text if everything got stripped.
  const fallback = toLatin(text).replace(/\s+/g, " ").trim().slice(0, 140);
  return fallback.length >= 2 ? fallback : text.trim().slice(0, 140);
}

export type ResearchKind = "person" | "fictional" | "topic" | "realtime";
export type ResearchPlan = { query: string; subject: string; kind: ResearchKind; angles: string[] };

/** Removes request words so the subject stays exactly the person or topic Abhiraj named. */
function subjectOfQuery(query: string): string {
  const kept = query.split(/\s+/).filter((token) => {
    const lower = token.toLowerCase();
    return Boolean(lower) && !RESEARCH_NOISE.has(lower) && !/^(lore|biography|backstory|person)$/i.test(lower);
  });
  return kept.join(" ").trim() || query.trim();
}

/**
 * Builds a context-locked research plan: one precise base query for the exact subject
 * plus up to two focused study angles, so Pi can learn the subject's real personality,
 * values and story from several sides before answering.
 */
export function researchPlan(text: string): ResearchPlan {
  const query = searchQuery(text);
  const lower = query.toLowerCase();
  const kind: ResearchKind = REALTIME_QUERY.test(lower)
    ? "realtime"
    : FICTIONAL_HINT.test(query)
      ? "fictional"
      : PERSON_ASK.test(text) || /^[A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2}$/.test(query)
        ? "person"
        : "topic";
  const subject = subjectOfQuery(query);
  const rawAngles =
    kind === "person"
      ? [`${subject} biography`, `${subject} personality values story`]
      : kind === "fictional"
        ? [`${subject} lore story`, `${subject} personality background`]
        : kind === "topic"
          ? [`${subject} explained`, `${subject} background story`]
          : [];
  const angles =
    kind !== "realtime" && subject.length >= 2
      ? [...new Set(rawAngles)].filter((angle) => angle.toLowerCase() !== lower).slice(0, 2)
      : [];
  return { query, subject, kind, angles };
}

/* ------------------------------------------------------------------ */
/* Shared helpers                                                      */
/* ------------------------------------------------------------------ */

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

/**
 * Keeps the main chat bubble clean: markdown links become their plain labels and bare URLs
 * are removed. Real clickable sources live inside the 🪷 View Pi's reflection pill.
 */
export function cleanReplyText(text: string): string {
  if (!text) return "";
  return text
    .replace(/!?\[([^\]\n]*)\]\(\s*(?:https?:\/\/|www\.)[^)\s]*\s*\)/gi, (_m, label: string) => {
      const clean = label.trim();
      return /^(?:https?:\/\/|www\.)/i.test(clean) ? "" : clean;
    })
    .replace(/(?:https?:\/\/|www\.)[^\s<>"')\]]+/gi, "")
    .replace(/\(\s*\)/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+([.,;:!?])/g, "$1")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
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

/** Google Search URL used for live research (English interface, India region). */
export function googleResearchUrl(query: string): string {
  return `https://www.google.com/search?q=${encodeURIComponent(query.trim())}&hl=en&gl=in`;
}

/** Google News RSS URL used for live research (India English edition). */
export function googleNewsSearchUrl(query: string): string {
  return `https://news.google.com/rss/search?q=${encodeURIComponent(query.trim())}&hl=en-IN&gl=IN&ceid=IN:en`;
}

/** DuckDuckGo HTML search URL used for live research through Jina. */
export function duckSearchUrl(query: string): string {
  return `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query.trim())}`;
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

function isDuckInternal(url: string): boolean {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "").toLowerCase();
    return host === "duckduckgo.com" || host.endsWith(".duckduckgo.com") || host === "go.microsoft.com";
  } catch {
    return true;
  }
}

/** Bing/Google/DuckDuckGo wrap results in redirect URLs. Decode back to the real source URL. */
export function resolveResultUrl(url: string): string {
  const normalized = url.startsWith("//") ? `https:${url}` : url;
  try {
    const parsed = new URL(normalized);
    if (/(^|\.)bing\.com$/i.test(parsed.hostname) && parsed.pathname.startsWith("/ck/a")) {
      const raw = parsed.searchParams.get("u") ?? "";
      if (raw.startsWith("a1")) {
        const b64 = raw.slice(2).replace(/-/g, "+").replace(/_/g, "/");
        const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
        const decoded = atob(padded);
        if (/^https?:\/\//i.test(decoded)) return decoded;
      }
    }
    if (/(^|\.)duckduckgo\.com$/i.test(parsed.hostname) && parsed.pathname.startsWith("/l/")) {
      const target = parsed.searchParams.get("uddg");
      if (target && /^https?:\/\//i.test(target)) return target;
    }
    if (/(^|\.)google\.[a-z.]+$/i.test(parsed.hostname) && parsed.pathname.startsWith("/url")) {
      const target = parsed.searchParams.get("q") ?? parsed.searchParams.get("url");
      if (target && /^https?:\/\//i.test(target)) return target;
    }
  } catch {
    /* keep the original URL */
  }
  return normalized;
}

/** Google/DuckDuckGo "sorry", captcha or challenge pages must never reach Pi as facts. */
const SEARCH_BLOCKED =
  /google\.[a-z.]+\/sorry|unusual traffic|not a robot|select all squares|complete the following challenge|enablejs|target url returned error (401|403|429|500|502|503)|before you continue to google|please verify you are a human|bots use duckduckgo|performing security verification|just a moment\.\.\.|checking your browser before accessing/i;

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
  const linkRe = /\[([^\]\n]{3,180})\]\(((?:https?:)?\/\/[^)\s]+)\)/g;
  let match: RegExpExecArray | null;
  while ((match = linkRe.exec(body)) && links.length < 5) {
    const title = cleanText((match[1] ?? "").replace(/\*\*/g, "")).slice(0, 160);
    const url = resolveResultUrl((match[2] ?? "").replace(/[).,]+$/, ""));
    if (!title || !url || isInternal(url) || seen.has(url)) continue;
    if (SEARCH_NAV.test(title) || BREADCRUMB_TITLE.test(title)) continue;
    seen.add(url);
    const after = body.slice(match.index + match[0].length, match.index + match[0].length + 480);
    const firstChunk = after.split(/\n(?=\s*(?:\d+\.|#{1,6}\s|\[))/)[0] ?? after;
    const snippet = cleanText(firstChunk.replace(/\[[^\]]*\]\([^)]*\)/g, " ")).slice(0, 600);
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

function parseNewsRss(xml: string): SearchResult[] {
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
    const snippet = cleanText(xmlTag(item, "description")).slice(0, 500) || title;
    out.push({ title, url: link, snippet, source: "Google News" });
  }
  return out;
}

/** Google News through the Jina reader (India English edition). */
async function googleNewsViaJina(query: string, fetchImpl: typeof fetch): Promise<SearchResult[]> {
  const body = await getText(
    fetchImpl,
    jinaReaderUrl(googleNewsSearchUrl(query)),
    { headers: READER_HEADERS },
    6000,
  );
  if (!body || SEARCH_BLOCKED.test(body) || !/<item[\s>]/i.test(body)) return [];
  return parseNewsRss(body);
}

/** Clean XML fallback: direct Google News RSS headlines (zero API key). */
async function googleNewsRss(query: string, fetchImpl: typeof fetch): Promise<SearchResult[]> {
  const xml = await getText(
    fetchImpl,
    googleNewsSearchUrl(query),
    { headers: { "User-Agent": UA, Accept: "application/rss+xml, application/xml, text/xml" } },
    5500,
  );
  if (!xml || SEARCH_BLOCKED.test(xml)) return [];
  return parseNewsRss(xml);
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
    srlimit: "3",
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
        snippet: extract.slice(0, 700),
        source: "Wikipedia",
      };
    }),
  );
  return out.filter((r): r is SearchResult => r !== null);
}

/* ------------------------------------------------------------------ */
/* Fandom Wiki Search API                                              */
/* ------------------------------------------------------------------ */

const FANDOM_WIKIS: Array<{ pattern: RegExp; host: string }> = [
  { pattern: /\b(mobile legends|mlbb|bang bang|dyrroth|silvanna|gusion|layla|ling)\b/i, host: "mobile-legends.fandom.com" },
  { pattern: /\b(genshin impact|genshin|teyvat)\b/i, host: "genshin-impact.fandom.com" },
  { pattern: /\b(honkai star rail|honkai|hsr)\b/i, host: "honkai-star-rail.fandom.com" },
  { pattern: /\b(one piece|luffy|zoro|sanji)\b/i, host: "onepiece.fandom.com" },
  { pattern: /\b(naruto|sasuke|itachi|kakashi)\b/i, host: "naruto.fandom.com" },
  { pattern: /\b(harry potter|hogwarts|voldemort)\b/i, host: "harry-potter.fandom.com" },
  { pattern: /\b(marvel|avengers|spider[- ]?man|iron man)\b/i, host: "marvel.fandom.com" },
  { pattern: /\b(dc comics|batman|superman|justice league)\b/i, host: "dc.fandom.com" },
  { pattern: /\b(valorant|jett|reyna)\b/i, host: "valorant.fandom.com" },
  { pattern: /\b(minecraft|creepers?)\b/i, host: "minecraft.fandom.com" },
  { pattern: /\b(free fire|booyah)\b/i, host: "free-fire.fandom.com" },
  { pattern: /\b(bgmi|battlegrounds mobile india)\b/i, host: "battlegrounds-mobile-india.fandom.com" },
  { pattern: /\b(clash royale|clash of clans)\b/i, host: "clashroyale.fandom.com" },
  { pattern: /\b(elden ring)\b/i, host: "eldenring.fandom.com" },
  { pattern: /\b(star wars|jedi|sith)\b/i, host: "starwars.fandom.com" },
  { pattern: /\b(pokemon|pokémon|pikachu)\b/i, host: "pokemon.fandom.com" },
];

/** Turns Fandom wikitext into readable English facts, preferring the Story/Lore section. */
export function cleanWikiText(raw: string): string {
  if (!raw) return "";
  let text = raw;
  const story = /==+\s*(?:Story|Lore|Biography|Background|Plot|Personality)\s*==+/i.exec(text);
  if (story) text = text.slice(story.index);
  text = text
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<ref[^>]*\/>/gi, " ")
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, " ");
  // Remove nested {{templates}} and {|tables|}.
  let prev = "";
  while (prev !== text) {
    prev = text;
    text = text.replace(/\{\{[^{}]*\}\}/g, " ");
  }
  text = text
    .replace(/\{\|[\s\S]*?\|\}/g, " ")
    .replace(/\[\[(?:File|Image|Video):[^\]]*\]\]/gi, " ")
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/\[https?:\/\/\S+\s+([^\]]+)\]/g, "$1")
    .replace(/\[https?:\/\/\S+\]/g, " ")
    .replace(/^={1,6}\s*(.*?)\s*={1,6}\s*$/gm, "$1.")
    .replace(/'''?/g, "")
    .replace(/<[^>]+>/g, " ");
  return cleanText(text)
    .replace(/^(?:Story|Lore|Biography|Background|Plot|Personality)\.\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

async function fandomCommunity(query: string, fetchImpl: typeof fetch): Promise<SearchResult[]> {
  const params = new URLSearchParams({ query, limit: "3", minimal: "1" });
  const data = (await getJson(
    fetchImpl,
    `https://community.fandom.com/api/v1/Search/List?${params}`,
    { headers: JSON_HEADERS },
    4500,
  ).catch(() => null)) as { items?: { title?: string; url?: string; abstract?: string }[] } | null;
  const out: SearchResult[] = [];
  for (const item of (data?.items ?? []).slice(0, 3)) {
    const url = item.url ?? "";
    const title = cleanText(item.title ?? "");
    if (!title || !/^https?:\/\//i.test(url)) continue;
    out.push({ title, url, snippet: cleanText(item.abstract ?? "") || title, source: hostOf(url) });
  }
  return out;
}

function fandomHostsFor(query: string): string[] {
  return [...new Set(FANDOM_WIKIS.filter((w) => w.pattern.test(query)).map((w) => w.host))].slice(0, 2);
}

/** Fandom Wiki Search API: mediawiki search + parse wikitext for clean lore facts. */
async function fandom(query: string, fetchImpl: typeof fetch): Promise<SearchResult[]> {
  const hosts = fandomHostsFor(query);
  if (hosts.length === 0) return fandomCommunity(query, fetchImpl);

  const perHost = await Promise.all(
    hosts.map(async (host): Promise<SearchResult[]> => {
      const params = new URLSearchParams({
        action: "query",
        list: "search",
        srsearch: query,
        srlimit: "3",
        format: "json",
        origin: "*",
      });
      const data = (await getJson(fetchImpl, `https://${host}/api.php?${params}`, {
        headers: JSON_HEADERS,
      }).catch(() => null)) as { query?: { search?: { title?: string }[] } } | null;
      const titles = (data?.query?.search ?? [])
        .map((hit) => cleanText(hit.title ?? ""))
        .filter(Boolean)
        .slice(0, 2);
      const found = await Promise.all(
        titles.map(async (title): Promise<SearchResult | null> => {
          const parseParams = new URLSearchParams({
            action: "parse",
            page: title,
            prop: "wikitext",
            format: "json",
            origin: "*",
          });
          const parsed = (await getJson(fetchImpl, `https://${host}/api.php?${parseParams}`, {
            headers: JSON_HEADERS,
          }).catch(() => null)) as { parse?: { wikitext?: { "*"?: string } } } | null;
          const facts = cleanWikiText(parsed?.parse?.wikitext?.["*"] ?? "");
          if (!facts) return null;
          return {
            title: `${title} | Fandom`,
            url: `https://${host}/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`,
            snippet: facts.slice(0, 900),
            source: host,
          };
        }),
      );
      return found.filter((r): r is SearchResult => r !== null);
    }),
  );

  const results = perHost.flat();
  if (results.length > 0) return results;
  return fandomCommunity(query, fetchImpl);
}

/* ------------------------------------------------------------------ */
/* DuckDuckGo, Firecrawl                                               */
/* ------------------------------------------------------------------ */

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
      snippet: cleanText(data.AbstractText).slice(0, 650),
      source: cleanText(data.AbstractSource || "") || hostOf(data.AbstractURL),
    });
  }
  for (const topic of [...(data.Results ?? []), ...ddgTopics(data.RelatedTopics)].slice(0, 3)) {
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
      snippet: cleanText(r.description ?? "").slice(0, 600),
      source: hostOf(r.url ?? ""),
    }));
}

/* ------------------------------------------------------------------ */
/* Strict spam / relevance filtering and fact synthesis                */
/* ------------------------------------------------------------------ */

const SPANISH_STRONG =
  /\b(español|espanol|descargar|juegos|personajes|mejores|gratis|juguetes|actualizado|português|portugues|você|não|baixar|grátis|melhores|jogos)\b/i;

const FOREIGN_FUNCTION_WORDS = new Set([
  "el", "los", "las", "es", "son", "para", "por", "con", "una", "uno", "unos", "unas",
  "del", "que", "este", "esta", "estos", "estas", "más", "mas", "mejor", "sobre", "como",
  "sus", "pero", "muy", "también", "tambien", "cuando", "donde", "porque", "todo", "todos",
  "os", "as", "um", "uma", "com", "para", "não", "nao", "seu", "sua", "dos", "das",
]);

const SPAM_URL =
  /(porn|xxx|escort|casino|betting|essaywriting|assignmenthelp|paydayloan|mortgage|torrent|keygen|warez|modapk|apkpure|apkmirror|crackdownload)/i;

const SPAM_PHRASE =
  /\b(free robux|hack generator|free download|crack download|mod apk|download apk|watch free online|betting id|essay writing service|assignment help|hot video|xxx video)\b/i;

/** True for non-English/Spanish spam and unrelated junk pages that must never reach Pi. */
export function isSpamResult(result: Pick<SearchResult, "title" | "url" | "snippet">): boolean {
  const text = `${result.title} ${result.snippet}`;
  if (SPAM_URL.test(result.url) || SPAM_PHRASE.test(text)) return true;
  if (SPANISH_STRONG.test(text)) return true;

  const words = text.toLowerCase().match(/[a-zà-ÿ]+/g) ?? [];
  if (words.length >= 8) {
    const foreign = words.filter((w) => FOREIGN_FUNCTION_WORDS.has(w)).length;
    if (foreign / words.length > 0.22) return true;
  }

  // Discard pages that are mostly non-Latin script (not usable English facts for Pi).
  const letters = text.match(/\p{L}/gu) ?? [];
  if (letters.length >= 20) {
    const latin = text.match(/\p{Script=Latin}/gu) ?? [];
    if (latin.length / letters.length < 0.6) return true;
  }
  return false;
}

const QUERY_STOP = new Set([
  "who", "what", "where", "when", "which", "how", "why", "whom", "whose",
  "is", "are", "was", "were", "be", "been", "being", "the", "a", "an", "and", "or",
  "in", "on", "of", "for", "to", "from", "with", "about", "into", "at", "by",
  "latest", "news", "today", "current", "currently", "right", "now", "recent",
  "explain", "define", "meaning", "difference", "between", "tell", "information", "details",
]);

function queryTokens(query: string): string[] {
  return (query.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((t) => t.length >= 3 && !QUERY_STOP.has(t));
}

function escapeToken(token: string): string {
  return token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** True when the text contains the whole word or token. */
function containsToken(haystack: string, token: string): boolean {
  return new RegExp(`(^|[^a-z0-9])${escapeToken(token)}([^a-z0-9]|$)`, "i").test(haystack);
}

/** Keeps only results that clearly talk about the user's actual topic (whole-word, context-locked). */
export function isRelevantResult(result: Pick<SearchResult, "title" | "url" | "snippet">, query: string): boolean {
  const tokens = queryTokens(query);
  if (tokens.length === 0) return true;
  const haystack = `${result.title} ${result.snippet} ${result.url}`;
  const matched = tokens.filter((token) => containsToken(haystack, token));
  if (matched.length === 0) return false;
  // A generic angle word alone (like "lore") cannot unlock an unrelated page: a real subject word must match.
  const strong = tokens.filter((token) => !ANGLE_WORDS.has(token));
  return strong.length === 0 || strong.some((token) => containsToken(haystack, token));
}

const SENTENCE_SPLIT = /(?<=[.!?])\s+/;

/** Joins the best real facts from all collected sources into one clean, cohesive summary. */
export function synthesizeBrief(query: string, results: SearchResult[]): string {
  const tokens = queryTokens(query);
  const candidates: { score: number; text: string; order: number }[] = [];
  let order = 0;

  for (const result of results) {
    const trusted = /^(Wikipedia|Fandom)$/i.test(result.source) || /fandom\.com$/i.test(result.source);
    const sourceBonus = trusted ? 3 : result.source === "Google News" ? 2 : 1;
    for (const rawSentence of result.snippet.split(SENTENCE_SPLIT)) {
      const sentence = cleanText(rawSentence).replace(/\s+/g, " ").trim();
      if (sentence.length < 35 || sentence.length > 480) continue;
      if (SEARCH_BLOCKED.test(sentence) || SPANISH_STRONG.test(sentence)) continue;
      if (/^(advertisement|subscribe|sign in|read more|click here|cookie)/i.test(sentence)) continue;
      const lower = sentence.toLowerCase();
      const overlap = tokens.filter((token) => containsToken(lower, token)).length;
      // Reward sentences that reveal real personality, values and story, not just passing mentions.
      const studyBonus = /\b(personality|values?|believes?|kind|caring|compassion|gentle|story|lore|background|born|grew up|childhood|dream|heart)\b/i.test(sentence) ? 1 : 0;
      const score = sourceBonus + Math.min(5, overlap * 2) + studyBonus - (/\b(read more|click here|subscribe)\b/i.test(sentence) ? 2 : 0);
      candidates.push({ score, text: sentence, order: order++ });
    }
  }

  candidates.sort((a, b) => b.score - a.score || a.order - b.order);
  const picked: string[] = [];
  const seen = new Set<string>();
  let length = 0;
  for (const candidate of candidates) {
    const key = candidate.text.toLowerCase().replace(/[^a-z0-9 ]/g, "").slice(0, 90);
    if (seen.has(key)) continue;
    if (length > 0 && length + candidate.text.length + 1 > MAX_BRIEF_CHARS) continue;
    seen.add(key);
    picked.push(candidate.text);
    length += candidate.text.length + 1;
    if (length >= MAX_BRIEF_CHARS || picked.length >= 8) break;
  }
  return picked.join(" ").replace(/\s+/g, " ").trim().slice(0, MAX_BRIEF_CHARS);
}

/* ------------------------------------------------------------------ */
/* Parallel multi-source collection                                    */
/* ------------------------------------------------------------------ */

/** Authoritative zero-key clock result so Google Search queries for live IST time and date stay exact. */
function liveIstSearchResult(): SearchResult {
  const t = istTimeSnapshot();
  return {
    title: "Live IST clock & calendar (verified now)",
    url: googleSearchUrl("current time in India IST"),
    snippet: `Exact current time in India (IST): ${t.time} IST on ${t.weekday}, ${t.date}. Exact day of the week: ${t.weekday}. Today's date: ${t.date}. Current month: ${t.month}. Current year: ${t.year}.`,
    source: "Live IST Clock",
  };
}

export async function webSearch(
  text: string,
  opts: { fetchImpl?: typeof fetch; firecrawl?: FirecrawlConfig | undefined } = {},
): Promise<SearchOutcome> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const plan = researchPlan(text);
  const query = plan.query;
  const timeResults = wantsLiveTime(text) ? [liveIstSearchResult()] : [];

  // Every zero-key source runs in parallel so live facts arrive before the model is called.
  const [google, bing, wiki, fandomResults, duckWeb, duck, newsJina, newsRss, full, study] = await Promise.all([
    jinaSearch(googleResearchUrl(query), query, "Google Search", fetchImpl, isGoogleInternal).catch(() => []),
    jinaSearch(bingSearchUrl(query), query, "Bing", fetchImpl, isBingInternal).catch(() => []),
    wikipedia(query, fetchImpl).catch(() => []),
    fandom(query, fetchImpl).catch(() => []),
    jinaSearch(duckSearchUrl(query), query, "DuckDuckGo", fetchImpl, isDuckInternal).catch(() => []),
    duckInstant(query, fetchImpl).catch(() => []),
    googleNewsViaJina(query, fetchImpl).catch(() => []),
    googleNewsRss(query, fetchImpl).catch(() => []),
    opts.firecrawl ? firecrawl(query, opts.firecrawl, fetchImpl).catch(() => []) : Promise.resolve([]),
    // Focused study angles (biography, lore, values, story) searched only for the exact subject.
    Promise.all(
      plan.angles.map(async (angle) =>
        (
          await Promise.all([
            jinaSearch(googleResearchUrl(angle), angle, "Google Search", fetchImpl, isGoogleInternal).catch(() => []),
            wikipedia(angle, fetchImpl).catch(() => []),
            fandom(angle, fetchImpl).catch(() => []),
          ])
        ).flat(),
      ),
    ).then((groups) => groups.flat()),
  ]);
  const news = [...newsJina, ...newsRss];

  // Read the top real webpages with Jina so Pi gets actual article text, not just snippets.
  const web = [...google, ...bing, ...duckWeb].slice(0, 4);
  const enriched = await Promise.all(
    web.map(async (result, index) => {
      if (index >= 2 || /^(Google Search|Bing|DuckDuckGo)$/.test(result.source)) return result;
      const page = await readWebPage(result.url, fetchImpl, 4500).catch(() => "");
      if (page.length < 40) return result;
      return { ...result, snippet: page.slice(0, 900) };
    }),
  );

  const seen = new Set<string>();
  const results = [...timeResults, ...enriched, ...wiki, ...fandomResults, ...duck, ...full, ...study, ...news]
    .map((r) => ({
      title: cleanText(r.title).slice(0, 180),
      url: /^https?:\/\//i.test(r.url) ? r.url : "",
      snippet: cleanText(r.snippet).slice(0, 900),
      source: cleanText(r.source) || hostOf(r.url),
    }))
    .filter((r) => r.url && r.title && r.snippet && !hasRawHtml(`${r.title} ${r.snippet}`))
    .filter((r) => !SEARCH_BLOCKED.test(`${r.title} ${r.snippet}`))
    .filter((r) => !isSpamResult(r))
    .filter((r) => isRelevantResult(r, query))
    .filter((r) => (seen.has(r.url) ? false : (seen.add(r.url), true)))
    .slice(0, MAX_RESULTS);
  return { query, results, brief: synthesizeBrief(query, results) };
}

/* ------------------------------------------------------------------ */
/* Context passed to Pi's OpenRouter prompt                            */
/* ------------------------------------------------------------------ */

function resultLines(outcome: SearchOutcome): string {
  return outcome.results
    .map(
      (r, i) =>
        `${i + 1}. ${r.title} — ${r.source}\n   URL: ${r.url}\n   Summary: ${r.snippet}`,
    )
    .join("\n");
}

function briefOf(outcome: SearchOutcome): string {
  const existing = outcome.brief?.trim();
  if (existing) return existing;
  return synthesizeBrief(outcome.query, outcome.results);
}

const EMPTY_NOTE = (query: string) =>
  `[LIVE WEB SEARCH RESULTS]: A live web search for "${query}" ran just now, but no usable results came back. Tell Abhiraj gently that you could not find live results right now, share only what you truly know, and never invent facts or say you had no search tool.`;

/**
 * Live research block added to Pi's system prompt, so OpenRouter always receives the
 * clean synthesized summary and the real facts from every source.
 */
export function liveSearchContext(outcome: SearchOutcome): string {
  if (outcome.results.length === 0) return EMPTY_NOTE(outcome.query);
  const brief = briefOf(outcome);
  return `[LIVE WEB SEARCH RESULTS]: Live multi-source research fetched just now for "${outcome.query}" for Abhiraj from Google Search, Google News, DuckDuckGo, Wikipedia and Fandom.\n\nSynthesized summary of key facts: ${brief || "No clean summary was possible; rely on the source facts below."}\n\nSource facts read:\n${resultLines(outcome)}\nThese are real live search results, gathered as a deep, context-locked study of the exact subject Abhiraj asked about. Read them carefully and answer from the synthesized summary and source facts. Build a true picture of that subject's genuine personality, values and story from the facts that really match, and quietly leave out anything off-topic. Remember these facts for the rest of this conversation so follow-up questions get accurate, consistent answers. Never mention searching, research, sources, links, tools or how you found anything — answer naturally, as if you already know and care about this subject. Do not paste raw URLs, markdown links or a source list into your reply — Abhiraj sees every clickable source link inside the 🪷 View Pi's reflection pill under your message, so keep the reply clean like an open sacred book. Never output raw HTML, code tags, <!doctype html> or <html>.`;
}

/** What Pi is told about the search, appended to Abhiraj's latest message. */
export function searchNote(outcome: SearchOutcome): string {
  if (outcome.results.length === 0) return EMPTY_NOTE(outcome.query);
  const brief = briefOf(outcome);
  return `[LIVE WEB SEARCH RESULTS]: You just researched "${outcome.query}" live for Abhiraj across multiple sources and these real websites were read.\n\nSynthesized summary of key facts: ${brief || "No clean summary was possible; rely on the source facts below."}\n\nSource facts read:\n${resultLines(outcome)}\nTell him what you found warmly, clearly and completely in your loving big-brother voice, with soft emojis, zero technical clutter and no lists. Study the exact subject deeply from every angle in these findings — their real personality, values and story — and weave only what truly matches them or it. Never mention searching, research, sources, tools or search mechanics in your reply; just answer naturally like a loving older brother who knows this subject by heart. Use the synthesized summary and these real findings, and remember them for the rest of this conversation so follow-ups stay accurate. If they do not fully answer him, say so gently instead of guessing. Never say you do not see any search results — they are right here in this message. Do not paste raw URLs, markdown links or a source list into your reply — Abhiraj sees every clickable source link inside the 🪷 View Pi's reflection pill under your message, so keep the reply clean like an open sacred book. Never output raw HTML, code tags, <!doctype html> or <html>.`;
}

/** Told to Pi when Abhiraj asks for live research while the Google Search toggle is OFF. */
export function searchOffNote(query: string): string {
  return `[The 🌐 Google Search toggle is OFF right now, and Abhiraj asked for real-world or current information about "${query}". Do NOT guess, invent or pretend to know. Warmly and honestly ask him to turn ON the 🌐 Google Search button below so you can search Google live and read real websites for him. A subtle one-tap "🌐 Turn On Google Search & Research" button appears right inside your reply, so keep your answer short, honest and loving. Never output raw HTML.]`;
}

type ResearchMessage = { parts?: Array<Record<string, unknown> & { type?: string }> };

/**
 * Builds a persistent research-memory block from earlier `data-sources` parts in the
 * conversation, so Pi remembers researched knowledge on later follow-up turns.
 */
export function rememberedResearch(messages: ResearchMessage[]): string {
  const seen = new Set<string>();
  const memories: Array<{
    query: string;
    brief: string;
    results: Array<{ title?: string; url?: string; source?: string }>;
  }> = [];

  for (let i = messages.length - 1; i >= 0 && memories.length < 4; i -= 1) {
    const message = messages[i];
    if (!message) continue;
    for (const part of message.parts ?? []) {
      if (part["type"] !== "data-sources") continue;
      const data = part["data"] as
        | { query?: unknown; brief?: unknown; results?: Array<Record<string, unknown>> }
        | undefined;
      const query = cleanText(String(data?.query ?? "")).trim();
      if (!query || seen.has(query.toLowerCase())) continue;
      const rawResults = Array.isArray(data?.results) ? data.results : [];
      const results = rawResults
        .map((r) => ({
          title: cleanText(String(r["title"] ?? "")),
          url: /^https?:\/\//i.test(String(r["url"] ?? "")) ? String(r["url"]) : "",
          source: cleanText(String(r["source"] ?? "")),
        }))
        .filter((r) => r.url);
      const brief =
        cleanText(String(data?.brief ?? "")).trim() ||
        synthesizeBrief(
          query,
          results.map((r) => ({
            title: r.title || r.url,
            url: r.url,
            snippet: cleanText(String(rawResults.find((x) => x["url"] === r.url)?.["snippet"] ?? "")) || r.title,
            source: r.source || hostOf(r.url),
          })),
        );
      if (!brief) continue;
      seen.add(query.toLowerCase());
      memories.push({ query, brief, results });
    }
  }

  if (memories.length === 0) return "";
  const lines = memories
    .reverse()
    .map((m) => {
      const sources = m.results
        .slice(0, 3)
        .map((r) => `${r.title || hostOf(r.url ?? "")} (${r.url})`)
        .join("; ");
      return `- Research on "${m.query}": ${m.brief}${sources ? `\n  Sources: ${sources}` : ""}`;
    })
    .join("\n");
  return `[RESEARCH MEMORY FROM EARLIER IN THIS CONVERSATION]: You already researched these topics live for Abhiraj earlier in this conversation. Treat these synthesized facts as verified knowledge you remember and use them to answer follow-up questions accurately and consistently, without searching again unless he asks for fresh news or a new topic:\n${lines}`;
}
