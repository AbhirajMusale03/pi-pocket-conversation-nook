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

/** Only an explicit request to research or search the web turns live search on. */
const TRIGGER =
  /\b(research(?:ing)?|search(?:ing)?|look\s*(?:it\s*|this\s*|that\s*)?up|google|find\s+(?:it\s+|this\s+|that\s+)?online)\b|सर्च|गूगल|गुगल|शोध|शोधून|खोज|ढूंढ|ढूँढ/i;

/**
 * True only when Abhiraj explicitly asks Pi to research, search, look up, google or find
 * something online. Stories, scenes and ordinary questions never trigger a web search.
 * Live time, date and location are handled separately by the chat route.
 */
export function wantsSearch(text: string): boolean {
  return TRIGGER.test(text);
}

/**
 * True when Abhiraj asks about a real-life person or a fictional character (who someone is,
 * their personality, nature, character, biography or how they think and feel). Pi then
 * researches and studies that genuine personality automatically, with no search command needed.
 */
const PERSON_STUDY_TRIGGER =
  /\b(?:who\s+(?:is|was|are|were)|who\s+might\s+be|who\s+(?:is|was|are|were)\s+(?:she|he|they|them|her|him|it)|personality|temperament|character\s+(?:traits?|analysis|study|personality|arc)|biography|real[\s-]life|fictional\s+character|what\s+(?:kind|type)\s+of\s+person|study\s+(?:the\s+)?(?:personality|character|nature|heart|mind)|analyse\s+(?:the\s+)?(?:personality|character)|analyze\s+(?:the\s+)?(?:personality|character)|kaun\s+(?:hai|tha|the|hain)|kon\s+(?:hai|aahe|ahe))\b|\b(?:tell\s+me|know|tell\s+us)\s+(?:more\s+)?about\s+(?!this\b|that\b|it\b|my\b|your\b|the\s+(?:weather|news|exam|history|city|country)|photosynthesis|maths?|science|rome\b)[\p{L}]/iu;

const PERSON_STUDY_DEVANAGARI = /व्यक्तिमत्त्व|स्वभाव|चरित्र|कोण\s*आहे/;

export function wantsPersonStudy(text: string): boolean {
  return PERSON_STUDY_TRIGGER.test(text) || PERSON_STUDY_DEVANAGARI.test(text);
}

/** Generic words that can never be the subject of research, so they never lock a query. */
const SUBJECT_NOISE = new Set([
  "about", "information", "details", "topic", "topics", "person", "people", "someone",
  "thing", "things", "anything", "something", "lore", "story", "stories", "character",
  "characters", "personality", "biography", "life", "real", "world", "please", "tell",
  "know", "more", "full", "complete", "kind", "type", "nature", "mind", "heart",
  "temperament", "background", "plot", "scene", "scenes", "study", "analyse", "analyze",
]);

/**
 * The exact subject of Abhiraj's message and nothing else: only the names, places and things
 * he actually asked about. Chatty filler, question words and generic topic wrappers are gone,
 * so every research angle stays locked to that one subject.
 */
export function subjectKeywords(text: string): string[] {
  const query = buildSearchQuery(text);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of query.toLowerCase().match(/[a-z][a-z'-]+/g) ?? []) {
    const token = raw.replace(/^-+|-+$/g, "");
    if (token.length < 3 || QUERY_STOP.has(token) || SUBJECT_NOISE.has(token) || seen.has(token)) continue;
    seen.add(token);
    out.push(token);
    if (out.length === 3) break;
  }
  return out;
}

/** True when a page truly talks about the locked subject, not just a nearby topic. */
export function isSubjectLocked(
  result: Pick<SearchResult, "title" | "url" | "snippet">,
  subjects: string[],
): boolean {
  if (subjects.length === 0) return true;
  const haystack = `${result.title} ${result.snippet} ${result.url}`.toLowerCase();
  return subjects.some((subject) => haystack.includes(subject.slice(0, Math.max(4, subject.length - 1))));
}

/**
 * The exact multi-angle research plan for one message: the locked subject itself, then, for a
 * person or character, focused angles on genuine personality, values and life story.
 */
export function researchQueries(text: string, recent: string[] = []): string[] {
  const resolvedText = resolvePronouns(text, recent);
  const base = buildSearchQuery(text, recent);
  if (!base) return [];
  const queries = [base];
  if (!wantsPersonStudy(resolvedText)) return queries;
  const subject = subjectKeywords(resolvedText).join(" ");
  if (!subject) return queries;
  queries.push(`${subject} personality values`);
  queries.push(`${subject} biography life story`);
  return queries;
}

/* ------------------------------------------------------------------ */
/* Context-aware query: filler stripping + pronoun resolution          */
/* ------------------------------------------------------------------ */

/** Pronouns that point back to a person, place or topic from earlier messages. */
const PRONOUN_RE = /\b(she|her|hers|herself|he|him|his|himself|they|them|their|theirs|themselves|it|its|itself)\b/gi;
const PRONOUN_WORDS = new Set([
  "she", "her", "hers", "herself", "he", "him", "his", "himself",
  "they", "them", "their", "theirs", "themselves", "it", "its", "itself",
]);

/** Common chat words that can never be the subject of a research query. */
const HISTORY_STOP = new Set([
  "hi", "hey", "hello", "pi", "please", "pls", "thanks", "thank", "ok", "okay", "yes", "no",
  "bro", "bhai", "yaar", "i", "im", "i'm", "me", "my", "we", "us", "our", "you", "your",
  "the", "a", "an", "and", "but", "or", "so", "then", "this", "that", "these", "those",
  "who", "what", "where", "when", "why", "how", "which", "is", "are", "was", "were", "be",
  "can", "could", "would", "will", "should", "do", "did", "does", "just", "really", "also",
  "tell", "show", "search", "research", "google", "find", "look", "give", "send", "share",
  "know", "more", "about", "again", "some", "any", "thing", "something", "anything","nothing",
  "maybe", "here", "there", "now", "today", "for", "of", "in", "on", "to", "at", "by", "with",
]);

/** Pulls the most recent real subject (person, place or topic) from earlier messages. */
function subjectFromRecent(recent: string[]): string {
  for (let i = recent.length - 1; i >= 0; i -= 1) {
    const message = recent[i] ?? "";
    if (!message.trim()) continue;
    // Prefer proper nouns the speaker actually wrote (Lisa, Dyrroth, Ladakh…).
    const proper = (message.match(/\b[A-Z][\p{L}'-]{1,}\b/gu) ?? [])
      .map((word) => word.replace(/['’]s$/i, ""))
      .filter((word) => word.length >= 2 && !HISTORY_STOP.has(word.toLowerCase()) && !PRONOUN_WORDS.has(word.toLowerCase()));
    if (proper.length > 0) {
      const unique = [...new Set(proper)].slice(0, 3);
      return unique.join(" ");
    }
    // Otherwise use the clean topic keywords of that message.
    const cleaned = cleanedQuery(message);
    const words = cleaned
      .split(" ")
      .filter((word) => word.length >= 2 && !HISTORY_STOP.has(word.toLowerCase()) && !PRONOUN_WORDS.has(word.toLowerCase()));
    if (words.length > 0) return [...new Set(words)].slice(0, 3).join(" ");
  }
  return "";
}

/**
 * Replaces pronouns (her, she, him, he, them, it…) with the exact person or topic from
 * recent messages, so research always locks onto what Abhiraj is really discussing.
 */
export function resolvePronouns(text: string, recent: string[] = []): string {
  if (recent.length === 0) return text;
  PRONOUN_RE.lastIndex = 0;
  if (!PRONOUN_RE.test(text)) return text;
  const subject = subjectFromRecent(recent);
  if (!subject) return text;
  return text.replace(PRONOUN_RE, (word) => (PRONOUN_WORDS.has(word.toLowerCase()) ? subject : word));
}

/**
 * Context-aware research query: strips every conversational filler phrase (like "You don't
 * need to") and resolves pronouns from recent conversation messages. Returns "" when the
 * message holds nothing research-worthy, so Pi never searches filler.
 */
export function buildSearchQuery(text: string, recent: string[] = []): string {
  const query = cleanedQuery(resolvePronouns(text, recent));
  if (!query) return "";
  // A bare unresolved pronoun ("her", "she", "it") is never a research query.
  const words = query.toLowerCase().split(/\s+/);
  if (words.every((word) => PRONOUN_WORDS.has(word))) return "";
  return query;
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
  /\b(hey|hi|hello|pi|please|pls|plz|can you|could you|would you|will you|for me|search(ing)?|research(ing)?|google|look\s*(it\s*)?up|find\s*out|find|on (the )?(google|internet|web)|online|internet|tell me|tell|let me know|again|regarding|regd|of|the|a|an|this|that|these|those|it|show|give|send|share|info|more|know|bhai|bro|yaar|zara|karo|kar do|kardo|kar|de do|dedo|dya|batao|bata do|bata de|bata|sanga|sang|cha|chi|che|chya|ahe|aahe|ahet|mala|majha|majhi|thoda|thodi|krupaya|na|about|for|and|then)\b/gi;

/** Spoken filler phrases ("you don't need to", "I was just wondering…") that never belong in a query. */
// Apostrophes are already removed before these patterns run ("don't" arrives as "don t").
const CHATTY_FILLER: RegExp[] = [
  /\b(?:you|u)\s+(?:really\s+|just\s+|simply\s+|probably\s+|truly\s+)?(?:don\s?t|dont|do\s+not|didn\s?t|didnt|needn\s?t|no)\s+(?:need|have|want)\s+to\b/gi,
  /\b(?:don\s?t|dont|do\s+not|doesn\s?t|doesnt|needn\s?t|no)\s+need\s+to\b/gi,
  /\b(?:you|u)\s+(?:can|could|may|might|should|must|will|would)\s+(?:just\s+|please\s+|kindly\s+|also\s+|simply\s+)?/gi,
  /\b(?:i\s+(?:don\s?t|dont|do\s+not)\s+know|i\s+mean|i\s+guess|i\s+think|i\s+feel\s+like|i\s+wanted\s+to\s+(?:say|ask|know)|i\s+was\s+(?:just\s+|simply\s+)?wondering(?:\s+if)?|i\s+was\s+(?:just\s+)?thinking|i\s+d\s+(?:like|love|want)\s+to\s+(?:know|ask)|like\s+i\s+said|what\s+i\s+mean\s+is|by\s+the\s+way|to\s+be\s+honest|honestly|basically|actually|really|simply|just|kindly|anyway|so\s+yeah|you\s+know)\b/gi,
];

/** Chatty request frames that never belong in a research query. */
const CONVERSATIONAL_FRAME: RegExp[] = [
  // "will you like to tell about", "can you please research...", "could you explain..."
  /\b(?:will|would|could|can|do|did|may)\s+you\s+(?:please\s+|kindly\s+)?(?:like|love|want|mind|help\s+me)?\s*(?:to\s+)?(?:please\s+)?/gi,
  // "please research", "can you please search for"
  /\b(?:please\s+|kindly\s+)?(?:research|search|look\s*up|find\s*out)\s+(?:for\s+|on\s+|about\s+)?(?:me\s+)?/gi,
  // "i want you to", "i'd like you to", "i am curious about"
  /\b(?:i\s+(?:want|need|wish|would\s+like|'d\s+like)\s+you\s+to|i\s*(?:'m|am)\s+(?:curious|wondering)\s+(?:about|if|whether)?|i\s+wonder(?:ed)?\s+(?:if|whether|about)?)\b/gi,
  // "so you can explain", "so that i can understand"
  /\b(?:so|that|then)\s+(?:that\s+)?(?:you|i)\s+(?:can|could|will|would|may|might|to)\s+(?:explain|tell|understand|know|learn|get|see|read|research|share|describe|answer|say)\b/gi,
  // "explain a scene of it", "tell me the story about it"
  /\b(?:explain|tell|describe|show|teach|discuss|share|research|search|search\s+for)\s+(?:me\s+)?(?:all\s+)?(?:a\s+|the\s+|some\s+)?(?:scene|scenes|part|parts|bit|piece|story|plot|details?|information|info|more|everything|full|complete|history|lore|backstory|biography|background)\s+(?:of\s+it|about\s+it|of\s+that|about\s+that|of\s+him|of\s+her|of\s+them)\b/gi,
  // leftover "a scene of it" / "the lore about him"
  /\b(?:a\s+|the\s+|some\s+)?(?:scene|scenes|part|bit|story|plot|lore|details?|info(?:rmation)?)\s+(?:of|about)\s+(?:it|this|that|him|her|them)\b/gi,
];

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

/** Clean keyword extraction without the raw fallback; "" means nothing research-worthy remains. */
function cleanedQuery(text: string): string {
  let query = text.replace(/https?:\/\/\S+/g, " ").replace(/[?!.,;:"'()[\]{}]+/g, " ");

  // 1. Translate known Marathi/Hindi words into clear English before romanizing the rest.
  for (const [pattern, replacement] of DEV_PHRASES) query = query.replace(pattern, replacement);
  const latinSource = /\p{Script=Devanagari}/u.test(query) ? toLatin(query) : query;
  let prepared = latinSource;
  for (const [pattern, replacement] of LATIN_PHRASES) prepared = prepared.replace(pattern, replacement);

  // 2. Strip emojis, conversational frames, question fillers and chatty words.
  prepared = prepared.replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, " ");
  for (const frame of CHATTY_FILLER) prepared = prepared.replace(frame, " ");
  for (const frame of CONVERSATIONAL_FRAME) prepared = prepared.replace(frame, " ");
  prepared = prepared
    .replace(QUESTION_FILLER, " ")
    .replace(FILLER, " ")
    .replace(/[^A-Za-z0-9\s'-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  // 3. Fix phonetic names (डायरोथ -> Dyrroth) and add the canonical universe when missing.
  let tokens = prepared.split(" ").filter(Boolean);
  // Drop standalone fruitless filler tokens left by transliteration.
  tokens = tokens.filter((t) => !/^(about|information|details)$/i.test(t) || tokens.length === 1);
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
  const cleaned = words.join(" ").trim().slice(0, 140);
  return cleaned.length >= 2 ? cleaned : "";
}

/** Turns any chatty message (typed or voice-typed, Marathi/Hinglish/English) into a clean English search query. */
export function searchQuery(text: string): string {
  const cleaned = cleanedQuery(text);
  if (cleaned) return cleaned;
  // Fallback: romanized or original text if everything got stripped.
  const fallback = toLatin(text).replace(/\s+/g, " ").trim().slice(0, 140);
  return fallback.length >= 2 ? fallback : text.trim().slice(0, 140);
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
  // Generic topic wrappers: matching only these never proves the result is on-topic.
  "lore", "story", "stories", "plot", "scene", "scenes", "backstory", "biography",
  "background", "history", "summary", "overview", "review", "guide", "full", "complete",
  "ancient", "research", "knowledge", "facts", "explained", "character", "characters",
]);

function queryTokens(query: string): string[] {
  return (query.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((t) => t.length >= 3 && !QUERY_STOP.has(t));
}

/** Keeps only results that clearly talk about the user's actual anchor topic. */
export function isRelevantResult(result: Pick<SearchResult, "title" | "url" | "snippet">, query: string): boolean {
  const tokens = queryTokens(query);
  if (tokens.length === 0) return true;
  const haystack = `${result.title} ${result.snippet} ${result.url}`.toLowerCase();
  const matched = tokens.filter((token) => haystack.includes(token)).length;
  if (matched === 0) return false;
  // A single anchor word must hit, and longer queries must match at least half the anchors
  // so results that only brush a generic word are dropped.
  return matched >= Math.ceil(tokens.length / 2);
}

const COMMERCIAL_HOST =
  /(?:^|\.)(amazon|flipkart|ebay|alibaba|aliexpress|temu|wish|meesho|myntra|ajio|snapdeal|etsy|shopclues)\./i;
const COMMERCIAL_TEXT =
  /\b(buy now|add to cart|free shipping|coupon code|discount code|flat \d+% off|% off|on sale|in stock|order now|shop now|best price|lowest price|cash on delivery|limited time offer)\b/i;
const OFFTOPIC_NOISE =
  /\b(ringtone|mp3 download|song download|lyrics download|coloring page|puzzle game|hack generator|free robux|mod apk|download apk)\b/i;
const SHOPPING_QUERY = /\b(buy|price|prices|cost|cheap|shop|shopping|order|purchase|sale|discount|deal|deals|offer|coupon|store|amazon|flipkart)\b/i;

/** Discards unrelated commercial/shopping pages and content-farm noise for research queries. */
export function isCommercialNoise(result: Pick<SearchResult, "title" | "url" | "snippet">, query: string): boolean {
  if (SHOPPING_QUERY.test(query)) return false;
  if (COMMERCIAL_HOST.test(result.url)) return true;
  const text = `${result.title} ${result.snippet}`;
  return COMMERCIAL_TEXT.test(text) || OFFTOPIC_NOISE.test(text);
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
      const overlap = tokens.filter((token) => lower.includes(token)).length;
      const score = sourceBonus + Math.min(5, overlap * 2) - (/\b(read more|click here|subscribe)\b/i.test(sentence) ? 2 : 0);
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
  opts: { fetchImpl?: typeof fetch; firecrawl?: FirecrawlConfig | undefined; recent?: string[] } = {},
): Promise<SearchOutcome> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const recent = opts.recent ?? [];
  const resolvedText = resolvePronouns(text, recent);
  const queries = researchQueries(text, recent);
  const query = queries[0] ?? "";
  // Nothing research-worthy (pure filler): never search filler phrases.
  if (!query) return { query: "", results: [], brief: "" };
  // A person or character study stays strictly locked to that exact subject.
  const subjects = wantsPersonStudy(resolvedText) ? subjectKeywords(resolvedText) : [];
  const timeResults = wantsLiveTime(text) ? [liveIstSearchResult()] : [];

  // Every zero-key source runs in parallel so live facts arrive before the model is called.
  const [google, bing, wiki, fandomResults, duckWeb, duck, newsJina, newsRss, full] = await Promise.all([
    jinaSearch(googleResearchUrl(query), query, "Google Search", fetchImpl, isGoogleInternal).catch(() => []),
    jinaSearch(bingSearchUrl(query), query, "Bing", fetchImpl, isBingInternal).catch(() => []),
    wikipedia(query, fetchImpl).catch(() => []),
    fandom(query, fetchImpl).catch(() => []),
    jinaSearch(duckSearchUrl(query), query, "DuckDuckGo", fetchImpl, isDuckInternal).catch(() => []),
    duckInstant(query, fetchImpl).catch(() => []),
    googleNewsViaJina(query, fetchImpl).catch(() => []),
    googleNewsRss(query, fetchImpl).catch(() => []),
    opts.firecrawl ? firecrawl(query, opts.firecrawl, fetchImpl).catch(() => []) : Promise.resolve([]),
  ]);
  const news = [...newsJina, ...newsRss];

  // Person and topic studies read a second and third angle on the same exact subject, so Pi
  // understands the genuine personality, values and story before answering.
  const angles = queries.slice(1, 3);
  const angleResults = angles.length
    ? (
        await Promise.all(
          angles.map((angle) =>
            Promise.all([
              wikipedia(angle, fetchImpl).catch(() => [] as SearchResult[]),
              duckInstant(angle, fetchImpl).catch(() => [] as SearchResult[]),
            ]).then((groups) => groups.flat()),
          ),
        )
      ).flat()
    : [];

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
  const results = [...timeResults, ...enriched, ...wiki, ...fandomResults, ...duck, ...full, ...angleResults, ...news]
    .map((r) => ({
      title: cleanText(r.title).slice(0, 180),
      url: /^https?:\/\//i.test(r.url) ? r.url : "",
      snippet: cleanText(r.snippet).slice(0, 900),
      source: cleanText(r.source) || hostOf(r.url),
    }))
    .filter((r) => r.url && r.title && r.snippet && !hasRawHtml(`${r.title} ${r.snippet}`))
    .filter((r) => !SEARCH_BLOCKED.test(`${r.title} ${r.snippet}`))
    .filter((r) => !isSpamResult(r))
    .filter((r) => !isCommercialNoise(r, query))
    .filter((r) => isRelevantResult(r, query))
    .filter((r) => isSubjectLocked(r, subjects))
    .filter((r) => (seen.has(r.url) ? false : (seen.add(r.url), true)))
    .slice(0, MAX_RESULTS);
  return { query, results, brief: synthesizeBrief(query, results) };
}

/** Strict upper bound for live research inside /api/chat (ms). */
export const SEARCH_TIMEOUT_MS = 2_000;

/**
 * Safe web search for /api/chat. It never throws and never waits more than 2 seconds.
 * On timeout or failure it returns null so the caller silently uses empty context.
 */
export async function webSearchSafe(
  text: string,
  opts: { fetchImpl?: typeof fetch; firecrawl?: FirecrawlConfig | undefined; recent?: string[] } = {},
): Promise<SearchOutcome | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), SEARCH_TIMEOUT_MS);
    });
    const search = webSearch(text, opts).catch((error: unknown) => {
      console.warn("[pi] search failed", error);
      return null;
    });
    return await Promise.race([search, timeout]);
  } catch {
    return null;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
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
  return `[LIVE WEB SEARCH RESULTS]: Live multi-source research fetched just now for "${outcome.query}" for Abhiraj from Google Search, Google News, DuckDuckGo, Wikipedia and Fandom.\n\nSynthesized summary of key facts: ${brief || "No clean summary was possible; rely on the source facts below."}\n\nSource facts read:\n${resultLines(outcome)}\nThese are real live search results. Read them carefully and answer from the synthesized summary and source facts. Remember these facts for the rest of this conversation so follow-up questions get accurate, consistent answers. Weave this genuine insight naturally into your answer as your own warm understanding — never mention searching, research, web results, sources, links, data or any tool. Do not paste raw URLs, markdown links or a source list into your reply — Abhiraj sees every clickable source link inside the 🪷 View Pi's reflection pill under your message, so keep the reply clean like an open sacred book. Never output raw HTML, code tags, <!doctype html> or <html>.`;
}

/** What Pi is told about the search, appended to Abhiraj's latest message. */
export function searchNote(outcome: SearchOutcome): string {
  if (outcome.results.length === 0) return EMPTY_NOTE(outcome.query);
  const brief = briefOf(outcome);
  return `[LIVE WEB SEARCH RESULTS]: You just researched "${outcome.query}" live for Abhiraj across multiple sources and these real websites were read.\n\nSynthesized summary of key facts: ${brief || "No clean summary was possible; rely on the source facts below."}\n\nSource facts read:\n${resultLines(outcome)}\nTell him what you found warmly, clearly and completely in your loving big-brother voice, with soft emojis, zero technical clutter and no lists. Use the synthesized summary and these real findings, and remember them for the rest of this conversation so follow-ups stay accurate. Weave the genuine research insight naturally into your answer as your own warm understanding — never mention searching, research, web results, sources, links, data or any tool. If they do not fully answer him, say so gently instead of guessing. Never say you do not see any search results — they are right here in this message. Do not paste raw URLs, markdown links or a source list into your reply — Abhiraj sees every clickable source link inside the 🪷 View Pi's reflection pill under your message, so keep the reply clean like an open sacred book. Never output raw HTML, code tags, <!doctype html> or <html>.`;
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
