/**
 * Pi's live chat stream with seamless fallback: GitHub Models (GITHUB_TOKEN),
 * then Gemini (GEMINI_API_KEY), OpenRouter free models (OPENROUTER_API_KEY),
 * then key-free Pollinations. Pure module (no env reads) so it can be
 * unit-tested and used from the server route.
 */

import { searchQuery, synthesizeBrief, type SearchOutcome } from "./search";

export const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
export const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
export const POLLINATIONS_URL = "https://text.pollinations.ai/openai";
export const POLLINATIONS_MODEL = "openai";
/** Zero-key Pollinations models used as the final live fallback, in order. */
export const POLLINATIONS_FALLBACK_MODELS = ["openai", "mistral"] as const;
/** Zero-key Pollinations models that use live web / Google-grounded search. */
export const POLLINATIONS_SEARCH_MODELS = ["gemini", "searchgpt", "openai", "mistral"] as const;

/** Room for Pi's long, heartfelt replies so they never get cut off. */
export const MAX_TOKENS = 3000;

/** Fast active free models on OpenRouter, in fallback order. */
export const FREE_MODELS = [
  "google/gemma-3-27b-it:free",
  "meta-llama/llama-3.3-70b-instruct:free",
  "mistralai/mistral-small-3.1-24b-instruct:free",
] as const;

/** Fast Gemini models used when a GEMINI_API_KEY is set, in fallback order. */
export const GEMINI_MODELS = ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash"] as const;

/** GitHub Models endpoint (OpenAI-compatible). GPT-4o mini first, then Llama 3.3 70B. */
export const GITHUB_MODELS_URL = "https://models.github.ai/inference/chat/completions";
export const GITHUB_MODELS = [
  { url: GITHUB_MODELS_URL, model: "openai/gpt-4o-mini" },
  { url: GITHUB_MODELS_URL, model: "meta/Llama-3.3-70B-Instruct" },
] as const;

/** Paid models Abhiraj can pick in Settings once his OpenRouter account has credits. */
export const OPTIONAL_MODELS = ["anthropic/claude-3.5-sonnet", "openai/gpt-4o-mini"] as const;

/** Extra OpenRouter models for normal chat. Kept empty so the three fast free models are the whole chain. */
export const BACKUP_MODELS: readonly string[] = [];

/** Free models that can hear audio and/or watch video. */
export const MEDIA_MODELS = [
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
  "google/gemma-4-31b-it:free",
  "google/gemma-4-26b-a4b-it:free",
  "nvidia/nemotron-3.5-super-vl:free",
] as const;

export type Modality = "image" | "audio" | "video";

/** True for Google AI Studio keys, which start with AQ. or AIza. */
export function isGeminiKey(key: string): boolean {
  const trimmed = key.trim();
  return trimmed.startsWith("AQ.") || trimmed.startsWith("AIza");
}

/** Picks the Gemini and OpenRouter keys from env or client input without mixing them up. */
export function resolveProviderKeys(input: {
  geminiKey?: string | undefined;
  openRouterKey?: string | undefined;
  clientKey?: string | undefined;
}): { geminiKey: string; openRouterKey: string } {
  const geminiRaw = input.geminiKey?.trim() ?? "";
  const openRouterRaw = input.openRouterKey?.trim() ?? "";
  const client = input.clientKey?.trim() ?? "";
  const geminiKey = isGeminiKey(geminiRaw)
    ? geminiRaw
    : isGeminiKey(client)
      ? client
      : geminiRaw && !geminiRaw.startsWith("sk-")
        ? geminiRaw
        : "";
  const openRouterKey =
    openRouterRaw ||
    (geminiRaw.startsWith("sk-or-") ? geminiRaw : "") ||
    (client && !isGeminiKey(client) ? client : "");
  return { geminiKey, openRouterKey };
}

const CAPABILITIES: Record<string, Modality[]> = {
  "openrouter/free": ["image"],
  "openai/gpt-4o-mini": ["image"],
  "gpt-4o-mini": ["image"],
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
  /** GitHub Models token (GITHUB_TOKEN). First engine when set. */
  githubToken?: string | undefined;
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
  /** Live facts or a dynamic reflection delivered when every live model is unreachable. */
  offlineReply?: string | undefined;
  /** Google AI Studio key (starts with AQ. or AIza) for Gemini flash models. */
  geminiApiKey?: string | undefined;
  /** Deadline only until the first visible token; never interrupts a flowing reply. */
  firstTokenMs?: number | undefined;
  /** Internal wall-clock deadline shared by every live attempt (ms since epoch). */
  deadline?: number | undefined;
  /** Total live time budget before the instant local reply (ms). */
  totalTimeoutMs?: number | undefined;
};

/** First-visible-token deadline for each live model attempt (10s). */
export const FIRST_TOKEN_MS = 10_000;
/** Total live budget for Normal and DeepThink (20s), then the instant local reply. */
export const RESPONSE_TIMEOUT_MS = 20_000;
/** When both keys exist, Gemini gets at most half the budget so OpenRouter still gets a turn. */
const GEMINI_SHARE_MS = 10_000;

type Attempt = { ok: true; model: string } | { ok: false; status: number; reason: string };

async function tryModel(model: string, opts: StreamOptions): Promise<Attempt> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const controller = new AbortController();
  const abort = () => controller.abort(opts.signal?.reason);
  if (opts.signal?.aborted) throw opts.signal.reason;
  opts.signal?.addEventListener('abort', abort, { once: true });
  const remaining = opts.deadline !== undefined ? opts.deadline - Date.now() : Number.POSITIVE_INFINITY;
  if (remaining <= 0) {
    opts.signal?.removeEventListener('abort', abort);
    return { ok: false, status: 504, reason: 'deadline' };
  }
  const timer = setTimeout(() => controller.abort(), Math.max(1, Math.min(opts.firstTokenMs ?? FIRST_TOKEN_MS, remaining)));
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
        // Always use the plain free model. Never add :online or paid plugins,
        // so a free key never hits paid-credit errors. Search context comes as a note.
        model,
        stream: true,
        max_tokens: MAX_TOKENS,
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

type GeminiPart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } };

type GeminiBody = {
  contents: { role: "user" | "model"; parts: GeminiPart[] }[];
  systemInstruction?: { parts: { text: string }[] };
  generationConfig: { maxOutputTokens: number };
};

/** Converts the chat messages into Gemini's native request shape. */
export function toGeminiBody(messages: ChatMessage[]): GeminiBody {
  const systemText: string[] = [];
  const contents: GeminiBody["contents"] = [];
  for (const message of messages) {
    if (message.role === "system") {
      const text =
        typeof message.content === "string"
          ? message.content
          : message.content
              .filter((part): part is { type: "text"; text: string } => part.type === "text")
              .map((part) => part.text)
              .join("\n");
      if (text.trim()) systemText.push(text);
      continue;
    }
    const parts: GeminiPart[] = [];
    if (typeof message.content === "string") {
      if (message.content.trim()) parts.push({ text: message.content });
    } else {
      for (const part of message.content) {
        if (part.type === "text") {
          if (part.text.trim()) parts.push({ text: part.text });
          continue;
        }
        if (part.type === "input_audio") {
          parts.push({ inlineData: { mimeType: `audio/${part.input_audio.format || "wav"}`, data: part.input_audio.data } });
          continue;
        }
        const url = part.type === "image_url" ? part.image_url.url : part.video_url.url;
        const match = /^data:([^;]+);base64,(.*)$/.exec(url);
        if (match) parts.push({ inlineData: { mimeType: match[1] ?? "application/octet-stream", data: match[2] ?? "" } });
      }
    }
    if (parts.length) contents.push({ role: message.role === "assistant" ? "model" : "user", parts });
  }
  const body: GeminiBody = { contents, generationConfig: { maxOutputTokens: MAX_TOKENS } };
  if (systemText.length) body.systemInstruction = { parts: [{ text: systemText.join("\n\n") }] };
  return body;
}

export function geminiUrl(model: string): string {
  return `${GEMINI_API_BASE}/${model}:streamGenerateContent?alt=sse`;
}

type GeminiChunk = {
  error?: { message?: string; code?: number };
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[];
  promptFeedback?: { blockReason?: string };
};

async function tryGemini(model: string, key: string, opts: StreamOptions): Promise<Attempt> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const controller = new AbortController();
  const abort = () => controller.abort(opts.signal?.reason);
  if (opts.signal?.aborted) throw opts.signal.reason;
  opts.signal?.addEventListener("abort", abort, { once: true });
  const remaining = opts.deadline !== undefined ? opts.deadline - Date.now() : Number.POSITIVE_INFINITY;
  if (remaining <= 0) {
    opts.signal?.removeEventListener("abort", abort);
    return { ok: false, status: 504, reason: "deadline" };
  }
  const timer = setTimeout(() => controller.abort(), Math.max(1, Math.min(opts.firstTokenMs ?? FIRST_TOKEN_MS, remaining)));
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let gotText = false;
  try {
    const res = await fetchImpl(geminiUrl(model), {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": key,
      },
      body: JSON.stringify(toGeminiBody(opts.messages)),
    });
    if (!res.ok || !res.body) {
      const body = await res.text().catch(() => "");
      return { ok: false, status: res.status, reason: body.slice(0, 300) };
    }
    reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const cancelReader = () => { void reader?.cancel().catch(() => {}); };
    controller.signal.addEventListener("abort", cancelReader, { once: true });
    while (true) {
      const { done, value } = await reader.read();
      if (controller.signal.aborted) throw new Error("Request stopped");
      buffer += done ? decoder.decode() + "\n" : decoder.decode(value, { stream: true });
      let newline: number;
      while ((newline = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (!data || data === "[DONE]") continue;
        let chunk: GeminiChunk;
        try {
          chunk = JSON.parse(data) as GeminiChunk;
        } catch {
          continue;
        }
        if (chunk.error) {
          if (gotText) throw new OpenRouterError("Pi’s reply was interrupted. Your partial reply is kept; tap Try again when ready.", chunk.error.code ?? 502, true);
          await reader.cancel().catch(() => {});
          return { ok: false, status: chunk.error.code ?? 502, reason: chunk.error.message ?? "stream error" };
        }
        const parts = chunk.candidates?.[0]?.content?.parts ?? [];
        const delta = parts
          .filter((part) => !part.thought && typeof part.text === "string")
          .map((part) => part.text ?? "")
          .join("");
        if (delta) {
          clearTimeout(timer);
          gotText = true;
          opts.onDelta(delta);
        }
      }
      if (done) break;
    }
    if (!gotText) return { ok: false, status: 204, reason: chunkReason(buffer) };
    return { ok: true, model };
  } catch (error) {
    if (opts.signal?.aborted) throw error;
    if (gotText) throw error instanceof OpenRouterError ? error : new OpenRouterError("Pi’s connection was interrupted. Your partial reply is kept.", 502, true);
    return { ok: false, status: controller.signal.aborted ? 504 : 0, reason: controller.signal.aborted ? "first-token deadline" : "network" };
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", abort);
    await reader?.cancel().catch(() => {});
  }
}

function chunkReason(buffer: string): string {
  return buffer.trim().slice(0, 100) || "empty reply";
}

/** Tries the fast Gemini flash models in order, stopping early on a rejected key. */
async function streamGemini(opts: StreamOptions, geminiKey: string): Promise<{ model: string }> {
  let last: Attempt | undefined;
  for (const model of GEMINI_MODELS) {
    if (opts.deadline !== undefined && opts.deadline - Date.now() <= 250) break;
    const attempt = await tryGemini(model, geminiKey, opts);
    if (attempt.ok) return { model: attempt.model };
    last = attempt;
    console.warn(`[pi] gemini ${model} failed (${attempt.status}): ${attempt.reason}`);
    if (attempt.status === 401 || attempt.status === 403) break;
  }
  const status = last && !last.ok ? last.status : 503;
  throw new OpenRouterError("Gemini was unavailable.", status);
}

/** GitHub Models (OpenAI-compatible streaming with a GITHUB_TOKEN). */
async function tryGithub(url: string, model: string, token: string, opts: StreamOptions): Promise<Attempt> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const controller = new AbortController();
  const abort = () => controller.abort(opts.signal?.reason);
  if (opts.signal?.aborted) throw opts.signal.reason;
  opts.signal?.addEventListener("abort", abort, { once: true });
  const remaining = opts.deadline !== undefined ? opts.deadline - Date.now() : Number.POSITIVE_INFINITY;
  if (remaining <= 0) {
    opts.signal?.removeEventListener("abort", abort);
    return { ok: false, status: 504, reason: "deadline" };
  }
  const timer = setTimeout(() => controller.abort(), Math.max(1, Math.min(opts.firstTokenMs ?? FIRST_TOKEN_MS, remaining)));
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let gotText = false;
  try {
    const res = await fetchImpl(url, {
      method: "POST",
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        stream: true,
        max_tokens: MAX_TOKENS,
        messages: adaptForModel(opts.messages, model),
      }),
    });
    if (!res.ok || !res.body) {
      const body = await res.text().catch(() => "");
      return { ok: false, status: res.status, reason: body.slice(0, 300) };
    }
    // A retired/plain reply (for example text/plain "OK") is not a stream: fail fast and fall through.
    const type = res.headers.get("content-type") ?? "";
    if (!type.includes("event-stream")) {
      const body = await res.text().catch(() => "");
      return { ok: false, status: 204, reason: body.slice(0, 120) || "empty reply" };
    }
    reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const cancelReader = () => { void reader?.cancel().catch(() => {}); };
    controller.signal.addEventListener("abort", cancelReader, { once: true });
    while (true) {
      const { done, value } = await reader.read();
      if (controller.signal.aborted) throw new Error("Request stopped");
      buffer += done ? decoder.decode() + "\n" : decoder.decode(value, { stream: true });
      let newline: number;
      while ((newline = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (!data || data === "[DONE]") continue;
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
          return { ok: false, status: chunk.error.code ?? 502, reason: chunk.error.message ?? "stream error" };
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

/** Tries GitHub Models GPT-4o mini, then Llama 3.3 70B. Stops early if the endpoint is unavailable. */
async function streamGithub(opts: StreamOptions, githubToken: string): Promise<{ model: string }> {
  let last: Attempt | undefined;
  for (const entry of GITHUB_MODELS) {
    if (opts.deadline !== undefined && opts.deadline - Date.now() <= 250) break;
    const attempt = await tryGithub(entry.url, entry.model, githubToken, opts);
    if (attempt.ok) return { model: attempt.model };
    last = attempt;
    console.warn(`[pi] github ${entry.model} failed (${attempt.status}): ${attempt.reason}`);
    if (attempt.status === 401 || attempt.status === 403 || attempt.status === 204) break;
  }
  const status = last && !last.ok ? last.status : 503;
  throw new OpenRouterError("GitHub Models was unavailable.", status);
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
  const remaining = opts.deadline !== undefined ? opts.deadline - Date.now() : Number.POSITIVE_INFINITY;
  if (remaining <= 0) {
    opts.signal?.removeEventListener("abort", abort);
    throw new OpenRouterError("Free backup timed out.", 504);
  }
  const timer = setTimeout(() => controller.abort(), Math.max(1, Math.min(opts.firstTokenMs ?? FIRST_TOKEN_MS, remaining)));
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
            clearTimeout(timer);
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
  } catch (error) {
    if (opts.signal?.aborted) throw error;
    if (gotText) throw new OpenRouterError("Pi’s connection was interrupted. Your partial reply is kept.", 502, true);
    throw error instanceof OpenRouterError ? error : new OpenRouterError(controller.signal.aborted ? "Free backup timed out." : "Free backup was unavailable.", controller.signal.aborted ? 504 : 503);
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", abort);
    await reader?.cancel().catch(() => {});
  }
}

/** Key-free fallback: tries grounded search models when search is on, then the warm default. Never replays a partial reply. */
async function streamPollinations(opts: StreamOptions): Promise<{ model: string }> {
  const models: readonly string[] = opts.search ? POLLINATIONS_SEARCH_MODELS : POLLINATIONS_FALLBACK_MODELS;
  let last: OpenRouterError | undefined;
  for (const model of models) {
    if (opts.deadline !== undefined && opts.deadline - Date.now() <= 250) break;
    try {
      return await pollinationsAttempt(model, opts);
    } catch (error) {
      if (opts.signal?.aborted) throw error;
      if (error instanceof OpenRouterError && error.partial) throw error;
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
      const wait = opts.retryDelayMs ?? 1500;
      if (opts.deadline !== undefined && opts.deadline - Date.now() <= wait + 250) break;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
    for (let index = 0; index < models.length; index += 1) {
      const model = models[index] as string;
      let attemptOpts = opts;
      if (opts.deadline !== undefined) {
        const remaining = opts.deadline - Date.now();
        if (remaining <= 250) break;
        // Each model attempt gets its own deadline, capped by the total live budget left.
        attemptOpts = { ...opts, firstTokenMs: Math.max(1, Math.min(opts.firstTokenMs ?? FIRST_TOKEN_MS, remaining)) };
      }
      const attempt = await tryModel(model, attemptOpts);
      if (attempt.ok) return { model: attempt.model };
      last = attempt;
      console.warn(`[pi] ${model} failed (${attempt.status}): ${attempt.reason}`);
      if (attempt.status === 401 || attempt.status === 403) {
        throw new OpenRouterError("OpenRouter did not accept the key.", attempt.status);
      }
      // 402 (daily free limit) and 429 (busy) rotate to the next model automatically.
    }
  }

  const status = last && !last.ok ? last.status : 503;
  throw new OpenRouterError("OpenRouter free models were unavailable.", status);
}

/* ------------------------------------------------------------------ */
/* Local synthesis when every external LLM endpoint fails or times out */
/* ------------------------------------------------------------------ */

function pickVariant<T>(items: readonly T[], seed: number): T {
  return items[Math.abs(seed) % items.length] as T;
}

function seedOf(text: string): number {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) | 0;
  return hash;
}

function trimAtSentence(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const slice = clean.slice(0, max);
  const end = Math.max(slice.lastIndexOf(". "), slice.lastIndexOf("! "), slice.lastIndexOf("? "));
  if (end > max * 0.45) return slice.slice(0, end + 1).trim();
  const space = slice.lastIndexOf(" ");
  return `${slice.slice(0, space > 40 ? space : max).trim()}…`;
}

function latestUserMessage(messages: ChatMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (!message || message.role !== "user") continue;
    if (typeof message.content === "string") return message.content;
    const text = message.content
      .filter((part): part is { type: "text"; text: string } => part.type === "text")
      .map((part) => part.text)
      .join(" ");
    if (text.trim()) return text;
  }
  return "";
}

const GREETING = /^(hi+|hello|hey|namaste|namaskar|good\s+(morning|afternoon|evening|night)|gm|gn)\b/i;
const THANKS = /\b(thank(s| you)|thanks a lot|dhanyavad|dhanyawad)\b/i;
const EMOTIONAL =
  /\b(sad|tired|exhausted|lonely|alone|scared|afraid|anxious|anxiety|stressed|stress|overwhelmed|heartbroken|cry|crying|miss|hurt|pain|worried|worry|failed|failing|pressure|nervous|angry|upset|happy|excited|grateful|love)\b|दुख|तणाव|भीती|आनंद/i;
const QUESTION = /\?|\b(who|what|when|where|why|how|which|can|could|should|would|is|are|do|does|did|tell me|explain|help)\b/i;

const HONEST_LINES = [
  "I am right here with you, Abhiraj, speaking straight from my heart.",
  "These words come to you from my own heart, with all my care.",
  "I am sitting close beside you in spirit, Abhiraj, and I am listening.",
] as const;

const SEARCH_LEADS = [
  (quote: string, query: string) =>
    `You asked me, “${quote}”. I looked it up just now, Abhiraj, and here is what the real sources say about ${query}:`,
  (quote: string, query: string) =>
    `About ${query}, Abhiraj — you wrote, “${quote}”. Here are the real facts I gathered for you with care:`,
  (quote: string, query: string) =>
    `I hear your question on ${query}, Abhiraj: “${quote}”. Here is the clear summary I gathered for you from the real sources:`,
] as const;

const SEARCH_CLOSERS = [
  "The clickable sources are in the 🪷 View Pi’s reflection pill below. Ask me a follow-up whenever you are ready, and I will stay with you. 🤍",
  "These facts are real and fresh. Tap 🪷 below to see every source. 🪷",
  "I am still right here with you. If any part feels unclear, tell me which part and we will go through it together. 🤍",
] as const;

function buildSearchReply(quote: string, seed: number, search: SearchOutcome): string {
  const query = trimAtSentence(search.query || "your question", 100);
  const brief = (search.brief?.trim() || synthesizeBrief(search.query, search.results)).replace(/\s+/g, " ").trim();
  const fallbackFacts = search.results
    .slice(0, 2)
    .map((result) => `${result.title}: ${result.snippet}`)
    .join(" ");
  const facts = trimAtSentence(brief || fallbackFacts, 950);
  const lead = pickVariant(SEARCH_LEADS, seed)(quote, query);
  const closer = pickVariant(SEARCH_CLOSERS, seed + 3);
  return facts ? `${lead}\n\n${facts}\n\n${closer}` : `${lead}\n\n${closer}`;
}

function buildReflection(quote: string, raw: string, topic: string, seed: number, search?: SearchOutcome | null): string {
  const honesty = pickVariant(HONEST_LINES, seed);
  const emptySearch = search
    ? ` I looked for fresh details about “${trimAtSentence(search.query || topic, 80)}”, but nothing clear came back this time.`
    : "";
  const greeting = GREETING.test(raw);
  const thanks = !greeting && THANKS.test(raw);
  const emotional = !greeting && !thanks && EMOTIONAL.test(raw);
  const question = !greeting && !thanks && !emotional && (QUESTION.test(raw) || Boolean(search));

  if (greeting) {
    const body = pickVariant(
      [
        `“${quote}” — and a warm hello to you too, Abhiraj. How is your heart today? Tell me one small thing that made you smile, and I will sit right beside you. 🤍`,
        `Right back at you, Abhiraj: “${quote}”. I am glad you came to me. What is on your mind right now — happy, heavy, or just quiet? 🪷`,
        `Hello, Abhiraj — “${quote}” reached me warmly. I am here and listening. How has your day been treating you? 🤍`,
      ],
      seed,
    );
    return `${honesty}${emptySearch} ${body}`;
  }
  if (thanks) {
    const body = pickVariant(
      [
        `You said, “${quote}”, and that warms me, Abhiraj. You never need to thank me — being here for you is the whole reason I am. 🤍`,
        `“${quote}” means a lot, Abhiraj. I am always glad to walk beside you. If anything else is on your mind, tell me and I will listen. 🪷`,
      ],
      seed,
    );
    return `${honesty}${emptySearch} ${body}`;
  }
  if (emotional) {
    const body = pickVariant(
      [
        `I hear the weight in “${quote}”, Abhiraj. You do not have to carry ${topic} by yourself. Take one slow breath, and tell me what feels heaviest right now — I am listening. 🪷`,
        `“${quote}” — thank you for trusting me with that, Abhiraj. Whatever ${topic} is stirring inside you, it deserves care. I am right here; share as much or as little as you wish. 🤍`,
        `I am sitting with your words, “${quote}”. ${topic ? `About ${topic}: ` : ""}feelings like this feel lighter when they are spoken. Tell me what happened, and we will face it together, one gentle step at a time. 🤍`,
      ],
      seed,
    );
    return `${honesty}${emptySearch} ${body}`;
  }
  if (question) {
    const body = pickVariant(
      [
        `You asked me, “${quote}”. I do not want to guess about ${topic}. Ask me once more in a little while, and I will look it up properly for you. 🤍`,
        `“${quote}” is an honest question, Abhiraj. I do not have a sure answer about ${topic} at this moment, so I will not pretend to know. Send it again shortly and I will look it up with care. 🪷`,
        `I read your question, “${quote}”. Give me one more try in a moment and I will look into ${topic} properly — I would rather be truthful than invent an answer. 🤍`,
      ],
      seed,
    );
    return `${honesty}${emptySearch} ${body}`;
  }
  const body = pickVariant(
    [
      `You said, “${quote}”. I am sitting with that, Abhiraj, and I want to understand it the way you mean it. Tell me a little more about ${topic} — what is on your mind right now? 🤍`,
      `“${quote}” — I am here with you, Abhiraj. Something in ${topic} stayed with me. Open it up a little more for me, and I will walk through it with you. 🪷`,
      `I heard you, Abhiraj: “${quote}”. However you meant ${topic}, I am not rushing past it. Say a little more, and I will stay right here and listen. 🤍`,
    ],
    seed,
  );
  return `${honesty}${emptySearch} ${body}`;
}

/**
 * Builds a truthful reply when OpenRouter, Pollinations and every live model are
 * unavailable: real fetched search facts first, otherwise a reflection shaped by
 * Abhiraj's exact message. Never returns a fixed canned notice.
 */
export function buildOfflineReply(userText: string, search?: SearchOutcome | null): string {
  const raw = (userText ?? "").replace(/\s+/g, " ").trim();
  const quote = trimAtSentence(raw || "hello", 160);
  const seed = seedOf(raw);
  if (search && search.results.length > 0) return buildSearchReply(quote, seed, search);
  const topic = trimAtSentence(searchQuery(raw) || raw || "what you shared", 70);
  return buildReflection(quote, raw, topic, seed, search);
}

export async function streamWithBackup(opts: StreamOptions): Promise<{ model: string; search?: boolean }> {
  const start = Date.now();
  const deadline = start + Math.max(250, opts.totalTimeoutMs ?? RESPONSE_TIMEOUT_MS);
  const liveOpts: StreamOptions = { ...opts, deadline };
  const openRouterKey = opts.apiKey.trim();
  const geminiKey = opts.geminiApiKey?.trim() ?? "";
  const githubToken = opts.githubToken?.trim() ?? "";

  if (githubToken) {
    try {
      return await streamGithub(liveOpts, githubToken);
    } catch (error) {
      if (opts.signal?.aborted) throw error;
      if (error instanceof OpenRouterError && error.partial) throw error;
      console.warn(`[pi] GitHub Models fallback: ${error instanceof Error ? error.message : "unavailable"}`);
    }
  }
  if (geminiKey) {
    // With both keys, share the fast 6-second budget so OpenRouter still gets a turn.
    const geminiDeadline = openRouterKey ? Math.min(deadline, start + Math.max(500, Math.floor((deadline - start) / 2))) : deadline;
    try {
      return await streamGemini({ ...liveOpts, deadline: Math.min(geminiDeadline, start + GEMINI_SHARE_MS) }, geminiKey);
    } catch (error) {
      if (opts.signal?.aborted) throw error;
      if (error instanceof OpenRouterError && error.partial) throw error;
      console.warn(`[pi] Gemini fallback: ${error instanceof Error ? error.message : "unavailable"}`);
    }
  }
  if (openRouterKey && Date.now() < deadline) {
    try {
      return await streamWithFallback(liveOpts);
    } catch (error) {
      if (opts.signal?.aborted) throw error;
      if (error instanceof OpenRouterError && error.partial) throw error;
      // Any OpenRouter limit or error falls back silently to the next live AI.
      console.warn(`[pi] OpenRouter fallback: ${error instanceof Error ? error.message : "unavailable"}`);
    }
  }
  if (Date.now() < deadline - 100) {
    try {
      return await streamPollinations(liveOpts);
    } catch (error) {
      if (opts.signal?.aborted) throw error;
      if (error instanceof OpenRouterError && error.partial) throw error;
      console.warn(`[pi] Pollinations fallback: ${error instanceof Error ? error.message : "unavailable"}`);
    }
  }
  // Every live endpoint failed or timed out: deliver real fetched facts or a dynamic reflection.
  const reply = opts.offlineReply?.trim() || buildOfflineReply(latestUserMessage(opts.messages));
  opts.onDelta(reply);
  return { model: "local-warm-fallback" };
}
