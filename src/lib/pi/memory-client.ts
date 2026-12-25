import type { Memory, MemoryPayload } from "./types";
function runWorker<T>(data: object): Promise<T> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./memory.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<{ result: T; error?: string }>) => {
      worker.terminate();
      if (event.data.error) reject(new Error(event.data.error)); else resolve(event.data.result);
    };
    worker.onerror = () => { worker.terminate(); reject(new Error("Couldn't index this file. Please try again.")); };
    worker.postMessage({ id: crypto.randomUUID(), ...data });
  });
}
export function indexDocument(raw: string, json: boolean) {
  return runWorker<{ text: string; chunks: string[]; characters: string[] }>({ raw, json });
}
export async function memoryContext(memories: Memory[], query: string): Promise<MemoryPayload[]> {
  const style = memories.filter(m => m.purpose === "style");
  const regular = memories.filter(m => m.purpose !== "style");
  const selected = regular.length ? await runWorker<MemoryPayload[]>({ memories: regular, query }) : [];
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
