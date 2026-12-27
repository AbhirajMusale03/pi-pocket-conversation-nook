import type { ChatMessage, ContentPart } from "./openrouter";

/** Loose shape of a UI message as received over the wire. */
export type WireMessage = {
  id?: string | undefined;
  role: "user" | "assistant" | "system";
  parts: Array<Record<string, unknown> & { type: string }>;
};

export type LinkContext = {
  /** Readable descriptions of shared links (title, artist, platform…). */
  notes: string[];
  /** Video links a video-capable model may be able to watch directly (e.g. YouTube). */
  videoUrls: string[];
};

export const HISTORY_LIMIT = 200;
/** Up to the newest 10 turns travel to the model, so Pi recalls this thread while staying compact. */
export const RECENT_HISTORY_LIMIT = 10;
const ATTACHMENT_INLINE_CHARS = 12_000;

/** Old assistant cliché loops that must never be shown back to the model as examples. */
export const REPETITIVE_HISTORY_PATTERN =
  /imagine yourself|moonlit garden|glow of lanterns|\bshe smiles\b[\s\S]{0,160}\bshe says\b/i;

/** Short error notices that must never be sent back to a model as an assistant turn. */
export const FAILED_REPLY_PATTERN =
  /^\s*(?:connection (?:failed|stopped)\.?|pi couldn'?t reply just now\.?|http \d{3})\s*$/i;
const RAW_HTML_PATTERN = /^[\uFEFF\s]*(?:<!doctype\s+html\b|<html[\s>])/i;

function wireText(message: WireMessage): string {
  return message.parts
    .map((part) => (part.type === "text" && typeof part["text"] === "string" ? part["text"] : ""))
    .join("\n")
    .trim();
}

/** True when a turn is an empty or failed error turn that must not travel to the model. */
export function isFailedWireTurn(message: WireMessage): boolean {
  const text = wireText(message);
  if (!text) return !message.parts.some((part) => part.type !== "text");
  if (message.role !== "assistant") return false;
  return FAILED_REPLY_PATTERN.test(text) || RAW_HTML_PATTERN.test(text);
}

/**
 * Strips prior failed/empty error turns and merges adjacent same-role turns, so an old thread
 * that hit "Connection failed." recovers cleanly on Try again or when a new message is sent.
 */
export function stripFailedTurns<T extends WireMessage>(messages: readonly T[]): T[] {
  const filtered = normalizeWireMessages(messages).filter((message) => !isFailedWireTurn(message));
  return normalizeWireMessages(filtered) as T[];
}

/**
 * Keeps only the last few clean messages and drops failed/error turns and old assistant turns
 * that repeat banned cliché phrases, so the model never imitates stale replies or errors.
 */
export function recentCleanHistory(messages: readonly unknown[], limit = RECENT_HISTORY_LIMIT): WireMessage[] {
  const clean = normalizeWireMessages(messages).filter((message) => {
    if (isFailedWireTurn(message)) return false;
    if (message.role !== "assistant") return true;
    return !REPETITIVE_HISTORY_PATTERN.test(wireText(message));
  });
  const recent = normalizeWireMessages(clean).slice(-limit);
  while (recent.length > 0 && recent[0]?.role !== "user") recent.shift();
  return recent;
}

function usablePart(part: unknown): part is Record<string, unknown> & { type: string } {
  if (!part || typeof part !== "object") return false;
  const p = part as Record<string, unknown>;
  if (typeof p["type"] !== "string") return false;
  if (p["type"] === "text") return typeof p["text"] === "string" && p["text"].trim().length > 0;
  if (p["type"] === "file") return typeof p["url"] === "string" && p["url"].length > 0;
  if (p["type"] === "data-attachment") return !!p["data"] && typeof p["data"] === "object";
  if (p["type"].startsWith("data-")) return true;
  return false;
}

/**
 * Rebuilds a clean chat history: only user/assistant turns, no empty or malformed parts,
 * starts with Abhiraj, and always alternates user/assistant roles so every model provider
 * accepts it. Consecutive user turns merge their parts; consecutive replies keep the newest.
 */
export function normalizeWireMessages(messages: readonly unknown[]): WireMessage[] {
  const out: WireMessage[] = [];
  for (const item of messages) {
    if (!item || typeof item !== "object") continue;
    const raw = item as Record<string, unknown>;
    const role = raw["role"];
    if (role !== "user" && role !== "assistant") continue;
    const rawParts = Array.isArray(raw["parts"]) ? raw["parts"] : [];
    const parts = rawParts.filter(usablePart);
    if (parts.length === 0) continue;
    const id = typeof raw["id"] === "string" && raw["id"] ? raw["id"] : undefined;
    const clean = { ...(id ? { id } : {}), role, parts } as WireMessage;
    const prev = out[out.length - 1];
    if (!prev) {
      if (role === "assistant") continue;
      out.push(clean);
      continue;
    }
    if (prev.role === role) {
      if (role === "assistant") {
        out[out.length - 1] = clean;
      } else {
        out[out.length - 1] = {
          ...(prev.id ? { id: prev.id } : id ? { id } : {}),
          role: "user",
          parts: [...prev.parts, ...parts],
        } as WireMessage;
      }
      continue;
    }
    out.push(clean);
  }
  return out;
}

function mediaKind(part: Record<string, unknown>): "image" | "audio" | "video" | null {
  if (part["type"] !== "file" || typeof part["mediaType"] !== "string") return null;
  const t = part["mediaType"];
  if (t.startsWith("image/")) return "image";
  if (t.startsWith("audio/")) return "audio";
  if (t.startsWith("video/")) return "video";
  return null;
}

const EARLIER: Record<"image" | "audio" | "video", string> = {
  image: "[shared a photo earlier]",
  audio: "[shared an audio clip earlier]",
  video: "[shared a video earlier]",
};

/** Client-side: keep recent history and drop media data from all but the newest message. */
export function trimForRequest<T extends WireMessage>(messages: T[]): T[] {
  const recent = messages.slice(-HISTORY_LIMIT);
  return recent.map((m, i) => {
    if (i === recent.length - 1) return m;
    const parts = m.parts.map((p) => {
      const kind = mediaKind(p);
      return kind ? { type: "text", text: EARLIER[kind] } : p;
    });
    return { ...m, parts } as T;
  });
}

function base64Of(dataUrl: string): string {
  const comma = dataUrl.indexOf(",");
  return comma === -1 ? dataUrl : dataUrl.slice(comma + 1);
}

function audioFormat(mediaType: string): string {
  const sub = mediaType.split("/")[1]?.split(";")[0] ?? "wav";
  if (sub === "mpeg" || sub === "mp3") return "mp3";
  if (sub === "x-wav" || sub === "wave") return "wav";
  if (sub === "mp4" || sub === "x-m4a") return "m4a";
  return sub;
}

/** Server-side: UI messages -> OpenRouter chat messages. */
export function toChatMessages(
  messages: WireMessage[],
  systemPrompt: string,
  links?: LinkContext,
): ChatMessage[] {
  const out: ChatMessage[] = [{ role: "system", content: systemPrompt }];
  const recent = messages.slice(-HISTORY_LIMIT);

  recent.forEach((m, index) => {
    if (m.role === "system") return;
    const isLatestUser = index === recent.length - 1 && m.role === "user";
    const parts: ContentPart[] = [];

    for (const p of m.parts) {
      const kind = mediaKind(p);
      if (p.type === "text" && typeof p["text"] === "string" && p["text"].trim()) {
        parts.push({ type: "text", text: p["text"] });
      } else if (p.type === "data-attachment" && p["data"] && typeof p["data"] === "object") {
        const data = p["data"] as { name?: string; text?: string; size?: number; characters?: string[] };
        const body = String(data.text ?? "").slice(0, ATTACHMENT_INLINE_CHARS);
        const who = data.characters?.length ? ` People and places inside it: ${data.characters.slice(0, 20).join(", ")}.` : "";
        const ack = isLatestUser
          ? `\n[The app has extracted and saved this file's readable text and indexed every section on this device.${who} Warmly acknowledge that the file is safely stored and ready to explore together. You receive selected excerpts, not the entire document: never claim to have personally read or absorbed every page or invent details not present in your context.]`
          : "";
        parts.push({ type: "text", text: `[Abhiraj attached the file "${data.name ?? "file"}"]\n${body}${ack}` });
      } else if (kind) {
        const url = typeof p["url"] === "string" ? p["url"] : "";
        const name = typeof p["filename"] === "string" ? p["filename"] : kind;
        if (!isLatestUser || !url) {
          parts.push({ type: "text", text: EARLIER[kind] });
        } else if (kind === "image") {
          parts.push({
            type: "text",
            text: `[Abhiraj shared a screenshot or photo: "${name}". Look closely at every detail — words, faces, colours, layout, mood and small corners — and respond warmly to what you truly see.]`,
          });
          parts.push({ type: "image_url", image_url: { url } });
        } else if (kind === "audio") {
          parts.push({ type: "text", text: `[Abhiraj sent you an audio clip: "${name}". Listen closely to it.]` });
          parts.push({ type: "input_audio", input_audio: { data: base64Of(url), format: audioFormat(String(p["mediaType"])) } });
        } else {
          parts.push({ type: "text", text: `[Abhiraj sent you a video: "${name}". Watch it closely.]` });
          parts.push({ type: "video_url", video_url: { url } });
        }
      }
    }

    if (isLatestUser && links) {
      for (const note of links.notes) parts.push({ type: "text", text: note });
      for (const url of links.videoUrls) parts.push({ type: "video_url", video_url: { url } });
    }

    if (parts.length === 0) return;
    if (m.role === "assistant") {
      out.push({ role: "assistant", content: parts.map((p) => (p.type === "text" ? p.text : "")).join("\n") });
    } else if (parts.every((p) => p.type === "text")) {
      out.push({ role: "user", content: parts.map((p) => (p as { text: string }).text).join("\n\n") });
    } else {
      out.push({ role: "user", content: parts });
    }
  });

  return out;
}

/** Adds Abhiraj's private visual style screenshots to the newest request only. */
export function withStyleReferences(messages: ChatMessage[], imageUrls: string[]): ChatMessage[] {
  if (imageUrls.length === 0) return messages;
  const index = messages.findLastIndex((message) => message.role === "user");
  if (index < 0) return messages;
  const message = messages[index];
  if (!message) return messages;
  const current = typeof message.content === "string" ? [{ type: "text" as const, text: message.content }] : message.content;
  const parts: ContentPart[] = [
    ...current,
    { type: "text", text: "Use these attached private screenshots only as visual references for spacing, formatting rhythm and emotional cadence. Do not copy their words unless asked." },
    ...imageUrls.slice(0, 2).map((url) => ({ type: "image_url" as const, image_url: { url } })),
  ];
  return messages.map((item, itemIndex) => itemIndex === index ? { ...item, content: parts } : item);
}

/** Adds the screenshots/photos saved in Memory Vault that fit this message to the newest request. */
export function withMemoryImages(messages: ChatMessage[], imageUrls: string[]): ChatMessage[] {
  if (imageUrls.length === 0) return messages;
  const index = messages.findLastIndex((message) => message.role === "user");
  if (index < 0) return messages;
  const message = messages[index];
  if (!message) return messages;
  const current = typeof message.content === "string" ? [{ type: "text" as const, text: message.content }] : message.content;
  const parts: ContentPart[] = [
    ...current,
    { type: "text", text: "Abhiraj saved these screenshots or photos in his Memory Vault, and they fit this message. Look at them closely and talk warmly about what you truly see." },
    ...imageUrls.slice(0, 2).map((url) => ({ type: "image_url" as const, image_url: { url } })),
  ];
  return messages.map((item, itemIndex) => (itemIndex === index ? { ...item, content: parts } : item));
}

/** Last user message's typed text (used to find shared links). */
export function latestUserText(messages: WireMessage[]): string {
  const last = messages.at(-1);
  if (!last || last.role !== "user") return "";
  return last.parts
    .map((p) => (p.type === "text" && typeof p["text"] === "string" ? p["text"] : ""))
    .join(" ");
}
