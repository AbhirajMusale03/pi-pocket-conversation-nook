import type { UIMessage } from "ai";

export type PiMode = "normal" | "thinking";

export type AttachmentKind = "json" | "text" | "markdown" | "pdf";

export type AttachmentData = {
  name: string;
  kind: AttachmentKind;
  text: string;
  size: number;
  /** True when `text` is only a preview; the whole file lives in Pi's memory. */
  preview?: boolean;
  characters?: string[];
  pages?: number;
  chunks?: string[];
  purpose?: "memory" | "style";
  sourceUrl?: string;
  sourceType?: string;
};

export type SourceLink = { title: string; url: string; source: string };

/** A skipped live model with the exact HTTP status that made Pi move on. */
export type ProviderSkip = { provider: string; model: string; status: number };

export type PiDataParts = {
  attachment: AttachmentData;
  /** Web pages Pi looked at for this reply. */
  sources: { query: string; brief?: string; results: SourceLink[] };
  /** Research request while the 🌐 Google Search toggle is OFF. */
  searchHint: { query: string };
  /** Live models skipped before the reply arrived, with exact HTTP status codes. */
  providerStatus: { skipped: ProviderSkip[] };
};

export type PiUIMessage = UIMessage<never, PiDataParts>;

export type Thread = {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  pinned?: boolean;
  /** Stowed safely in Archived Chats. Messages are never deleted. */
  archived?: boolean;
  archivedAt?: number;
};

export type Memory = {
  id: string;
  name: string;
  kind: AttachmentKind;
  text: string;
  addedAt: number;
  /** Story characters / names detected across the whole file. */
  characters?: string[];
  pages?: number;
  chunks?: string[];
  purpose?: "memory" | "style";
  sourceUrl?: string;
  sourceType?: string;
};

export type MemoryPayload = { name: string; text: string; /** Data URL of a saved screenshot/photo memory when it fits this message. */ image?: string };
