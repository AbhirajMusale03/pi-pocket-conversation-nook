/** Turns picked files into message parts: photos are shrunk, documents become readable text. */
import type { FileUIPart } from "ai";

import { extractCharacters, jsonToText } from "./memory-index";
import type { AttachmentData, AttachmentKind, Memory } from "./types";

export const MAX_FILE_BYTES = 60 * 1024 * 1024;
/** Videos up to this size are sent whole; bigger ones are sent as their soundtrack only. */
export const MAX_VIDEO_BYTES = 20 * 1024 * 1024;
/** Pi listens to the first five minutes of any audio. */
export const MAX_AUDIO_SECONDS = 300;
/** Only this much of a file is kept inside the chat bubble; the WHOLE file goes to memory. */
const PREVIEW_CHARS = 4_000;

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
  return null;
}

async function dataUrlToBytes(url: string): Promise<Uint8Array> {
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

async function pdfToText(bytes: Uint8Array): Promise<string> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();
  const doc = await pdfjs.getDocument({ data: bytes }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    pages.push(
      content.items.map((item) => ("str" in item ? item.str : "")).join(" "),
    );
  }
  return pages.join("\n\n").trim();
}

export async function processFiles(files: FileUIPart[]): Promise<ProcessedParts> {
  const result: ProcessedParts = { images: [], media: [], documents: [], errors: [] };

  for (const file of files) {
    const name = file.filename ?? "file";
    const kind = kindOf(name, file.mediaType ?? "");
    try {
      if (!kind) {
        result.errors.push(`${name}: Pi can take photos, audio, videos, PDFs, JSON, TXT and Markdown files.`);
        continue;
      }
      if (kind === "image") {
        const url = await shrinkImage(file.url);
        result.images.push({ type: "file", mediaType: "image/jpeg", filename: name, url });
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
      let text =
        kind === "pdf" ? await pdfToText(bytes) : new TextDecoder().decode(bytes);
      if (kind === "json") text = jsonToText(text);
      if (!text.trim()) {
        result.errors.push(`${name}: no readable text found.`);
        continue;
      }
      result.documents.push({ name, kind, text, size: bytes.byteLength, characters: extractCharacters(text) });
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
    characters: d.characters ?? extractCharacters(d.text),
  }));
}

/** The light version kept in the chat bubble (the whole text is in memory). */
export function toPreview(d: AttachmentData): AttachmentData {
  if (d.text.length <= PREVIEW_CHARS) return d;
  return { ...d, text: d.text.slice(0, PREVIEW_CHARS), preview: true };
}
