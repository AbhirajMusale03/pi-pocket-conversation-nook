/**
 * Full-document memory engine (pure, no browser APIs).
 * Reads 100% of a memory file, splits it into chunks and finds the chunks that
 * match what Abhiraj is asking about, so Pi remembers the middle and end too.
 */
import type { Memory, MemoryPayload } from "./types";

export const CHUNK_CHARS = 1800;
export const CHUNK_OVERLAP = 200;
/** How much matched memory text goes to Pi per message. */
export const CONTEXT_BUDGET = 30_000;

type Node = Record<string, unknown>;
const isObj = (v: unknown): v is Node => typeof v === "object" && v !== null && !Array.isArray(v);

function roleName(role: unknown): string {
  const r = String(role ?? "").toLowerCase();
  if (r === "user" || r === "human" || r === "request") return "Abhiraj";
  if (r === "assistant" || r === "ai" || r === "bot" || r === "response") return "AI";
  return r ? (r[0] ?? "").toUpperCase() + r.slice(1) : "";
}

function contentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map(contentText).filter(Boolean).join("\n");
  if (isObj(content)) {
    if (Array.isArray(content["parts"])) return contentText(content["parts"]);
    if (Array.isArray(content["fragments"])) return contentText(content["fragments"]);
    if (typeof content["text"] === "string") return content["text"];
    if (typeof content["content"] === "string") return content["content"];
  }
  return "";
}

function messageLine(msg: Node): string {
  const author = isObj(msg["author"]) ? msg["author"]["role"] : (msg["role"] ?? msg["sender"]);
  let text = contentText(msg["content"] ?? msg["text"] ?? msg["fragments"]);
  if (!text && Array.isArray(msg["fragments"])) {
    text = (msg["fragments"] as Node[]).map((f) => String(f["content"] ?? "")).join("\n");
  }
  text = text.trim();
  if (!text) return "";
  const who = roleName(author ?? (isObj(msg["fragments"]) ? "" : ""));
  return who ? `${who}: ${text}` : text;
}

function conversationText(conv: Node): string {
  const lines: string[] = [];
  const title = typeof conv["title"] === "string" ? conv["title"] : "";
  if (title) lines.push(`## ${title}`);
  if (isObj(conv["mapping"])) {
    const mapping = conv["mapping"] as Record<string, Node>;
    const nodes = Object.values(mapping);
    // Walk from the root through children in order so the story reads start to end.
    const root = nodes.find((n) => !n["parent"] || !mapping[String(n["parent"])]);
    const seen = new Set<unknown>();
    const walk = (n: Node | undefined) => {
      while (n && !seen.has(n)) {
        seen.add(n);
        const msg = n["message"];
        if (isObj(msg)) {
          const line = messageLine(msg);
          if (line) lines.push(line);
        }
        const kids = Array.isArray(n["children"]) ? (n["children"] as string[]) : [];
        kids.slice(1).forEach((k) => walk(mapping[k]));
        n = kids[0] ? mapping[kids[0]] : undefined;
      }
    };
    walk(root);
    for (const n of nodes) if (!seen.has(n) && isObj(n["message"])) {
      const line = messageLine(n["message"] as Node);
      if (line) lines.push(line);
    }
  } else if (Array.isArray(conv["messages"])) {
    for (const m of conv["messages"]) if (isObj(m)) {
      const line = messageLine(m);
      if (line) lines.push(line);
    }
  }
  return lines.join("\n\n");
}

function genericStrings(value: unknown, out: string[]) {
  if (typeof value === "string") {
    if (value.length) out.push(value);
  } else if (Array.isArray(value)) value.forEach((v) => genericStrings(v, out));
  else if (isObj(value)) Object.values(value).forEach((v) => genericStrings(v, out));
}

/** DeepSeek / ChatGPT exports and other JSON -> clean readable text with zero brackets. */
export function jsonToText(raw: string): string {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return raw;
  }
  const list = Array.isArray(data) ? data : isObj(data) && Array.isArray(data["conversations"]) ? data["conversations"] : [data];
  const convs = (list as unknown[]).filter(isObj).filter((c) => isObj(c["mapping"]) || Array.isArray(c["messages"]));
  if (convs.length > 0) return list.map(c => {
    if (isObj(c) && (isObj(c["mapping"]) || Array.isArray(c["messages"]))) return conversationText(c);
    const strings: string[] = []; genericStrings(c, strings); return strings.join("\n");
  }).filter(Boolean).join("\n\n\n");
  const out: string[] = [];
  genericStrings(data, out);
  return out.join("\n");
}

export function chunkText(text: string, size = CHUNK_CHARS, overlap = CHUNK_OVERLAP): string[] {
  if (size <= 0 || overlap < 0 || overlap >= size) throw new Error("Invalid chunk dimensions");
  const chunks: string[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(text.length, start + size);
    if (end < text.length) {
      const brk = text.lastIndexOf("\n", end);
      if (brk > start + size / 2) end = brk;
    }
    chunks.push(text.slice(start, end));
    if (end >= text.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return chunks;
}

const STOP = new Set(
  "the a an and or but if then so to of in on at for with from by is are was were be been am i you he she it we they me my your his her our their this that these those what when where why how who which do does did can could would should will just not no yes hey hi hello pi abhiraj ai about tell know remember please ok okay oh really very much more also like one all there here have has had get got want let lets yeah dear brother bro bhai love life day time thing things now today tomorrow chapter part page monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december".split(" "),
);

/** Names that show up again and again (Emily, Judy Tate, Yamato…). */
export function extractCharacters(text: string, limit = 40): string[] {
  const counts = new Map<string, number>();
  const re = /\b([A-Z][a-z]{2,}(?:\s[A-Z][a-z]{2,})?)\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const name = m[1];
    if (!name) continue;
    if (STOP.has(name.toLowerCase()) || STOP.has((name.split(" ")[0] ?? "").toLowerCase())) continue;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, n]) => n >= 3)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([name]) => name);
}

export function queryTerms(query: string): string[] {
  return [...new Set(query.toLowerCase().normalize("NFKC").match(/[\p{L}\p{N}]{3,}/gu) ?? [])].filter((w) => !STOP.has(w));
}

const chunkCache = new Map<string, { text: string; chunks: string[]; lower: string[] }>();

function chunksOf(memory: Memory) {
  const hit = chunkCache.get(memory.id);
  if (hit && hit.text === memory.text) return hit;
  const chunks = memory.chunks ?? chunkText(memory.text);
  const entry = { text: memory.text, chunks, lower: chunks.map((c) => c.toLowerCase()) };
  chunkCache.set(memory.id, entry);
  return entry;
}

function countOf(hay: string, term: string): number {
  let n = 0;
  let i = hay.indexOf(term);
  while (i !== -1 && n < 50) {
    n++;
    i = hay.indexOf(term, i + term.length);
  }
  return n;
}

/**
 * Picks the memory text Pi needs for this message: a short index of every file
 * (with its characters) plus the best-matching chunks from ALL files, within budget.
 * Small files go in whole.
 */
export function selectMemoryContext(memories: Memory[], query: string, budget = CONTEXT_BUDGET): MemoryPayload[] {
  if (memories.length === 0) return [];
  const out: MemoryPayload[] = [
    {
      name: "Index of everything Abhiraj has shared",
      text: memories
        .map((m) => `• ${m.name}${m.characters?.length ? ` — people & places inside: ${m.characters.slice(0, 25).join(", ")}` : ""}`)
        .join("\n"),
    },
  ];
  let used = (out[0]?.text.length ?? 0);
  const total = memories.reduce((s, m) => s + m.text.length, 0);
  if (total + used <= budget) {
    for (const m of memories) {
      const image = m.sourceUrl && m.sourceType?.startsWith("image/") ? m.sourceUrl : "";
      out.push(image ? { name: m.name, text: m.text, image } : { name: m.name, text: m.text });
    }
    return out;
  }
  const terms = queryTerms(query);
  const scored: { name: string; text: string; score: number; idx: number; image?: string }[] = [];
  for (const m of memories) {
    const { chunks, lower } = chunksOf(m);
    const image = m.sourceUrl && m.sourceType?.startsWith("image/") ? m.sourceUrl : "";
    lower.forEach((hay, idx) => {
      let score = 0;
      for (const t of terms) {
        const n = countOf(hay, t);
        if (n) score += (1 + Math.log(1 + n)) * (t.length > 5 ? 1.5 : 1);
      }
      if (score > 0) {
        const entry: { name: string; text: string; score: number; idx: number; image?: string } = {
          name: `${m.name} (part ${idx + 1} of ${chunks.length})`,
          text: chunks[idx] ?? "",
          score,
          idx,
        };
        if (image) entry.image = image;
        scored.push(entry);
      }
    });
  }
  scored.sort((a, b) => b.score - a.score);
  for (const s of scored) {
    if (used + s.text.length > budget) continue;
    used += s.text.length;
    out.push(s.image ? { name: s.name, text: s.text, image: s.image } : { name: s.name, text: s.text });
  }
  // Nothing matched: give Pi the opening of the newest file so he still feels its world.
  if (out.length === 1) {
    const first = memories[0];
    if (!first) return out;
    const image = first.sourceUrl && first.sourceType?.startsWith("image/") ? first.sourceUrl : "";
    const opening = first.text.slice(0, Math.min(6000, budget - used));
    out.push(image ? { name: `${first.name} (opening)`, text: opening, image } : { name: `${first.name} (opening)`, text: opening });
  }
  return out;
}
