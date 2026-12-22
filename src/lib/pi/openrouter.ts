/**
 * OpenRouter chat with automatic fallback across free models.
 * Pure module (no env reads) so it can be unit-tested and used from the server route.
 */

export const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
export const POLLINATIONS_URL = "https://text.pollinations.ai/openai";
export const POLLINATIONS_MODEL = "openai";
/** Zero-key Pollinations models that use live web / Google-grounded search. */
export const POLLINATIONS_SEARCH_MODELS = ["gemini", "searchgpt", POLLINATIONS_MODEL] as const;

/** Adds OpenRouter's live web-search suffix once, e.g. model:online. */
export function onlineModel(model: string): string {
  return model.endsWith(":online") ? model : `${model}:online`;
}

/** Room for Pi's long, heartfelt replies so they never get cut off. */
export const MAX_TOKENS = 3000;

/** Abhiraj's chosen conversation models, in fallback order. */
export const FREE_MODELS = [
  "openrouter/free",
  "meta-llama/llama-3.3-70b-instruct:free",
  "openai/gpt-oss-120b:free",
  "google/gemma-3-27b-it:free",
  "nousresearch/hermes-3-llama-3.1-405b:free",
  "deepseek/deepseek-chat-v3-0324:free",
] as const;

/** Paid models Abhiraj can pick in Settings once his OpenRouter account has credits. */
export const OPTIONAL_MODELS = ["anthropic/claude-3.5-sonnet", "openai/gpt-4o-mini"] as const;

/** Newer free models added as extra safety nets (two of the chosen ones were retired by OpenRouter). */
export const BACKUP_MODELS = ["google/gemma-4-31b-it:free", "nvidia/nemotron-3.5-super-vl:free"] as const;

/** Free models that can hear audio and/or watch video. */
export const MEDIA_MODELS = [
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
  "google/gemma-4-31b-it:free",
  "google/gemma-4-26b-a4b-it:free",
  "nvidia/nemotron-3.5-super-vl:free",
] as const;

export type Modality = "image" | "audio" | "video";

const CAPABILITIES: Record<string, Modality[]> = {
  "openrouter/free": ["image"],
  "google/gemma-3-27b-it:free": ["image"],
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free": ["image", "audio", "video"],
  "google/gemma-4-31b-it:free": ["image", "video"],
  "google/gemma-4-26b-a4b-it:free": ["image", "video"],
  "nvidia/nemotron-3.5-super-vl:free": ["image", "video"],
};

export function canHandle(model: string, modality: Modality): boolean {
  return CAPABILITIES[model]?.includes(modality) ?? false;
}

export type ContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } }
  | { type: "input_audio"; input_audio: { data: string; format: string } }
  | { type: "video_url"; video_url: { url: string } };

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string | ContentPart[];
};

const PART_MODALITY: Partial<Record<ContentPart["type"], Modality>> = {
  image_url: "image",
  input_audio: "audio",
  video_url: "video",
};

export function neededModalities(messages: ChatMessage[]): Modality[] {
  const found = new Set<Modality>();
  for (const m of messages) {
    if (!Array.isArray(m.content)) continue;
    for (const p of m.content) {
      const mod = PART_MODALITY[p.type];
      if (mod) found.add(mod);
    }
  }
  return [...found];
}

/**
 * Models that can take in everything shared come first (best match first),
 * then the chosen conversation models, then backups. Never repeats a model.
 */
export function modelOrder(needs: Modality[] | boolean): string[] {
  const list: Modality[] = typeof needs === "boolean" ? (needs ? ["image"] : []) : needs;
  const conversation = [...new Set<string>([...FREE_MODELS, ...BACKUP_MODELS])];
  if (list.length === 0) return conversation;
  const pool = [...new Set<string>([...MEDIA_MODELS, ...conversation])];
  const score = (model: string) => list.filter((n) => canHandle(model, n)).length;
  return pool
    .map((model, index) => ({ model, index, score: score(model) }))
    .sort((x, y) => y.score - x.score || x.index - y.index)
    .map((x) => x.model);
}

export function messagesHaveImages(messages: ChatMessage[]): boolean {
  return neededModalities(messages).includes("image");
}

const MISSING_NOTE: Record<Modality, string> = {
  image: "[Abhiraj shared a photo with you, but you can't see it right now]",
  audio: "[Abhiraj shared an audio clip, but you can't listen to it right now — tell him gently]",
  video: "[Abhiraj shared a video, but you can't watch it right now — tell him gently]",
};

/** Swaps anything a model can't take in for an honest note. */
export function adaptForModel(messages: ChatMessage[], model: string): ChatMessage[] {
  return messages.map((m) => {
    if (!Array.isArray(m.content)) return m;
    const parts: ContentPart[] = m.content.map((p) => {
      const mod = PART_MODALITY[p.type];
      return mod && !canHandle(model, mod) ? { type: "text", text: MISSING_NOTE[mod] } : p;
    });
    if (parts.every((p) => p.type === "text")) {
      return { ...m, content: parts.map((p) => (p as { text: string }).text).join("\n") };
    }
    return { ...m, content: parts };
  });
}

export class OpenRouterError extends Error {
  constructor(
    message: string,
    public status: number,
    public partial = false,
  ) {
    super(message);
    this.name = "OpenRouterError";
  }
}

type StreamOptions = {
  apiKey: string;
  messages: ChatMessage[];
  onDelta: (delta: string) => void;
  fetchImpl?: typeof fetch | undefined;
  signal?: AbortSignal | undefined;
  referer?: string | undefined;
  /** Wait before the single second pass over all models (ms). */
  retryDelayMs?: number | undefined;
  preferredModel?: string | undefined;
  availableModels?: string[] | undefined;
  /** Live web / Google-grounded search is on for this message. */
  search?: boolean | undefined;
  /** Deadline only until the first visible token; never interrupts a flowing reply. */
  firstTokenMs?: number;
};

export const FIRST_TOKEN_MS = 15_000;

type Attempt = { ok: true; model: string } | { ok: false; status: number; reason: string };

async function tryModel(model: string, opts: StreamOptions): Promise<Attempt> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const controller = new AbortController();
  const abort = () => controller.abort(opts.signal?.reason);
  if (opts.signal?.aborted) throw opts.signal.reason;
  opts.signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(() => controller.abort(), opts.firstTokenMs ?? FIRST_TOKEN_MS);
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let gotText = false;
  try {
    const res = await fetchImpl(OPENROUTER_URL, {
      method: "POST",
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${opts.apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": opts.referer ?? "https://personal-pi.app",
        "X-Title": "Pi, Your Personal Ai",
      },
      body: JSON.stringify({
        // OpenRouter's :online variant fetches live web results with the same key.
        model: opts.search ? onlineModel(model) : model,
        stream: true,
        max_tokens: MAX_TOKENS,
        ...(opts.search ? { plugins: [{ id: "web", max_results: 5 }] } : {}),
        messages: adaptForModel(opts.messages, model),
      }),
    });
  if (!res.ok || !res.body) {
    const body = await res.text().catch(() => "");
    return { ok: false, status: res.status, reason: body.slice(0, 300) };
  }

  reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const cancelReader = () => { void reader?.cancel().catch(() => {}); };
  controller.signal.addEventListener('abort', cancelReader, { once: true });

  while (true) {
    const { done, value } = await reader.read();
    if (controller.signal.aborted) throw new Error('Request stopped');
    buffer += done ? decoder.decode() + '\n' : decoder.decode(value, { stream: true });
    let newline: number;
    while ((newline = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (!line.startsWith("data:")) continue; // comments like ": OPENROUTER PROCESSING"
      const data = line.slice(5).trim();
      if (data === "[DONE]") continue;
      let chunk: {
        error?: { message?: string; code?: number };
        choices?: { delta?: { content?: string | null } }[];
      };
      try {
        chunk = JSON.parse(data);
      } catch {
        continue;
      }
      if (chunk.error) {
        if (gotText) throw new OpenRouterError('Pi’s reply was interrupted. Your partial reply is kept; tap Try again when ready.', chunk.error.code ?? 502, true);
        await reader.cancel().catch(() => {});
        return {
          ok: false,
          status: chunk.error.code ?? 502,
          reason: chunk.error.message ?? "stream error",
        };
      }
      const delta = chunk.choices?.[0]?.delta?.content;
      if (delta) {
        clearTimeout(timer);
        gotText = true;
        opts.onDelta(delta);
      }
    }
    if (done) break;
  }

  if (!gotText) return { ok: false, status: 204, reason: "empty reply" };
  return { ok: true, model };
  } catch (error) {
    if (opts.signal?.aborted) throw error;
    if (gotText) throw error instanceof OpenRouterError ? error : new OpenRouterError('Pi’s connection was interrupted. Your partial reply is kept.', 502, true);
    return { ok: false, status: controller.signal.aborted ? 504 : 0, reason: controller.signal.aborted ? 'first-token deadline' : 'network' };
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', abort);
    await reader?.cancel().catch(() => {});
  }
}

/**
 * Streams a reply, trying each free model in turn until one answers.
 * One bounded second pass runs when every model was busy (429/5xx/empty).
 * A rejected key (401/403) stops immediately because every model would fail the same way.
 */
async function pollinationsAttempt(model: string, opts: StreamOptions): Promise<{ model: string }> {
  const controller = new AbortController();
  const abort = () => controller.abort(opts.signal?.reason);
  if (opts.signal?.aborted) throw opts.signal.reason;
  opts.signal?.addEventListener("abort", abort, { once: true });
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let gotText = false;
  try {
    const response = await (opts.fetchImpl ?? fetch)(POLLINATIONS_URL, {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        stream: true,
        max_tokens: MAX_TOKENS,
        // Fresh seed on every request so the free fallback never repeats a stock answer.
        seed: Math.floor(Math.random() * 2_147_483_647),
        messages: opts.messages,
      }),
    });
    if (!response.ok || !response.body) throw new OpenRouterError("Free backup was unavailable.", response.status || 503);
    reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { done, value } = await reader.read();
      if (controller.signal.aborted) throw new OpenRouterError("Free backup was stopped.", 504);
      buffer += done ? decoder.decode() + "\n" : decoder.decode(value, { stream: true });
      let newline: number;
      while ((newline = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") continue;
        try {
          const chunk = JSON.parse(data) as { choices?: { delta?: { content?: string | null } }[] };
          const delta = chunk.choices?.[0]?.delta?.content;
          if (delta) {
            gotText = true;
            opts.onDelta(delta);
          }
        } catch {
          continue;
        }
      }
      if (done) break;
    }
    if (!gotText) throw new OpenRouterError("Free backup returned an empty reply.", 204);
    return { model };
  } finally {
    opts.signal?.removeEventListener("abort", abort);
    await reader?.cancel().catch(() => {});
  }
}

/** Key-free fallback: tries grounded search models when search is on, then the warm default. Never replays a partial reply. */
async function streamPollinations(opts: StreamOptions): Promise<{ model: string }> {
  const models: readonly string[] = opts.search ? POLLINATIONS_SEARCH_MODELS : [POLLINATIONS_MODEL];
  let last: OpenRouterError | undefined;
  for (const model of models) {
    try {
      return await pollinationsAttempt(model, opts);
    } catch (error) {
      if (opts.signal?.aborted) throw error;
      last = error instanceof OpenRouterError ? error : new OpenRouterError("Free backup was unavailable.", 503);
      console.warn(`[pi] pollinations ${model} failed (${last.status})`);
    }
  }
  throw last ?? new OpenRouterError("Free backup was unavailable.", 503);
}

export async function streamWithFallback(opts: StreamOptions): Promise<{ model: string; search?: boolean }> {
  const ordered = modelOrder(neededModalities(opts.messages));
  const available = opts.availableModels ? new Set(opts.availableModels) : null;
  const filtered = available ? ordered.filter((m) => available.has(m)) : ordered;
  const preferred = opts.preferredModel && new Set<string>([...FREE_MODELS, ...OPTIONAL_MODELS, ...BACKUP_MODELS]).has(opts.preferredModel) ? opts.preferredModel : "";
  const models = [...new Set([...(preferred ? [preferred] : []), ...filtered])];
  let last: Attempt | undefined;

  for (let pass = 0; pass < 2; pass++) {
    if (pass === 1) {
      const retryable = last && !last.ok && (last.status === 429 || last.status >= 500 || last.status === 0 || last.status === 204);
      if (!retryable) break;
      await new Promise((resolve) => setTimeout(resolve, opts.retryDelayMs ?? 1500));
    }
    for (const model of models) {
      const attempt = await tryModel(model, opts);
      if (attempt.ok) return { model: attempt.model };
      last = attempt;
      console.warn(`[pi] ${model} failed (${attempt.status}): ${attempt.reason}`);
      if (attempt.status === 401 || attempt.status === 403) {
        throw new OpenRouterError("Your OpenRouter key was not accepted. Check it in Settings.", attempt.status);
      }
      if (attempt.status === 402) {
        throw new OpenRouterError("OpenRouter says this key is out of credits or over its free daily limit.", 402);
      }
    }
  }

  const status = last && !last.ok ? last.status : 503;
  throw new OpenRouterError(
    status === 429
      ? "All free models are busy or the daily free limit is reached."
      : "OpenRouter free models were unavailable.",
    status,
  );
}

const WARM_OFFLINE_REPLY = "I’m still here with you, Abhiraj. The free connection is taking a quiet pause, but your message is safe and I’m listening. Please give me one gentle moment and try sending it again. 🤍🪷";

export async function streamWithBackup(opts: StreamOptions): Promise<{ model: string; search?: boolean }> {
  let openRouterError: OpenRouterError | undefined;
  if (opts.apiKey.trim()) {
    try {
      return await streamWithFallback(opts);
    } catch (error) {
      if (opts.signal?.aborted) throw error;
      if (error instanceof OpenRouterError && error.partial) throw error;
      openRouterError = error instanceof OpenRouterError ? error : new OpenRouterError("OpenRouter free models were unavailable.", 503);
    }
  }
  try {
    return await streamPollinations(opts);
  } catch (error) {
    if (opts.signal?.aborted) throw error;
    if (error instanceof OpenRouterError && error.partial) throw error;
    // With a saved key, report the real OpenRouter reason so it can be fixed instead of masking it.
    if (openRouterError) throw openRouterError;
    opts.onDelta(WARM_OFFLINE_REPLY);
    return { model: "local-warm-fallback" };
  }
}
