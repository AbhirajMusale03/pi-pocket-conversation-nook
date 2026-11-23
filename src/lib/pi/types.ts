import type { UIMessage } from "ai";

export type PiMode = "normal" | "thinking";

export type AttachmentKind = "json" | "text" | "markdown" | "pdf";

export type AttachmentData = {
  name: string;
  kind: AttachmentKind;
  text: string;
  size: number;
};

export type SourceLink = { title: string; url: string; source: string };

export type PiDataParts = {
  attachment: AttachmentData;
  /** Web pages Pi looked at for this reply. */
  sources: { query: string; results: SourceLink[] };
};

export type PiUIMessage = UIMessage<never, PiDataParts>;

export type Thread = {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
};

export type Memory = {
  id: string;
  name: string;
  kind: AttachmentKind;
  text: string;
  addedAt: number;
};

export type MemoryPayload = { name: string; text: string };
