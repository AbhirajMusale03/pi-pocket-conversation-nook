/** Turns picked files into message parts: photos are shrunk, documents become readable text. */
import type { FileUIPart } from "ai";

import { dataUrlToBytesSync } from "./file-reader";
import { indexDocument } from "./memory-client";
import type { AttachmentData, AttachmentKind, Memory } from "./types";

export const MAX_FILE_BYTES = 60 * 1024 * 1024;
/** Videos up to this size are sent whole; bigger ones are sent as their soundtrack only. */
export const MAX_VIDEO_BYTES = 20 * 1024 * 1024;
/** Pi listens to the first five minutes of any audio. */
export const MAX_AUDIO_SECONDS = 300;
/** Only this much of a file is kept inside the chat bubble; the WHOLE file goes to memory. */
const PREVIEW_CHARS = 12_000;

/** Source-code and markup files Pi can read as plain text. */
const CODE_EXT =
  /\.(js|jsx|ts|tsx|mjs|cjs|py|java|kt|kts|swift|c|h|cpp|hpp|cs|go|rs|rb|php|sh|bash|zsh|sql|css|scss|less|html|htm|xml|svg|vue|svelte|yaml|yml|toml|ini|conf|csv|tsv|gradle|dart|lua|r|pl)$/;
const CODE_MIME = /(javascript|ecmascript|typescript|x-python|x-java|x-c\+\+|x-c|x-sh|x-httpd-php|sql|yaml|toml|csv|xml)/i;

/** True for readable code, markup, style, data and config files. */
export function isCodeFile(name: string, mediaType: string): boolean {
  return CODE_EXT.test(name.toLowerCase()) || CODE_MIME.test(mediaType);
}

/** Short badge label shown on a file preview box. */
export function fileBadge(name: string, mediaType: string): string {
  const lower = name.toLowerCase();
  if (mediaType.startsWith("image/")) return "Photo";
  if (mediaType.startsWith("audio/")) return "Audio";
  if (mediaType.startsWith("video/")) return "Video";
  if (mediaType === "application/pdf" || lower.endsWith(".pdf")) return "PDF";
  if (mediaType === "application/json" || lower.endsWith(".json")) return "JSON";
  if (mediaType === "text/markdown" || lower.endsWith(".md") || lower.endsWith(".markdown")) return "Markdown";
  if (isCodeFile(name, mediaType)) return "Code";
  return "Text";
}

export type ProcessedParts = {
  images: FileUIPart[];
  /** Audio (as small WAV) and video clips. */
  media: FileUIPart[];
  documents: AttachmentData[];
  errors: string[];
};

const AUDIO_EXT = /\.(mp3|m4a|aac|wav|ogg|opus|oga|flac|weba|amr|3gp)$/;
const VIDEO_EXT = /\.(mp4|mov|webm|mkv|m4v|3gp|avi)$/;

export function kindOf(name: string, mediaType: string): AttachmentKind | "image" | "audio" | "video" | null {
  const lower = name.toLowerCase();
  if (mediaType.startsWith("image/")) return "image";
  if (mediaType.startsWith("audio/") || (!mediaType.startsWith("video/") && AUDIO_EXT.test(lower))) return "audio";
  if (mediaType.startsWith("video/") || VIDEO_EXT.test(lower)) return "video";
  if (mediaType === "application/pdf" || lower.endsWith(".pdf")) return "pdf";
  if (mediaType === "application/json" || lower.endsWith(".json")) return "json";
  if (mediaType === "text/markdown" || lower.endsWith(".md") || lower.endsWith(".markdown")) return "markdown";
  if (mediaType.startsWith("text/") || lower.endsWith(".txt")) return "text";
  // Code, markup, style, config and CSV files travel as readable plain text.
  if (isCodeFile(name, mediaType)) return "text";
  return null;
}

async function dataUrlToBytes(url: string): Promise<Uint8Array> {
  // Decode data URLs directly first: some Android WebViews block fetch() on data: URLs.
  if (url.startsWith("data:")) {
    try {
      return dataUrlToBytesSync(url);
    } catch {
      // Fall through to fetch for unusual payloads.
    }
  }
  const res = await fetch(url);
  return new Uint8Array(await res.arrayBuffer());
}

async function shrinkImage(url: string, maxSide = 1280, quality = 0.82): Promise<string> {
  const img = new Image();
  img.decoding = "async";
  img.src = url;
  await img.decode();
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return url;
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL("image/jpeg", quality);
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function encodeWav(samples: Float32Array, sampleRate: number): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i] ?? 0));
    view.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
  }
  return new Blob([buffer], { type: "audio/wav" });
}

/** Any audio (or a video's soundtrack) -> 16 kHz mono WAV, first five minutes. */
export async function toListenableWav(bytes: Uint8Array): Promise<{ url: string; seconds: number; trimmed: boolean }> {
  const Ctx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctx();
  try {
    const decoded = await ctx.decodeAudioData(bytes.slice().buffer);
    const rate = 16_000;
    const seconds = Math.min(decoded.duration, MAX_AUDIO_SECONDS);
    const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(seconds * rate)), rate);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start(0);
    const rendered = await offline.startRendering();
    const url = await blobToDataUrl(encodeWav(rendered.getChannelData(0), rate));
    return { url, seconds, trimmed: decoded.duration > MAX_AUDIO_SECONDS };
  } finally {
    void ctx.close();
  }
}

export async function pdfToText(bytes: Uint8Array): Promise<{ text: string; pages: number; unreadable: number }> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();
  const loadingTask = pdfjs.getDocument({ data: bytes });
  const doc = await loadingTask.promise;
  const pages: string[] = [];
  let unreadable = 0;
  try {
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    const text = content.items.map(item => "str" in item ? item.str + (item.hasEOL ? "\n" : " ") : "").join("");
    if (!text.trim()) unreadable++;
    pages.push(text);
    page.cleanup();
    if (i % 10 === 0) await new Promise(resolve => setTimeout(resolve, 0));
  }
  return { text: pages.join("\n\n"), pages: doc.numPages, unreadable };
  } finally { await loadingTask.destroy(); }
}

export async function processFiles(files: FileUIPart[]): Promise<ProcessedParts> {
  const result: ProcessedParts = { images: [], media: [], documents: [], errors: [] };

  for (const file of files) {
    const name = file.filename ?? "file";
    const kind = kindOf(name, file.mediaType ?? "");
    try {
      if (!kind) {
        result.errors.push(`${name}: Pi can take photos, audio, videos, PDFs, JSON, TXT, Markdown and code files.`);
        continue;
      }
      if (kind === "image") {
        let url: string;
        try {
          url = await shrinkImage(file.url);
        } catch {
          // Some browsers cannot decode certain photos (for example HEIC). Send the
          // original when it is already a valid server URL so vision still gets a chance.
          if (!/^(?:data:image\/|https?:\/\/)/i.test(file.url)) throw new Error("image decode failed");
          url = file.url;
        }
        const mediaType = url.startsWith("data:image/jpeg") ? "image/jpeg" : file.mediaType || "image/jpeg";
        result.images.push({ type: "file", mediaType, filename: name, url });
        continue;
      }
      if (kind === "audio") {
        const { url, trimmed } = await toListenableWav(await dataUrlToBytes(file.url));
        if (trimmed) result.errors.push(`${name}: Pi will listen to the first 5 minutes.`);
        result.media.push({ type: "file", mediaType: "audio/wav", filename: name, url });
        continue;
      }
      if (kind === "video") {
        const bytes = await dataUrlToBytes(file.url);
        if (bytes.byteLength <= MAX_VIDEO_BYTES) {
          result.media.push({ type: "file", mediaType: file.mediaType || "video/mp4", filename: name, url: file.url });
        } else {
          const { url } = await toListenableWav(bytes);
          result.errors.push(`${name}: the video is large, so Pi will listen to its sound.`);
          result.media.push({ type: "file", mediaType: "audio/wav", filename: name, url });
        }
        continue;
      }
      const bytes = await dataUrlToBytes(file.url);
      const pdf = kind === "pdf" ? await pdfToText(bytes) : null;
      const raw = pdf?.text ?? new TextDecoder().decode(bytes);
      const indexed = await indexDocument(raw, kind === "json");
      if (!indexed.text.trim()) {
        result.errors.push(`${name}: no readable text found. Scanned pages need OCR.`);
        continue;
      }
      if (pdf?.unreadable) result.errors.push(`${name}: ${pdf.unreadable} pages have no readable text; scanned pages need OCR.`);
      result.documents.push({ name, kind, ...indexed, size: bytes.byteLength,
        ...(pdf ? { pages: pdf.pages } : {}), sourceUrl: file.url, sourceType: file.mediaType || (kind === "pdf" ? "application/pdf" : "application/json") });
    } catch (error) {
      console.error("[pi] attachment failed", name, error);
      result.errors.push(`${name}: couldn't be read.`);
    }
  }
  return result;
}

export function documentsToMemories(docs: AttachmentData[], makeId: () => string): Memory[] {
  const now = Date.now();
  return docs.map((d) => ({
    id: makeId(),
    name: d.name,
    kind: d.kind,
    text: d.text,
    addedAt: now,
    characters: d.characters ?? [],
    chunks: d.chunks ?? [],
    ...(d.pages ? { pages: d.pages } : {}),
    ...(d.sourceUrl ? { sourceUrl: d.sourceUrl, sourceType: d.sourceType } : {}),
    purpose: d.purpose ?? "memory",
  }));
}

/** The light version kept in the chat bubble (the whole text is in memory). */
export function toPreview(d: AttachmentData): AttachmentData {
  const { chunks: _chunks, sourceUrl: _url, sourceType: _type, ...preview } = d;
  return { ...preview, text: d.text.slice(0, PREVIEW_CHARS), preview: d.text.length > PREVIEW_CHARS };
}
