import { describe, expect, it } from "vitest";

import {
  bytesToBase64,
  dataUrlToBytesSync,
  mimeFromName,
  normalizeMediaType,
  readFileAsDataUrl,
  readFileAsText,
  readSharedFile,
  safeFileName,
} from "@/lib/pi/file-reader";

describe("Secure fallback file reader", () => {
  it("cleans shared file names and strips path pieces", () => {
    expect(safeFileName("../../secret/photo.jpg")).toBe("photo.jpg");
    expect(safeFileName("C:\\Users\\a\\report?.pdf")).toBe("report_.pdf");
    expect(safeFileName("   ", "shared-file")).toBe("shared-file");
  });

  it("infers MIME types from the name when the WebView sends none", () => {
    expect(mimeFromName("holiday.HEIC")).toBe("image/heic");
    expect(mimeFromName("clip.mp4")).toBe("video/mp4");
    expect(mimeFromName("notes.md")).toBe("text/markdown");
    expect(normalizeMediaType("", "photo.png")).toBe("image/png");
    expect(normalizeMediaType("application/octet-stream", "photo.png")).toBe("image/png");
    expect(normalizeMediaType("bad type", "photo.png")).toBe("image/png");
    expect(normalizeMediaType("image/jpeg; charset=binary", "x")).toBe("image/jpeg");
  });

  it("reads text files through the text path", async () => {
    const file = new File(["hello Pi"], "note.txt", { type: "text/plain" });
    const payload = await readSharedFile(file);
    expect(payload).toMatchObject({ name: "note.txt", mediaType: "text/plain", text: "hello Pi" });
    expect(payload.dataUrl).toBeUndefined();
  });

  it("reads photos into a clean base64 data URL for vision", async () => {
    const file = new File([new Uint8Array([1, 2, 3])], "photo.jpg", { type: "" });
    const payload = await readSharedFile(file, { prefer: "dataUrl" });
    expect(payload.mediaType).toBe("image/jpeg");
    expect(payload.dataUrl).toBe("data:image/jpeg;base64,AQID");
    expect(payload.base64).toBe("AQID");
    expect(Array.from(dataUrlToBytesSync(payload.dataUrl ?? ""))).toEqual([1, 2, 3]);
  });

  it("falls back to manual base64 when FileReader fails", async () => {
    const original = FileReader.prototype.readAsDataURL;
    FileReader.prototype.readAsDataURL = function fail(this: FileReader) {
      this.onerror?.(new ProgressEvent("error") as ProgressEvent<FileReader>);
    };
    try {
      const file = new File([new Uint8Array([9, 9])], "pic.png", { type: "image/png" });
      const url = await readFileAsDataUrl(file, "image/png");
      expect(url).toBe("data:image/png;base64,CQk=");
    } finally {
      FileReader.prototype.readAsDataURL = original;
    }
  });

  it("falls back to FileReader or TextDecoder when Blob.text is missing", async () => {
    const file = new File(["fallback text"], "note.md", { type: "text/markdown" });
    Object.defineProperty(file, "text", { value: undefined, configurable: true });
    expect(await readFileAsText(file)).toBe("fallback text");
  });

  it("rejects files over the size limit before reading", async () => {
    const file = new File([new Uint8Array(10)], "big.txt", { type: "text/plain" });
    await expect(readSharedFile(file, { maxBytes: 5 })).rejects.toThrow(/too large/i);
  });

  it("encodes bytes to base64 and decodes data URLs in both base64 and plain form", () => {
    expect(bytesToBase64(new Uint8Array([104, 105]))).toBe("aGk=");
    expect(new TextDecoder().decode(dataUrlToBytesSync("data:text/plain,hello%20Pi"))).toBe("hello Pi");
  });
});
