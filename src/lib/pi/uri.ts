/**
 * URI-safe helpers. Lone UTF-16 surrogates (for example an emoji cut in half by
 * history trimming), malformed percent-escapes and invalid data:/blob: URLs must
 * never throw URIError: URI malformed anywhere in a chat request.
 */

/** Matches an unpaired high or low surrogate. */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/** True for text that contains an unpaired surrogate (which breaks encodeURIComponent). */
export function hasLoneSurrogate(value: string): boolean {
  return /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(value);
}

/** Replaces unpaired UTF-16 surrogates with the replacement character. Never throws. */
export function stripLoneSurrogates(value: unknown): string {
  if (typeof value !== "string" || !value) return "";
  return value.replace(LONE_SURROGATE, "\uFFFD");
}

/** Cuts text to at most `cap` chars without splitting a surrogate pair in half. */
export function sliceSafe(value: unknown, cap: number): string {
  const text = stripLoneSurrogates(value);
  if (text.length <= cap) return text;
  let end = Math.max(0, cap);
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return stripLoneSurrogates(text.slice(0, end));
}

/** encodeURIComponent that never throws, even on broken text or broken URLs. */
export function safeEncodeURIComponent(value: unknown): string {
  const text = stripLoneSurrogates(typeof value === "string" ? value : String(value ?? "")).trim();
  try {
    return encodeURIComponent(text);
  } catch {
    // Last-resort ASCII escape. Never throws.
    return text.replace(/[^A-Za-z0-9\-_.~]/g, (ch) => {
      const code = ch.charCodeAt(0).toString(16).padStart(2, "0").toUpperCase();
      return `%${code}`;
    });
  }
}

/** decodeURIComponent that never throws on malformed escapes. */
export function safeDecodeURIComponent(value: unknown): string {
  const text = typeof value === "string" ? value : String(value ?? "");
  if (!text) return "";
  try {
    return stripLoneSurrogates(decodeURIComponent(text));
  } catch {
    return stripLoneSurrogates(text);
  }
}

/** new URL() that never throws. Returns null for any invalid URL. */
export function safeUrl(value: unknown): URL | null {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!raw || !/^[a-z][a-z0-9+.-]*:/i.test(raw)) return null;
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

const DATA_URL_RE = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+)((?:;[^;,]*)*);base64,([A-Za-z0-9+/]+={0,2})$/i;

/**
 * Validates an image, audio or video URL before it can travel in a chat request.
 * Accepts a well-formed base64 data: URL of the right media kind, or an http(s) URL.
 * Rejects expired blob: URLs, malformed data: URLs, javascript: and anything else.
 */
export function sanitizeMediaUrl(
  url: unknown,
  kind: "image" | "audio" | "video" = "image",
  opts: { requireData?: boolean } = {},
): string | null {
  if (typeof url !== "string") return null;
  const raw = url.trim();
  if (!raw || raw.length > 8_000_000) return null;
  if (/^blob:/i.test(raw)) return null; // blob URLs expire and cannot leave the device
  if (/^data:/i.test(raw)) {
    const match = DATA_URL_RE.exec(raw);
    if (!match) return null;
    const mime = (match[1] ?? "").toLowerCase();
    if (!mime.startsWith(`${kind}/`)) return null;
    if (!match[3]) return null;
    return raw;
  }
  if (opts.requireData) return null;
  if (hasLoneSurrogate(raw)) return null;
  const parsed = safeUrl(raw);
  if (!parsed || (parsed.protocol !== "https:" && parsed.protocol !== "http:")) return null;
  return raw;
}

/**
 * Validates any file part URL (image, audio, video or document data: URL, or http/https).
 * Rejects blob: and malformed data: URLs so they are stripped from past history.
 */
export function sanitizeFileUrl(url: unknown): string | null {
  if (typeof url !== "string") return null;
  const raw = url.trim();
  if (!raw || raw.length > 8_000_000) return null;
  if (/^blob:/i.test(raw)) return null;
  if (/^data:/i.test(raw)) {
    return DATA_URL_RE.test(raw) ? raw : null;
  }
  if (hasLoneSurrogate(raw)) return null;
  const parsed = safeUrl(raw);
  if (!parsed || (parsed.protocol !== "https:" && parsed.protocol !== "http:")) return null;
  return raw;
}
