/**
 * Secure fallback reader for files shared into Pi from Android WebView, mobile browsers
 * or the web file picker. Some WebViews fail on `FileReader.readAsDataURL`, some lack
 * `Blob.text()`, and some report no MIME type or an empty file name. This module reads
 * the file through a chain of safe fallbacks so photos, videos and documents always
 * become clean text or base64 data URLs for the Memory Vault and vision models.
 */

/** Hard ceiling for anything read in memory. Larger files are rejected before reading. */
export const MAX_READ_BYTES = 60 * 1024 * 1024;

const EXTENSION_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  heic: "image/heic",
  heif: "image/heif",
  svg: "image/svg+xml",
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  mkv: "video/x-matroska",
  "3gp": "video/3gpp",
  avi: "video/x-msvideo",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  wav: "audio/wav",
  ogg: "audio/ogg",
  opus: "audio/opus",
  flac: "audio/flac",
  weba: "audio/webm",
  amr: "audio/amr",
  pdf: "application/pdf",
  json: "application/json",
  md: "text/markdown",
  markdown: "text/markdown",
  txt: "text/plain",
  csv: "text/csv",
  tsv: "text/tab-separated-values",
  html: "text/html",
  htm: "text/html",
  css: "text/css",
  xml: "application/xml",
  js: "text/javascript",
  jsx: "text/javascript",
  mjs: "text/javascript",
  cjs: "text/javascript",
  ts: "text/typescript",
  tsx: "text/typescript",
  py: "text/x-python",
  java: "text/x-java",
  kt: "text/x-kotlin",
  swift: "text/x-swift",
  c: "text/x-c",
  h: "text/x-c",
  cpp: "text/x-c++",
  hpp: "text/x-c++",
  cs: "text/x-csharp",
  go: "text/x-go",
  rs: "text/x-rust",
  rb: "text/x-ruby",
  php: "application/x-httpd-php",
  sh: "application/x-sh",
  bash: "application/x-sh",
  sql: "application/sql",
  yaml: "application/yaml",
  yml: "application/yaml",
  toml: "application/toml",
  gradle: "text/plain",
  dart: "text/x-dart",
  lua: "text/x-lua",
  r: "text/x-r",
  pl: "text/x-perl",
  vue: "text/plain",
  svelte: "text/plain",
};

const SAFE_MIME = /^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/i;
const SAFE_NAME = /[\\/:*?"<>|\u0000-\u001f]/g;

/** True for MIME types that should travel as plain text. */
export function isTextMime(mediaType: string): boolean {
  const lower = mediaType.toLowerCase();
  return (
    lower.startsWith("text/") ||
    lower === "application/json" ||
    lower === "application/xml" ||
    lower === "application/yaml" ||
    lower === "application/toml" ||
    lower === "application/sql" ||
    lower === "application/x-httpd-php" ||
    lower === "application/x-sh"
  );
}

/** Removes path pieces and control characters from a shared file name. */
export function safeFileName(name: string | undefined, fallback = "shared-file"): string {
  const base = (name ?? "").split(/[\\/]/).pop() ?? "";
  const cleaned = base.replace(SAFE_NAME, "_").trim().slice(0, 180);
  return cleaned || fallback;
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

/** Best-effort MIME type from the file name, used when the WebView reports "" or octet-stream. */
export function mimeFromName(name: string): string {
  return EXTENSION_MIME[extensionOf(name)] ?? "application/octet-stream";
}

/** Keeps a valid MIME type from the picker, otherwise infers one from the file name. */
export function normalizeMediaType(mediaType: string | undefined, name: string): string {
  const raw = (mediaType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (raw && raw !== "application/octet-stream" && SAFE_MIME.test(raw)) return raw;
  return mimeFromName(name);
}

/** Bytes -> standard base64, in chunks so large files do not blow the call stack. */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** Decodes the payload of a `data:` URL without using `fetch`, which some WebViews block. */
export function dataUrlToBytesSync(dataUrl: string): Uint8Array {
  const comma = dataUrl.indexOf(",");
  if (comma === -1) throw new Error("Invalid data URL");
  const header = dataUrl.slice(0, comma).toLowerCase();
  const payload = dataUrl.slice(comma + 1);
  if (header.includes(";base64")) {
    const binary = atob(payload);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  return new TextEncoder().encode(decodeURIComponent(payload));
}

async function fileBytes(file: Blob): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === "function") {
    return new Uint8Array(await file.arrayBuffer());
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) resolve(new Uint8Array(reader.result));
      else reject(new Error("Could not read file bytes"));
    };
    reader.onerror = () => reject(reader.error ?? new Error("Could not read file bytes"));
    reader.readAsArrayBuffer(file);
  });
}

function pickMime(mediaType: string | undefined, fileType: string | undefined, name: string): string {
  for (const candidate of [mediaType, fileType]) {
    const raw = (candidate ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
    if (raw && raw !== "application/octet-stream" && SAFE_MIME.test(raw)) return raw;
  }
  return normalizeMediaType(undefined, name);
}

/** Forces the data URL header to the trusted MIME type, keeping any base64 payload. */
function forceDataUrlMime(dataUrl: string, mime: string): string {
  const comma = dataUrl.indexOf(",");
  if (comma === -1) return `data:${mime};base64,${dataUrl}`;
  const header = dataUrl.slice(0, comma);
  const payload = dataUrl.slice(comma + 1);
  const base64 = header.toLowerCase().includes(";base64") ? ";base64" : "";
  return `data:${mime}${base64},${payload}`;
}

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      if (!result) reject(new Error("Empty file read"));
      else resolve(result);
    };
    reader.onerror = () => reject(reader.error ?? new Error("FileReader failed"));
    reader.readAsDataURL(file);
  });
}

/** Reads any Blob/File as a `data:` URL, with a manual base64 fallback when FileReader fails. */
export async function readFileAsDataUrl(
  file: Blob,
  mediaType?: string,
  name?: string,
): Promise<string> {
  const mime = pickMime(mediaType, file.type, name ?? ("name" in file ? String(file.name ?? "") : ""));
  try {
    return forceDataUrlMime(await readAsDataUrl(file), mime);
  } catch {
    // WebView fallback: read the bytes and encode base64 ourselves.
    const bytes = await fileBytes(file);
    return `data:${mime};base64,${bytesToBase64(bytes)}`;
  }
}

/** Reads any Blob/File as UTF-8 text, with Blob.text, FileReader and TextDecoder fallbacks. */
export async function readFileAsText(file: Blob): Promise<string> {
  try {
    if (typeof file.text === "function") return await file.text();
  } catch {
    // Fall through to the next reader.
  }
  try {
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
      reader.onerror = () => reject(reader.error ?? new Error("FileReader failed"));
      reader.readAsText(file);
    });
  } catch {
    return new TextDecoder().decode(await fileBytes(file));
  }
}

export type SharedFilePayload = {
  name: string;
  mediaType: string;
  size: number;
  /** Present when the file is text-like (or text was explicitly requested). */
  text?: string;
  /** Present for binary media (photos, video, audio, PDFs). */
  dataUrl?: string;
  /** Raw base64 without the data URL header, for vision/model payloads. */
  base64?: string;
};

export type ReadSharedFileOptions = {
  /** `auto` picks text for readable types and a data URL for media. */
  prefer?: "auto" | "text" | "dataUrl";
  maxBytes?: number;
};

/**
 * Reads one shared file into a clean payload for the Memory Vault or vision models.
 * Security: checks size, strips path pieces from the name, and normalizes the MIME type
 * so a wrong or missing `file.type` from the WebView cannot corrupt the payload.
 */
export async function readSharedFile(
  file: Blob,
  options: ReadSharedFileOptions & { name?: string; mediaType?: string } = {},
): Promise<SharedFilePayload> {
  const maxBytes = options.maxBytes ?? MAX_READ_BYTES;
  if (file.size > maxBytes) {
    throw new Error(`File is too large. The limit is ${Math.round(maxBytes / (1024 * 1024))} MB.`);
  }
  const rawName = options.name ?? ("name" in file ? String(file.name ?? "") : "");
  const name = safeFileName(rawName);
  const mediaType = normalizeMediaType(options.mediaType ?? ("type" in file ? String(file.type ?? "") : ""), name);
  const asText = options.prefer === "text" || (options.prefer !== "dataUrl" && isTextMime(mediaType));
  if (asText) {
    return { name, mediaType, size: file.size, text: await readFileAsText(file) };
  }
  const dataUrl = await readFileAsDataUrl(file, mediaType, rawName);
  const comma = dataUrl.indexOf(",");
  const header = dataUrl.slice(0, comma).toLowerCase();
  const base64 = header.includes(";base64") ? dataUrl.slice(comma + 1) : undefined;
  return { name, mediaType, size: file.size, dataUrl, ...(base64 ? { base64 } : {}) };
}
