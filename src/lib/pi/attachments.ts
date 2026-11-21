/** Turns picked files into message parts: photos are shrunk, documents become readable text. */
import type { FileUIPart } from "ai";

import type { AttachmentData, AttachmentKind, Memory } from "./types";

export const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_TEXT_CHARS = 120_000;

export type ProcessedParts = {
  images: FileUIPart[];
  documents: AttachmentData[];
  errors: string[];
};

export function kindOf(name: string, mediaType: string): AttachmentKind | "image" | null {
  const lower = name.toLowerCase();
  if (mediaType.startsWith("image/")) return "image";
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
    if (pages.join("\n").length > MAX_TEXT_CHARS) break;
  }
  return pages.join("\n\n").trim();
}

function prettyJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

export async function processFiles(files: FileUIPart[]): Promise<ProcessedParts> {
  const result: ProcessedParts = { images: [], documents: [], errors: [] };

  for (const file of files) {
    const name = file.filename ?? "file";
    const kind = kindOf(name, file.mediaType ?? "");
    try {
      if (!kind) {
        result.errors.push(`${name}: Pi can read photos, PDFs, JSON, TXT and Markdown files.`);
        continue;
      }
      if (kind === "image") {
        const url = await shrinkImage(file.url);
        result.images.push({ type: "file", mediaType: "image/jpeg", filename: name, url });
        continue;
      }
      const bytes = await dataUrlToBytes(file.url);
      let text =
        kind === "pdf" ? await pdfToText(bytes) : new TextDecoder().decode(bytes);
      if (kind === "json") text = prettyJson(text);
      text = text.slice(0, MAX_TEXT_CHARS);
      if (!text.trim()) {
        result.errors.push(`${name}: no readable text found.`);
        continue;
      }
      result.documents.push({ name, kind, text, size: bytes.byteLength });
    } catch (error) {
      console.error("[pi] attachment failed", name, error);
      result.errors.push(`${name}: couldn't be read.`);
    }
  }
  return result;
}

export function documentsToMemories(docs: AttachmentData[], makeId: () => string): Memory[] {
  const now = Date.now();
  return docs.map((d) => ({ id: makeId(), name: d.name, kind: d.kind, text: d.text, addedAt: now }));
}
