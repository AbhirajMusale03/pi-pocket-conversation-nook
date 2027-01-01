import { selectMemoryContext } from "./memory-index";
import type { Memory, MemoryPayload } from "./types";

/** Retrieval must never hold up a reply for long. */
const RETRIEVE_TIMEOUT_MS = 15_000;
/** Indexing a very large file may take longer, but never hangs forever. */
const INDEX_TIMEOUT_MS = 60_000;

function runWorker<T>(data: object, timeoutMs: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./memory.worker.ts", import.meta.url), { type: "module" });
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.terminate();
      fn();
    };
    const timer = setTimeout(() => finish(() => reject(new Error("The memory worker took too long."))), timeoutMs);
    worker.onmessage = (event: MessageEvent<{ result: T; error?: string }>) => {
      finish(() => {
        if (event.data?.error) reject(new Error(event.data.error));
        else resolve(event.data.result);
      });
    };
    worker.onerror = () => finish(() => reject(new Error("Couldn't index this file. Please try again.")));
    worker.onmessageerror = () => finish(() => reject(new Error("Couldn't read this file. Please try again.")));
    worker.postMessage({ id: crypto.randomUUID(), ...data });
  });
}

export function indexDocument(raw: string, json: boolean) {
  return runWorker<{ text: string; chunks: string[]; characters: string[] }>({ raw, json }, INDEX_TIMEOUT_MS);
}

export async function memoryContext(memories: Memory[], query: string): Promise<MemoryPayload[]> {
  const style = memories.filter(m => m.purpose === "style");
  const regular = memories.filter(m => m.purpose !== "style");
  let selected: MemoryPayload[] = [];
  if (regular.length) {
    try {
      selected = await runWorker<MemoryPayload[]>({ memories: regular, query }, RETRIEVE_TIMEOUT_MS);
    } catch (error) {
      // Rock-solid fallback: if the worker fails or times out, pick the same passages on
      // the main thread so a reply is never blocked by the memory vault.
      console.warn("[pi] memory worker fallback", error);
      selected = selectMemoryContext(regular, query);
    }
  }
  return [
    ...style.map(m => {
      const image = m.sourceUrl && m.sourceType?.startsWith("image/") ? m.sourceUrl : "";
      return image
        ? { name: `Style reference: ${m.name}`, text: m.text.slice(0, 8000), image }
        : { name: `Style reference: ${m.name}`, text: m.text.slice(0, 8000) };
    }),
    ...selected,
  ];
}
