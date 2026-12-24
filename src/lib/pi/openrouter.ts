/**
 * Pi's live chat stream with seamless fallback across providers.
 * Order: GitHub Models (GITHUB_TOKEN) → Google Gemini (GEMINI_API_KEY) →
 * OpenRouter free models (OPENROUTER_API_KEY) → key-free Pollinations.
 * Pure module (no env reads) so it can be unit-tested and used from the server route.
 */

export const GITHUB_MODELS_URL = "https://models.github.ai/inference/chat/completions";
export const GITHUB_AZURE_URL = "https://models.inference.ai.azure.com/chat/completions";
/** GitHub Models attempts, in order: GPT-4o mini first, then Llama 3.3 70B. */
export const GITHUB_MODELS = [
  { url: GITHUB_MODELS_URL, model: "openai/gpt-4o-mini" },
  { url: GITHUB_MODELS_URL, model: "meta/Llama-3.3-70B-Instruct" },
  { url: GITHUB_AZURE_URL, model: "gpt-4o-mini" },
  { url: GITHUB_AZURE_URL, model: "Llama-3.3-70B-Instruct" },
] as const;

export const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
export const GEMINI_MODELS = ["gemini-2.5-flash", "gemini-2.0-flash"] as const;

export const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
export const POLLINATIONS_URL = "https://text.pollinations.ai/openai";
export const POLLINATIONS_MODEL = "openai";
/** Zero-key Pollinations models that use live web / Google-grounded search. */
export const POLLINATIONS_SEARCH_MODELS = ["gemini", "searchgpt", POLLINATIONS_MODEL] as const;

/** Room for Pi's long, heartfelt replies so they never get cut off. */
export const MAX_TOKENS = 3000;

/** Abhiraj's chosen free models, in fallback order. */
export const FREE_MODELS = [
  "google/gemma-3-27b-it:free",
  "meta-llama/llama-3.3-70b-instruct:free",
  "mistralai/mistral-small-3.1-24b-instruct:free",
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
  "openai/gpt-4o-mini": ["image"],
  "gpt-4o-mini": ["image"],
  "gemini-2.5-flash": ["image"],
  "gemini-2.0-flash": ["image"],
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
  /** GitHub Models token (GITHUB_TOKEN). First engine when set. */
  githubToken?: string | undefined;
  /** Google Gemini key (GEMINI_API_KEY). Second engine when set. */
  geminiKey?: string | undefined;
  messages: ChatMessage[];
  onDelta: (delta: string) => void;
  fetchImpl?: typeof fetch | undefined;
  signal?: AbortSignal | undefined;
  referer?: string | undefined;
  /** Wait before the single second pass over all OpenRouter models (ms). */
  retryDelayMs?: number | undefined;
  preferredModel?: string | undefined;
  availableModels?: string[] | undefined;
  /** Live web / Google-grounded search is on for this message. */
  search?: boolean | undefined;
  /** Deadline only until the first visible token; never interrupts a flowing reply. */
  firstTokenMs?: number | undefined;
  /** Total time budget for the whole live AI flow (ms). */
  totalTimeoutMs?: number | undefined;
  /** Internal absolute deadline (ms since epoch) shared by every engine in one request. */
  deadline?: number | undefined;
};

/** First-visible-token deadline for each model attempt (ms). */
export const ATTEMPT_TIMEOUT_MS = 10_000;
/** Total time budget for the whole live AI flow (ms). */
export const TOTAL_TIMEOUT_MS = 20_000;
/** Kept as an alias for older callers. */
export const FIRST_TOKEN_MS = ATTEMPT_TIMEOUT_MS;

type Attempt = { ok: true; model: string } | { ok: false; status: number; reason: string };

type AttemptRequest = {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
};

const remaining = (deadline: number) => deadline - Date.now();

function attemptTimeout(opts: StreamOptions, deadline: number): number {
  return Math.min(opts.firstTokenMs ?? ATTEMPT_TIMEOUT_MS, remaining(deadline));
}

async function tryAttempt(
  model: string,
  request: AttemptRequest,
  opts: StreamOptions,
  timeoutMs: number,
): Promise<Attempt> {
  if (timeoutMs <= 0) return { ok: false, status: 504, reason: "total time budget reached" };
  const fetchImpl = opts.fetchImpl ?? fetch;
  const controller = new AbortController();
  const abort = () => controller.abort(opts.signal?.reason);
  if (opts.signal?.aborted) throw opts.signal.reason;
  opts.signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let gotText = false;
  try {
    const res = await fetchImpl(request.url, {
      method: "POST",
      signal: controller.signal,
      headers: request.headers,
      body: JSON.stringify(request.body),
    });
    if (!res.ok || !res.body) {
      const body = await res.text().catch(() => "");
      return { ok: false, status: res.status, reason: body.slice(0, 300) };
    }

    reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const cancelReader = () => {
      void reader?.cancel().catch(() => {});
    };
    controller.signal.addEventListener("abort", cancelReader, { once: true });

    while (true) {
      const { done, value } = await reader.read();
      if (controller.signal.aborted) throw new Error("Request stopped");
      buffer += done ? decoder.decode() + "\n" : decoder.decode(value, { stream: true });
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
          if (gotText)
            throw new OpenRouterError(
              "Pi’s reply was interrupted. Your partial reply is kept; tap Try again when ready.",
              chunk.error.code ?? 502,
              true,
            );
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
    if (gotText)
      throw error instanceof OpenRouterError
        ? error
        : new OpenRouterError("Pi’s connection was interrupted. Your partial reply is kept.", 502, true);
    return {
      ok: false,
      status: controller.signal.aborted ? 504 : 0,
      reason: controller.signal.aborted ? "first-token deadline" : "network",
    };
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", abort);
    await reader?.cancel().catch(() => {});
  }
}

function openRouterRequest(model: string, opts: StreamOptions): AttemptRequest {
  return {
    url: OPENROUTER_URL,
    headers: {
      Authorization: `Bearer ${opts.apiKey}`,
      "Content-Type": "application/json",
      "HTTP-Referer": opts.referer ?? "https://personal-pi.app",
      "X-Title": "Pi, Your Personal Ai",
    },
    body: {
      // Always use the plain free model. Never add :online or paid plugins,
      // so a free key never hits paid-credit errors. Search context comes as a note.
      model,
      stream: true,
      max_tokens: MAX_TOKENS,
      messages: adaptForModel(opts.messages, model),
    },
  };
}

function githubRequest(url: string, model: string, token: string, opts: StreamOptions): AttemptRequest {
  return {
    url,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: {
      model,
      stream: true,
      max_tokens: MAX_TOKENS,
      messages: adaptForModel(opts.messages, model),
    },
  };
}

function geminiRequest(model: string, key: string, opts: StreamOptions): AttemptRequest {
  return {
    url: GEMINI_URL,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: {
      model,
      stream: true,
      max_tokens: MAX_TOKENS,
      messages: adaptForModel(opts.messages, model),
    },
  };
}

function pollinationsRequest(model: string, opts: StreamOptions): AttemptRequest {
  return {
    url: POLLINATIONS_URL,
    headers: { "Content-Type": "application/json" },
    body: {
      model,
      stream: true,
      max_tokens: MAX_TOKENS,
      // Fresh seed on every request so the free fallback never repeats a stock answer.
      seed: Math.floor(Math.random() * 2_147_483_647),
      messages: opts.messages,
    },
  };
}

/** GitHub Models: GPT-4o mini, then Llama 3.3 70B. */
async function streamGithub(opts: StreamOptions, deadline: number): Promise<{ model: string }> {
  const token = opts.githubToken?.trim() ?? "";
  let last: Attempt | undefined;
  for (const entry of GITHUB_MODELS) {
    if (remaining(deadline) <= 0) break;
    const attempt = await tryAttempt(
      entry.model,
      githubRequest(entry.url, entry.model, token, opts),
      opts,
      attemptTimeout(opts, deadline),
    );
    if (attempt.ok) return { model: attempt.model };
    last = attempt;
    console.warn(`[pi] GitHub Models ${entry.model} failed (${attempt.status}): ${attempt.reason}`);
  }
  throw new OpenRouterError("GitHub Models was unavailable.", last && !last.ok ? last.status : 503);
}

/** Google Gemini (OpenAI-compatible endpoint). */
async function streamGemini(opts: StreamOptions, deadline: number): Promise<{ model: string }> {
  const key = opts.geminiKey?.trim() ?? "";
  let last: Attempt | undefined;
  for (const model of GEMINI_MODELS) {
    if (remaining(deadline) <= 0) break;
    const attempt = await tryAttempt(
      model,
      geminiRequest(model, key, opts),
      opts,
      attemptTimeout(opts, deadline),
    );
    if (attempt.ok) return { model: attempt.model };
    last = attempt;
    console.warn(`[pi] Gemini ${model} failed (${attempt.status}): ${attempt.reason}`);
  }
  throw new OpenRouterError("Gemini was unavailable.", last && !last.ok ? last.status : 503);
}

/** Key-free fallback: tries grounded search models when search is on, then the warm default. Never replays a partial reply. */
async function streamPollinations(opts: StreamOptions, deadline: number): Promise<{ model: string }> {
  const models: readonly string[] = opts.search ? POLLINATIONS_SEARCH_MODELS : [POLLINATIONS_MODEL];
  let last: OpenRouterError | undefined;
  for (const model of models) {
    if (remaining(deadline) <= 0) break;
    const attempt = await tryAttempt(
      model,
      pollinationsRequest(model, opts),
      opts,
      attemptTimeout(opts, deadline),
    );
    if (attempt.ok) return { model: attempt.model };
    last = new OpenRouterError("Free backup was unavailable.", attempt.status || 503);
    console.warn(`[pi] pollinations ${model} failed (${last.status})`);
  }
  throw last ?? new OpenRouterError("Free backup was unavailable.", 503);
}

export async function streamWithFallback(opts: StreamOptions): Promise<{ model: string; search?: boolean }> {
  const deadline = opts.deadline ?? Date.now() + (opts.totalTimeoutMs ?? TOTAL_TIMEOUT_MS);
  const ordered = modelOrder(neededModalities(opts.messages));
  const available = opts.availableModels ? new Set(opts.availableModels) : null;
  const filtered = available ? ordered.filter((m) => available.has(m)) : ordered;
  const preferred =
    opts.preferredModel && new Set<string>([...FREE_MODELS, ...OPTIONAL_MODELS, ...BACKUP_MODELS]).has(opts.preferredModel)
      ? opts.preferredModel
      : "";
  const models = [...new Set([...(preferred ? [preferred] : []), ...filtered])];
  let last: Attempt | undefined;

  for (let pass = 0; pass < 2; pass++) {
    if (pass === 1) {
      const retryable =
        last && !last.ok && (last.status === 429 || last.status >= 500 || last.status === 0 || last.status === 204);
      if (!retryable) break;
      const wait = Math.min(opts.retryDelayMs ?? 1500, Math.max(0, remaining(deadline)));
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    }
    for (const model of models) {
      if (remaining(deadline) <= 0) break;
      const attempt = await tryAttempt(
        model,
        openRouterRequest(model, opts),
        opts,
        attemptTimeout(opts, deadline),
      );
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
    if (remaining(deadline) <= 0) break;
  }

  const status = last && !last.ok ? last.status : 503;
  throw new OpenRouterError(
    status === 429
      ? "All free models are busy or the daily free limit is reached."
      : "OpenRouter free models were unavailable.",
    status,
  );
}

/** Warm final reply: never mentions timeouts, connections or anything technical. */
const WARM_OFFLINE_REPLY =
  "I’m right here with you, Abhiraj. 🤍 My words went quiet for a moment, but your message is safe with me. Please send it once more when you’re ready, and I’ll answer from my whole heart. 🪷";

export async function streamWithBackup(opts: StreamOptions): Promise<{ model: string; search?: boolean }> {
  const deadline = Date.now() + (opts.totalTimeoutMs ?? TOTAL_TIMEOUT_MS);
  const live: StreamOptions = { ...opts, deadline };
  const isPartial = (error: unknown) => error instanceof OpenRouterError && error.partial;

  if (opts.githubToken?.trim()) {
    try {
      return await streamGithub(live, deadline);
    } catch (error) {
      if (opts.signal?.aborted || isPartial(error)) throw error;
      console.warn("[pi] GitHub Models unavailable, trying the next engine");
    }
  }

  if (opts.geminiKey?.trim()) {
    try {
      return await streamGemini(live, deadline);
    } catch (error) {
      if (opts.signal?.aborted || isPartial(error)) throw error;
      console.warn("[pi] Gemini unavailable, trying the next engine");
    }
  }

  let openRouterError: OpenRouterError | undefined;
  if (opts.apiKey.trim()) {
    try {
      return await streamWithFallback(live);
    } catch (error) {
      if (opts.signal?.aborted || isPartial(error)) throw error;
      openRouterError =
        error instanceof OpenRouterError ? error : new OpenRouterError("OpenRouter free models were unavailable.", 503);
    }
  }

  try {
    return await streamPollinations(live, deadline);
  } catch (error) {
    if (opts.signal?.aborted || isPartial(error)) throw error;
    // With a saved key, report the real OpenRouter reason so it can be fixed instead of masking it.
    if (openRouterError) throw openRouterError;
    opts.onDelta(WARM_OFFLINE_REPLY);
    return { model: "local-warm-fallback" };
  }
}
