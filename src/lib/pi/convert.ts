import type { ChatMessage, ContentPart } from "./openrouter";

/** Loose shape of a UI message as received over the wire. */
export type WireMessage = {
  role: "user" | "assistant" | "system";
  parts: Array<Record<string, unknown> & { type: string }>;
};

export const HISTORY_LIMIT = 30;
const ATTACHMENT_INLINE_CHARS = 12_000;

/** Client-side: keep recent history and drop photo data from all but the newest message. */
export function trimForRequest<T extends WireMessage>(messages: T[]): T[] {
  const recent = messages.slice(-HISTORY_LIMIT);
  return recent.map((m, i) => {
    if (i === recent.length - 1) return m;
    const parts = m.parts.map((p) =>
      p.type === "file" && typeof p["mediaType"] === "string" && p["mediaType"].startsWith("image/")
        ? { type: "text", text: "[shared a photo earlier]" }
        : p,
    );
    return { ...m, parts } as T;
  });
}

/** Server-side: UI messages -> OpenRouter chat messages. */
export function toChatMessages(messages: WireMessage[], systemPrompt: string): ChatMessage[] {
  const out: ChatMessage[] = [{ role: "system", content: systemPrompt }];
  const recent = messages.slice(-HISTORY_LIMIT);

  recent.forEach((m, index) => {
    if (m.role === "system") return;
    const isLast = index === recent.length - 1;
    const parts: ContentPart[] = [];

    for (const p of m.parts) {
      if (p.type === "text" && typeof p["text"] === "string" && p["text"].trim()) {
        parts.push({ type: "text", text: p["text"] });
      } else if (p.type === "data-attachment" && p["data"] && typeof p["data"] === "object") {
        const data = p["data"] as { name?: string; text?: string };
        const body = String(data.text ?? "").slice(0, ATTACHMENT_INLINE_CHARS);
        parts.push({
          type: "text",
          text: `[Abhiraj attached the file "${data.name ?? "file"}"]\n${body}`,
        });
      } else if (p.type === "file" && typeof p["url"] === "string") {
        const mediaType = String(p["mediaType"] ?? "");
        if (mediaType.startsWith("image/") && isLast && m.role === "user") {
          parts.push({ type: "image_url", image_url: { url: p["url"] } });
        } else if (mediaType.startsWith("image/")) {
          parts.push({ type: "text", text: "[shared a photo earlier]" });
        }
      }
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
