import { chunkText, extractCharacters, jsonToText, selectMemoryContext } from "./memory-index";
import type { Memory } from "./types";
self.onmessage = (event: MessageEvent<{ id: string; raw?: string; json?: boolean; memories?: Memory[]; query?: string }>) => {
  const { id, raw, json, memories, query } = event.data;
  try {
    if (memories) self.postMessage({ id, result: selectMemoryContext(memories, query ?? "") });
    else {
      const text = json ? jsonToText(raw ?? "") : raw ?? "";
      self.postMessage({ id, result: { text, chunks: chunkText(text), characters: extractCharacters(text) } });
    }
  } catch (error) { self.postMessage({ id, error: error instanceof Error ? error.message : "Couldn't index the file." }); }
};
