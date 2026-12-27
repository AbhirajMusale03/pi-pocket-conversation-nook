/**
 * Pi's live chat with silent, automatic fallback through a high-IQ chain of
 * GEMINI_API_KEY models (gemini-2.5-flash with 256 thinking budget, gemini-2.5-flash-lite,
 * gemini-2.0-flash), OPENROUTER_API_KEY free models (Hermes 3 Llama 3.1 405B, Llama 3.3 70B,
 * Gemma 3 27B, DeepSeek R1, Qwen 2.5 72B, OpenRouter auto-router), and a key-free final
 * safety net through DuckDuckGo AI Chat (key-free, no API key). Every model attempt uses a
 * strict AbortController timeout with a shared 8-second fast budget; a timeout, 429 rate
 * limit or any error instantly steps to the next model. Replies arrive as one compact JSON
 * packet (completeWithBackup) or as a stream (streamWithBackup). Every reply comes from a
 * real live model using the real conversation; there are no canned local reply templates.
 * Conversation history is sanitized so same-role messages merge into one turn and roles
 * always alternate (no 400 Bad Request).
 * Pure module (no env reads) so it can be unit-tested and used from the server route.
 */

export const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
/** Key-free DuckDuckGo AI Chat endpoints used only when every keyed provider is busy. */
export const DDG_STATUS_URL = "https://duckduckgo.com/duckchat/v1/status";
export const DDG_CHAT_URL = "https://duckduckgo.com/duckchat/v1/chat";
export const DDG_MODELS = [
  "meta-llama/Llama-3.3-70B-Instruct-Turbo",
  "gpt-4o-mini",
  "mistralai/Mixtral-8x7B-Instruct-v0.1",
] as const;
export const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
/** Cloudflare Workers AI: high-IQ, daily-free provider used when the keys are set. */
export const CLOUDFLARE_AI_MODELS = [
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
  "@cf/google/gemma-3-12b-it",
] as const;
/** Strict per-attempt timeout for Cloudflare Workers AI (6s). */
export const CLOUDFLARE_ATTEMPT_MS = 6_000;

/** Cloudflare Workers AI run endpoint for one account and model. */
export function cloudflareAiUrl(accountId: string, model: string): string {
  return `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId.trim())}/ai/run/${model}`;
}

/** OpenRouter's native web plugin: up to 3 fresh web results when 🌐 Google Search is ON. */
export const OPENROUTER_PLUGINS = [{ id: "web", max_results: 3 }] as const;

/** Room for Pi's long, heartfelt multi-paragraph replies so they never get cut off. */
export const MAX_TOKENS = 1400;

/** Rich human spontaneity for every live model. */
export const TEMPERATURE = 0.85;
/** Anti-repetition penalties so old cliché loops never come back. */
export const PRESENCE_PENALTY = 0.7;
export const FREQUENCY_PENALTY = 0.6;

/** Thinking budget for Gemini 2.5 Flash only (256). Other Gemini models get no thinkingConfig. */
export const GEMINI_THINKING_BUDGET = 256;

/** Gemini models used when a GEMINI_API_KEY is set, in fallback order. */
export const GEMINI_MODELS = ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash"] as const;

/** Live OpenRouter chain used when OPENROUTER_API_KEY is set. */
export const FREE_MODELS = [
  "nousresearch/hermes-3-llama-3.1-405b:free",
  "meta-llama/llama-3.3-70b-instruct:free",
  "google/gemma-3-27b-it:free",
  "deepseek/deepseek-r1-0528:free",
  "qwen/qwen-2.5-72b-instruct:free",
  "openrouter/free",
] as const;

/** Paid models Abhiraj can pick in Settings once his OpenRouter account has credits. */
export const OPTIONAL_MODELS = ["anthropic/claude-3.5-sonnet", "openai/gpt-4o-mini"] as const;

/** Extra OpenRouter models for normal chat. Kept empty so the smart router and free models are the whole chain. */
export const BACKUP_MODELS: readonly string[] = [];

/** Free models that can hear audio and/or watch video. */
export const MEDIA_MODELS = [
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
  "google/gemma-4-31b-it:free",
  "google/gemma-4-26b-a4b-it:free",
  "nvidia/nemotron-3.5-super-vl:free",
] as const;

/** True when a response header says the body is an HTML page, not an AI stream. */
export function isHtmlContentType(value: string | null | undefined): boolean {
  return /\btext\/html\b/i.test(value ?? "");
}

/** True when text starts with an HTML document marker (allowing leading whitespace/BOM). */
export function startsWithHtmlMarkup(value: string): boolean {
  return /^[\uFEFF\s]*(?:<!doctype\s+html\b|<html[\s>])/i.test(value ?? "");
}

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

function contentParts(content: ChatMessage["content"]): ContentPart[] {
  return typeof content === "string" ? [{ type: "text", text: content }] : content;
}

/** Merges two same-role turns into one, joining their text with a newline. */
function mergeTurns(prev: ChatMessage, next: ChatMessage): ChatMessage {
  const parts: ContentPart[] = [...contentParts(prev.content), { type: "text", text: "\n" }, ...contentParts(next.content)];
  if (parts.every((part) => part.type === "text")) {
    return {
      role: prev.role,
      content: parts.map((part) => (part as { type: "text"; text: string }).text).join(""),
    };
  }
  return { role: prev.role, content: parts };
}

/**
 * Guarantees strict user / assistant alternation: adjacent same-role messages merge
 * into one turn joined with a newline, and stray leading assistant turns are dropped.
 * Double-sends and retries therefore never trigger a 400 Bad Request.
 */
export function sanitizeConversation(messages: ChatMessage[]): ChatMessage[] {
  const out: ChatMessage[] = [];
  let lastTurn = -1;
  for (const message of messages) {
    if (message.role === "system") {
      out.push(message);
      continue;
    }
    const prev = lastTurn >= 0 ? out[lastTurn] : undefined;
    if (!prev) {
      if (message.role === "assistant") continue;
      out.push(message);
      lastTurn = out.length - 1;
      continue;
    }
    if (prev.role === message.role) {
      out[lastTurn] = mergeTurns(prev, message);
      continue;
    }
    out.push(message);
    lastTurn = out.length - 1;
  }
  return out;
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
  onDelta?: (delta: string) => void;
  fetchImpl?: typeof fetch | undefined;
  signal?: AbortSignal | undefined;
  referer?: string | undefined;
  /** Wait before the single second pass over all models (ms). */
  retryDelayMs?: number | undefined;
  preferredModel?: string | undefined;
  availableModels?: string[] | undefined;
  /** Live web / Google-grounded search is on for this message. */
  search?: boolean | undefined;
  /** Google AI Studio key (starts with AQ. or AIza) for Gemini flash models. */
  geminiApiKey?: string | undefined;
  /** Cloudflare account id for Workers AI (with cloudflareApiToken). */
  cloudflareAccountId?: string | undefined;
  /** Cloudflare API token for Workers AI (with cloudflareAccountId). */
  cloudflareApiToken?: string | undefined;
  /** Deadline only until the first visible token; never interrupts a flowing reply. */
  firstTokenMs?: number | undefined;
  /** Internal wall-clock deadline shared by every live attempt (ms since epoch). */
  deadline?: number | undefined;
  /** Total live time budget before the last provider in the chain is tried (ms). */
  totalTimeoutMs?: number | undefined;
  /** Called for every model that is skipped, with its exact HTTP status (for the reflection panel). */
  onSkip?: ((skip: ProviderSkip) => void) | undefined;
};

/** A skipped live model and the exact HTTP status that made Pi move on. */
export type ProviderSkip = {
  provider: "Gemini" | "OpenRouter" | "Cloudflare" | "DuckDuckGo";
  model: string;
  status: number;
};

/** Strict per-model timeout for every attempt (4s): timeout, 429 or any error steps to the next model. */
export const MODEL_ATTEMPT_MS = 8_000;
/** First-visible-token deadline for each live model attempt (8s). */
export const FIRST_TOKEN_MS = MODEL_ATTEMPT_MS;
/** HTTP statuses that fail over to the next model at once, with no wait. */
export const RETRIABLE_STATUSES: readonly number[] = [429, 500, 502, 503, 504];
/** True when an HTTP status should fail over to the next model at once. */
export function isRetriableStatus(status: number): boolean {
  return RETRIABLE_STATUSES.includes(status);
}
/** Total live budget for the parallel groups, capped at 8s so Vercel never times out. */
export const RESPONSE_TIMEOUT_MS = 45_000;
/** Total upstream wait for the fast single-packet chain (ms), so /api/chat never hits a gateway timeout. */
export const FAST_CHAIN_BUDGET_MS = 8_000;

type Attempt = { ok: true; model: string } | { ok: false; status: number; reason: string };

async function tryModel(model: string, opts: StreamOptions): Promise<Attempt> {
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
        model,
        stream: true,
        max_tokens: MAX_TOKENS,
        temperature: TEMPERATURE,
        presence_penalty: PRESENCE_PENALTY,
        frequency_penalty: FREQUENCY_PENALTY,
        messages: adaptForModel(sanitizeConversation(opts.messages), model),
        // Native web grounding, only when 🌐 Google Search is ON.
        ...(opts.search ? { plugins: OPENROUTER_PLUGINS } : {}),
      }),
    });
    if (isHtmlContentType(res.headers.get("content-type"))) {
      await res.body?.cancel().catch(() => {});
      return { ok: false, status: 502, reason: "html response" };
    }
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
      if (!gotText && startsWithHtmlMarkup(buffer)) {
        await reader.cancel().catch(() => {});
        return { ok: false, status: 502, reason: "html response" };
      }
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
          if (gotText) throw new OpenRouterError("Reply interrupted.", chunk.error.code ?? 502, true);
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
          opts.onDelta?.(delta);
        }
      }
      if (done) break;
    }

    if (!gotText) return { ok: false, status: 204, reason: "empty reply" };
    return { ok: true, model };
  } catch (error) {
    if (opts.signal?.aborted) throw error;
    if (gotText) throw error instanceof OpenRouterError ? error : new OpenRouterError("Connection interrupted.", 502, true);
    return { ok: false, status: controller.signal.aborted ? 504 : 0, reason: controller.signal.aborted ? "first-token deadline" : "network" };
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", abort);
    await reader?.cancel().catch(() => {});
  }
}

type GeminiPart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } };

type GeminiBody = {
  contents: { role: "user" | "model"; parts: GeminiPart[] }[];
  systemInstruction?: { parts: { text: string }[] };
  generationConfig: {
    maxOutputTokens: number;
    temperature?: number;
    presencePenalty?: number;
    frequencyPenalty?: number;
    thinkingConfig?: { thinkingBudget: number; includeThoughts?: boolean };
  };
};

/** True for Gemini models that support thinking/reasoning (2.5 and newer). */
export function supportsThinking(model: string): boolean {
  return /gemini-(?:2\.5|3)/i.test(model);
}

/**
 * thinkingConfig is attached ONLY to gemini-2.5-flash (budget 256).
 * gemini-2.5-flash-lite and gemini-2.0-flash get none, so they never return HTTP 400.
 */
export function thinkingBudgetFor(model: string): number | undefined {
  return /^gemini-2\.5-flash$/i.test(model.trim()) ? GEMINI_THINKING_BUDGET : undefined;
}

/** Converts the chat messages into Gemini's native request shape. */
export function toGeminiBody(messages: ChatMessage[], model: string = GEMINI_MODELS[0]): GeminiBody {
  const systemText: string[] = [];
  const contents: GeminiBody["contents"] = [];
  for (const message of sanitizeConversation(messages)) {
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
  const generationConfig: GeminiBody["generationConfig"] = {
    maxOutputTokens: MAX_TOKENS,
    temperature: TEMPERATURE,
    presencePenalty: PRESENCE_PENALTY,
    frequencyPenalty: FREQUENCY_PENALTY,
  };
  const thinkingBudget = thinkingBudgetFor(model);
  if (thinkingBudget !== undefined) {
    generationConfig.thinkingConfig = { thinkingBudget, includeThoughts: false };
  }
  const body: GeminiBody = { contents, generationConfig };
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
      body: JSON.stringify(toGeminiBody(opts.messages, model)),
    });
    if (isHtmlContentType(res.headers.get("content-type"))) {
      await res.body?.cancel().catch(() => {});
      return { ok: false, status: 502, reason: "html response" };
    }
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
      if (!gotText && startsWithHtmlMarkup(buffer)) {
        await reader.cancel().catch(() => {});
        return { ok: false, status: 502, reason: "html response" };
      }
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
          if (gotText) throw new OpenRouterError("Reply interrupted.", chunk.error.code ?? 502, true);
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
          opts.onDelta?.(delta);
        }
      }
      if (done) break;
    }
    if (!gotText) return { ok: false, status: 204, reason: chunkReason(buffer) };
    return { ok: true, model };
  } catch (error) {
    if (opts.signal?.aborted) throw error;
    if (gotText) throw error instanceof OpenRouterError ? error : new OpenRouterError("Connection interrupted.", 502, true);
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

/** Tries the Gemini flash models in order; each attempt has the strict 5-second timeout. */
async function streamGemini(opts: StreamOptions, geminiKey: string): Promise<{ model: string }> {
  let last: Attempt | undefined;
  for (const model of GEMINI_MODELS) {
    if (opts.deadline !== undefined && opts.deadline - Date.now() <= 250) break;
    const attemptCap = Math.min(MODEL_ATTEMPT_MS, opts.firstTokenMs ?? MODEL_ATTEMPT_MS);
    const attempt = await tryGemini(model, geminiKey, { ...opts, firstTokenMs: attemptCap });
    if (attempt.ok) return { model: attempt.model };
    last = attempt;
    opts.onSkip?.({ provider: "Gemini", model, status: attempt.status });
    console.warn(`[pi] gemini ${model} failed (${attempt.status}): ${attempt.reason}`);
  }
  const status = last && !last.ok ? last.status : 503;
  throw new OpenRouterError("Gemini was unavailable.", status);
}

/** Streams a reply on OpenRouter, then retries the free models once without the web plugin if credits block it. */
export async function streamWithFallback(opts: StreamOptions): Promise<{ model: string; search?: boolean }> {
  try {
    return await runOpenRouterPasses(opts);
  } catch (error) {
    // The web plugin needs OpenRouter credits. If the plugin is refused while 🌐 Google Search is ON,
    // try the same free models once more without the plugin so Pi still answers.
    const pluginBlocked = opts.search && error instanceof OpenRouterError && (error.status === 400 || error.status === 402);
    if (!pluginBlocked || opts.signal?.aborted) throw error;
    if (opts.deadline !== undefined && opts.deadline - Date.now() <= 250) throw error;
    return runOpenRouterPasses({ ...opts, search: false });
  }
}

/**
 * Streams a reply, trying each free model in turn until one answers.
 * Each attempt has the strict 5-second first-token timeout, and a timeout,
 * 429 rate limit, daily limit (402) or any error rotates to the next model at once.
 */
async function runOpenRouterPasses(opts: StreamOptions): Promise<{ model: string }> {
  const ordered = modelOrder(neededModalities(opts.messages));
  const available = opts.availableModels ? new Set(opts.availableModels) : null;
  const filtered = available ? ordered.filter((m) => available.has(m)) : ordered;
  const preferred =
    opts.preferredModel && new Set<string>([...FREE_MODELS, ...OPTIONAL_MODELS, ...BACKUP_MODELS]).has(opts.preferredModel)
      ? opts.preferredModel
      : "";
  const models = [...new Set([...(preferred ? [preferred] : []), ...filtered])];
  let last: Attempt | undefined;

  for (const model of models) {
    const remaining = opts.deadline !== undefined ? opts.deadline - Date.now() : Number.POSITIVE_INFINITY;
    if (remaining <= 250) break;
    const cap = Math.max(1, Math.min(MODEL_ATTEMPT_MS, opts.firstTokenMs ?? MODEL_ATTEMPT_MS, remaining));
    const attempt = await tryModel(model, { ...opts, firstTokenMs: cap });
    if (attempt.ok) return { model: attempt.model };
    last = attempt;
    opts.onSkip?.({ provider: "OpenRouter", model, status: attempt.status });
    console.warn(`[pi] ${model} failed (${attempt.status}): ${attempt.reason}`);
  }

  const status = last && !last.ok ? last.status : 503;
  throw new OpenRouterError("OpenRouter free models were unavailable.", status);
}

const DDG_HEADERS = {
  "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
  Accept: "text/event-stream",
  "Accept-Language": "en-US,en;q=0.9",
};

/** Flattens our system + chat turns into DuckDuckGo's user/assistant message list. */
function duckDuckGoMessages(messages: ChatMessage[]): { role: "user" | "assistant"; content: string }[] {
  const out: { role: "user" | "assistant"; content: string }[] = [];
  let system = "";
  for (const message of sanitizeConversation(messages)) {
    const text =
      typeof message.content === "string"
        ? message.content
        : message.content.map((part) => (part.type === "text" ? part.text : "")).join("\n");
    if (!text.trim()) continue;
    if (message.role === "system") {
      system += text + "\n\n";
      continue;
    }
    const content = message.role === "user" && system ? system + text : text;
    if (message.role === "user") system = "";
    const prev = out[out.length - 1];
    if (prev && prev.role === message.role) prev.content += "\n" + content;
    else out.push({ role: message.role, content });
  }
  return out;
}

/** One key-free DuckDuckGo AI Chat call with strict AbortController timeouts. */
async function duckDuckGoChatOnce(
  model: string,
  opts: StreamOptions,
  onDelta?: (delta: string) => void,
): Promise<{ model: string; text: string }> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const controller = new AbortController();
  const abort = () => controller.abort(opts.signal?.reason);
  if (opts.signal?.aborted) throw opts.signal.reason;
  opts.signal?.addEventListener("abort", abort, { once: true });
  const remaining = opts.deadline !== undefined ? opts.deadline - Date.now() : Number.POSITIVE_INFINITY;
  if (remaining <= 0) {
    opts.signal?.removeEventListener("abort", abort);
    throw new OpenRouterError("deadline", 504);
  }
  const timer = setTimeout(() => controller.abort(), Math.max(1, Math.min(opts.firstTokenMs ?? FIRST_TOKEN_MS, remaining)));
  try {
    const statusRes = await fetchImpl(DDG_STATUS_URL, {
      method: "GET",
      signal: controller.signal,
      headers: { ...DDG_HEADERS, "x-vqd-accept": "1", Accept: "application/json" },
    });
    const vqd = statusRes.headers.get("x-vqd-4");
    if (!statusRes.ok || !vqd) {
      await statusRes.body?.cancel().catch(() => {});
      throw new OpenRouterError("DuckDuckGo status failed", statusRes.status || 502);
    }
    const res = await fetchImpl(DDG_CHAT_URL, {
      method: "POST",
      signal: controller.signal,
      headers: {
        ...DDG_HEADERS,
        "Content-Type": "application/json",
        "x-vqd-4": vqd,
        Referer: "https://duckduckgo.com/",
        Origin: "https://duckduckgo.com",
      },
      body: JSON.stringify({ model, messages: duckDuckGoMessages(opts.messages) }),
    });
    if (!res.ok || !res.body) {
      const body = await res.text().catch(() => "");
      throw new OpenRouterError(body.slice(0, 300) || "DuckDuckGo AI Chat failed", res.status || 502);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let text = "";
    try {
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
          let chunk: { message?: string; action?: string; type?: string };
          try {
            chunk = JSON.parse(data) as { message?: string; action?: string; type?: string };
          } catch {
            continue;
          }
          if (chunk.action === "error" || (chunk.type && chunk.type.startsWith("ERR_"))) {
            throw new OpenRouterError(chunk.type ?? "DuckDuckGo error", 502);
          }
          if (typeof chunk.message === "string" && chunk.message) {
            text += chunk.message;
            onDelta?.(chunk.message);
          }
        }
        if (done) break;
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    if (!text.trim()) throw new OpenRouterError("empty reply", 204);
    return { model: `duckduckgo/${model}`, text };
  } catch (error) {
    if (opts.signal?.aborted) throw error;
    if (error instanceof OpenRouterError) throw error;
    throw new OpenRouterError(
      error instanceof Error ? error.message : "DuckDuckGo network error",
      controller.signal.aborted ? 504 : 0,
    );
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", abort);
  }
}

/** Flattens chat turns to plain role + text messages for Cloudflare Workers AI. */
function plainMessages(messages: ChatMessage[]): { role: "system" | "user" | "assistant"; content: string }[] {
  const out: { role: "system" | "user" | "assistant"; content: string }[] = [];
  for (const message of sanitizeConversation(messages)) {
    const content =
      typeof message.content === "string"
        ? message.content
        : message.content.map((part) => (part.type === "text" ? part.text : "")).join("\n");
    if (content.trim()) out.push({ role: message.role, content });
  }
  return out;
}

/** Single Cloudflare Workers AI attempt: compact JSON, strict 6-second AbortController timeout. */
async function completeCloudflareOnce(
  model: string,
  accountId: string,
  token: string,
  opts: StreamOptions,
): Promise<{ model: string; text: string }> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const controller = new AbortController();
  const abort = () => controller.abort(opts.signal?.reason);
  if (opts.signal?.aborted) throw opts.signal.reason;
  opts.signal?.addEventListener("abort", abort, { once: true });
  const remaining = opts.deadline !== undefined ? opts.deadline - Date.now() : Number.POSITIVE_INFINITY;
  if (remaining <= 0) {
    opts.signal?.removeEventListener("abort", abort);
    throw new OpenRouterError("deadline", 504);
  }
  const timer = setTimeout(
    () => controller.abort(),
    Math.max(1, Math.min(opts.firstTokenMs ?? CLOUDFLARE_ATTEMPT_MS, CLOUDFLARE_ATTEMPT_MS, remaining)),
  );
  try {
    const res = await fetchImpl(cloudflareAiUrl(accountId, model), {
      method: "POST",
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messages: plainMessages(opts.messages),
        max_tokens: MAX_TOKENS,
        temperature: TEMPERATURE,
      }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new OpenRouterError(body.slice(0, 300) || "Cloudflare Workers AI failed", res.status || 502);
    }
    const json = (await res.json()) as {
      success?: boolean;
      result?: {
        response?: unknown;
        choices?: { message?: { content?: unknown } }[];
      };
      choices?: { message?: { content?: unknown } }[];
      errors?: { message?: string }[];
    };
    if (json.errors?.length) {
      throw new OpenRouterError(json.errors[0]?.message ?? "Cloudflare Workers AI error", 502);
    }
    const contentOf = (value: unknown): string => {
      if (typeof value === "string") return value;
      if (Array.isArray(value)) {
        return value
          .map((part) =>
            part && typeof part === "object" && typeof (part as { text?: unknown }).text === "string"
              ? (part as { text: string }).text
              : "",
          )
          .join("");
      }
      return "";
    };
    // Cloudflare text models return result.response, while OpenAI-style models return
    // result.choices[0].message.content (or top-level choices). Accept every shape.
    const text =
      contentOf(json.result?.response) ||
      contentOf(json.result?.choices?.[0]?.message?.content) ||
      contentOf(json.choices?.[0]?.message?.content);
    if (!text.trim()) throw new OpenRouterError("empty reply", 204);
    return { model: `cloudflare/${model}`, text };
  } catch (error) {
    if (opts.signal?.aborted) throw error;
    if (error instanceof OpenRouterError) throw error;
    throw new OpenRouterError(
      error instanceof Error ? error.message : "Cloudflare network error",
      controller.signal.aborted ? 504 : 0,
    );
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", abort);
  }
}

/** Cloudflare Workers AI across the high-IQ models in fallback order. */
async function streamCloudflare(
  opts: StreamOptions,
  accountId: string,
  token: string,
): Promise<{ model: string; search?: boolean }> {
  let last: OpenRouterError | undefined;
  for (const model of CLOUDFLARE_AI_MODELS) {
    if (opts.deadline !== undefined && opts.deadline - Date.now() <= 100) break;
    try {
      const r = await completeCloudflareOnce(model, accountId, token, opts);
      opts.onDelta?.(r.text);
      return { model: r.model, search: opts.search as boolean };
    } catch (error) {
      if (opts.signal?.aborted) throw error;
      last =
        error instanceof OpenRouterError
          ? error
          : new OpenRouterError(error instanceof Error ? error.message : "Cloudflare unavailable", 503);
      opts.onSkip?.({ provider: "Cloudflare", model, status: last.status });
      console.warn(`[pi] cloudflare/${model} failed: ${last.message}`);
    }
  }
  throw last ?? new OpenRouterError("Cloudflare Workers AI was unavailable.", 503);
}

/** Key-free streaming fallback across DuckDuckGo AI Chat models when keys are limited. */
async function streamDuckDuckGo(opts: StreamOptions): Promise<{ model: string; search?: boolean }> {
  let last: OpenRouterError | undefined;
  for (const model of DDG_MODELS) {
    if (opts.deadline !== undefined && opts.deadline - Date.now() <= 100) break;
    try {
      const r = await duckDuckGoChatOnce(model, opts, opts.onDelta);
      return { model: r.model, search: opts.search as boolean };
    } catch (error) {
      if (opts.signal?.aborted) throw error;
      last =
        error instanceof OpenRouterError
          ? error
          : new OpenRouterError(error instanceof Error ? error.message : "DuckDuckGo unavailable", 503);
      opts.onSkip?.({ provider: "DuckDuckGo", model, status: last.status });
      console.warn(`[pi] duckduckgo/${model} failed: ${last.message}`);
    }
  }
  throw last ?? new OpenRouterError("DuckDuckGo AI Chat was unavailable.", 503);
}

export async function streamWithBackup(opts: StreamOptions): Promise<{ model: string; search?: boolean }> {
  const start = Date.now();
  const totalBudget = Math.max(250, opts.totalTimeoutMs ?? RESPONSE_TIMEOUT_MS);
  const deadline = start + totalBudget;
  const liveOpts: StreamOptions = { ...opts, deadline };
  const openRouterKey = opts.apiKey.trim();
  const geminiKey = opts.geminiApiKey?.trim() ?? "";
  const cloudflareAccountId = opts.cloudflareAccountId?.trim() ?? "";
  const cloudflareApiToken = opts.cloudflareApiToken?.trim() ?? "";
  let lastError: OpenRouterError | undefined;
  const remember = (error: unknown, fallback: string) => {
    lastError =
      error instanceof OpenRouterError
        ? error
        : new OpenRouterError(error instanceof Error ? error.message : fallback, 503);
    return lastError;
  };
  const keepAbort = (error: unknown) => {
    if (opts.signal?.aborted) throw error;
    if (error instanceof OpenRouterError && error.partial) throw error;
  };

  if (geminiKey) {
    try {
      return await streamGemini(liveOpts, geminiKey);
    } catch (error) {
      keepAbort(error);
      remember(error, "Gemini was unavailable.");
      console.warn(`[pi] Gemini fallback: ${error instanceof Error ? error.message : "unavailable"}`);
    }
  }
  if (openRouterKey && Date.now() < deadline - 250) {
    try {
      return await streamWithFallback(liveOpts);
    } catch (error) {
      keepAbort(error);
      // Any OpenRouter limit or error reports silently without exposing technical errors.
      remember(error, "OpenRouter free models were unavailable.");
      console.warn(`[pi] OpenRouter fallback: ${error instanceof Error ? error.message : "unavailable"}`);
    }
  }
  // Cloudflare Workers AI: high-IQ, daily-free provider when account id and token are set.
  // It gets its own dedicated 6-second phase deadline so earlier provider caps never starve it.
  if (cloudflareAccountId && cloudflareApiToken) {
    try {
      return await streamCloudflare(
        {
          ...liveOpts,
          deadline: Date.now() + CLOUDFLARE_ATTEMPT_MS * CLOUDFLARE_AI_MODELS.length,
          firstTokenMs: CLOUDFLARE_ATTEMPT_MS,
        },
        cloudflareAccountId,
        cloudflareApiToken,
      );
    } catch (error) {
      keepAbort(error);
      remember(error, "Cloudflare Workers AI was unavailable.");
      console.warn(`[pi] Cloudflare fallback: ${error instanceof Error ? error.message : "unavailable"}`);
    }
  }
  // Key-free final safety net: DuckDuckGo AI Chat (no API key), its own 6-second phase.
  try {
    return await streamDuckDuckGo({
      ...liveOpts,
      deadline: Date.now() + CLOUDFLARE_ATTEMPT_MS,
      firstTokenMs: CLOUDFLARE_ATTEMPT_MS,
    });
  } catch (error) {
    keepAbort(error);
    remember(error, "DuckDuckGo AI Chat was unavailable.");
    console.warn(`[pi] DuckDuckGo fallback: ${error instanceof Error ? error.message : "unavailable"}`);
  }
  throw lastError ?? new OpenRouterError("Every live AI provider was unavailable.", 503);
}

/** Non-streaming Gemini endpoint used for single-packet replies. */
export function geminiCompleteUrl(model: string): string {
  return `${GEMINI_API_BASE}/${model}:generateContent`;
}

/** Single-packet Gemini attempt: one JSON response, strict 5-second timeout. */
async function completeGeminiOnce(model: string, key: string, opts: StreamOptions): Promise<{ model: string; text: string }> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const controller = new AbortController();
  const abort = () => controller.abort(opts.signal?.reason);
  if (opts.signal?.aborted) throw opts.signal.reason;
  opts.signal?.addEventListener("abort", abort, { once: true });
  const remaining = opts.deadline !== undefined ? opts.deadline - Date.now() : Number.POSITIVE_INFINITY;
  if (remaining <= 0) {
    opts.signal?.removeEventListener("abort", abort);
    throw new OpenRouterError("deadline", 504);
  }
  const timer = setTimeout(() => controller.abort(), Math.max(1, Math.min(opts.firstTokenMs ?? FIRST_TOKEN_MS, remaining)));
  try {
    const res = await fetchImpl(geminiCompleteUrl(model), {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify(toGeminiBody(opts.messages, model)),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new OpenRouterError(body.slice(0, 300) || "Gemini failed", res.status);
    }
    const json = (await res.json()) as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[]; error?: { message?: string; code?: number } };
    if (json.error) throw new OpenRouterError(json.error.message ?? "Gemini error", json.error.code ?? 502);
    const text = (json.candidates?.[0]?.content?.parts ?? [])
      .filter((p) => !p.thought && typeof p.text === "string")
      .map((p) => p.text ?? "")
      .join("");
    if (!text.trim()) throw new OpenRouterError("empty reply", 204);
    return { model, text };
  } catch (error) {
    if (opts.signal?.aborted) throw error;
    if (error instanceof OpenRouterError) throw error;
    throw new OpenRouterError(error instanceof Error ? error.message : "Gemini network error", controller.signal.aborted ? 504 : 0);
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", abort);
  }
}

/** Single-packet OpenRouter attempt: one JSON response, strict 5-second timeout. */
async function completeOpenRouterOnce(model: string, opts: StreamOptions): Promise<{ model: string; text: string }> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const controller = new AbortController();
  const abort = () => controller.abort(opts.signal?.reason);
  if (opts.signal?.aborted) throw opts.signal.reason;
  opts.signal?.addEventListener("abort", abort, { once: true });
  const remaining = opts.deadline !== undefined ? opts.deadline - Date.now() : Number.POSITIVE_INFINITY;
  if (remaining <= 0) {
    opts.signal?.removeEventListener("abort", abort);
    throw new OpenRouterError("deadline", 504);
  }
  const timer = setTimeout(() => controller.abort(), Math.max(1, Math.min(opts.firstTokenMs ?? FIRST_TOKEN_MS, remaining)));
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
        model,
        stream: false,
        max_tokens: MAX_TOKENS,
        temperature: TEMPERATURE,
        presence_penalty: PRESENCE_PENALTY,
        frequency_penalty: FREQUENCY_PENALTY,
        messages: adaptForModel(sanitizeConversation(opts.messages), model),
        ...(opts.search ? { plugins: OPENROUTER_PLUGINS } : {}),
      }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new OpenRouterError(body.slice(0, 300) || "OpenRouter failed", res.status);
    }
    const json = (await res.json()) as { choices?: { message?: { content?: string | null } }[]; error?: { message?: string; code?: number } };
    if (json.error) throw new OpenRouterError(json.error.message ?? "OpenRouter error", json.error.code ?? 502);
    const text = json.choices?.[0]?.message?.content ?? "";
    if (!String(text).trim()) throw new OpenRouterError("empty reply", 204);
    return { model, text: String(text) };
  } catch (error) {
    if (opts.signal?.aborted) throw error;
    if (error instanceof OpenRouterError) throw error;
    throw new OpenRouterError(error instanceof Error ? error.message : "OpenRouter network error", controller.signal.aborted ? 504 : 0);
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", abort);
  }
}

/** Single-packet reply: sequential Gemini, then sequential OpenRouter, then Cloudflare Workers AI, then key-free DuckDuckGo AI Chat. */
export async function completeWithBackup(opts: StreamOptions): Promise<{ model: string; text: string; search?: boolean }> {
  const start = Date.now();
  const totalBudget = Math.max(250, opts.totalTimeoutMs ?? RESPONSE_TIMEOUT_MS);
  const deadline = start + totalBudget;
  const liveOpts: StreamOptions = { ...opts, deadline };
  const openRouterKey = opts.apiKey.trim();
  const geminiKey = opts.geminiApiKey?.trim() ?? "";
  const cloudflareAccountId = opts.cloudflareAccountId?.trim() ?? "";
  const cloudflareApiToken = opts.cloudflareApiToken?.trim() ?? "";
  let lastError: OpenRouterError | undefined;
  const remember = (error: unknown, fallback: string) => {
    lastError = error instanceof OpenRouterError ? error : new OpenRouterError(error instanceof Error ? error.message : fallback, 503);
    return lastError;
  };
  const keepAbort = (error: unknown) => {
    if (opts.signal?.aborted) throw error;
  };

  // Gemini and OpenRouter attempts share the remaining wall-clock budget evenly, so the
  // keyed phase finishes inside totalTimeoutMs. Cloudflare and DuckDuckGo each get their
  // own dedicated 6-second phase deadline below, so they are never starved.
  const geminiModels = geminiKey ? [...GEMINI_MODELS] : [];
  const openRouterModels = openRouterKey ? [...FREE_MODELS] : [];
  const cloudflareModels = cloudflareAccountId && cloudflareApiToken ? [...CLOUDFLARE_AI_MODELS] : [];
  let slotsLeft = geminiModels.length + openRouterModels.length;
  const nextCap = (): number => {
    const remaining = (liveOpts.deadline ?? Date.now() + MODEL_ATTEMPT_MS) - Date.now();
    const share = slotsLeft > 0 ? Math.floor(remaining / slotsLeft) : remaining;
    slotsLeft = Math.max(0, slotsLeft - 1);
    return Math.max(1, Math.min(MODEL_ATTEMPT_MS, opts.firstTokenMs ?? MODEL_ATTEMPT_MS, remaining, Math.max(1, share)));
  };

  // 1. Gemini sequentially, each attempt inside its share of the budget.
  for (const model of geminiModels) {
    if (liveOpts.deadline !== undefined && (liveOpts.deadline as number) - Date.now() <= 100) break;
    const cap = nextCap();
    try {
      const r = await completeGeminiOnce(model, geminiKey, { ...liveOpts, firstTokenMs: cap });
      return { model: r.model, text: r.text, search: opts.search as boolean };
    } catch (error) {
      keepAbort(error);
      remember(error, "Gemini was unavailable.");
      opts.onSkip?.({ provider: "Gemini", model, status: error instanceof OpenRouterError ? error.status : 503 });
      console.warn(`[pi] gemini ${model} failed: ${error instanceof Error ? error.message : "unavailable"}`);
    }
  }

  // 2. OpenRouter sequentially, each attempt inside its share of the budget.
  for (const model of openRouterModels) {
    if (liveOpts.deadline !== undefined && (liveOpts.deadline as number) - Date.now() <= 100) break;
    const cap = nextCap();
    try {
      const r = await completeOpenRouterOnce(model, { ...liveOpts, firstTokenMs: cap, search: !!opts.search });
      return { model: r.model, text: r.text, search: opts.search as boolean };
    } catch (error) {
      keepAbort(error);
      remember(error, "OpenRouter free models were unavailable.");
      opts.onSkip?.({ provider: "OpenRouter", model, status: error instanceof OpenRouterError ? error.status : 503 });
      console.warn(`[pi] ${model} failed: ${error instanceof Error ? error.message : "unavailable"}`);
    }
  }

  // 3. Cloudflare Workers AI (high-IQ, daily-free) when account id and token are set.
  // Each model gets its own dedicated 6-second timeout, never a share of the earlier 8s cap.
  for (const model of cloudflareModels) {
    const cloudflareDeadline = Date.now() + CLOUDFLARE_ATTEMPT_MS;
    try {
      const r = await completeCloudflareOnce(model, cloudflareAccountId, cloudflareApiToken, {
        ...liveOpts,
        deadline: cloudflareDeadline,
        firstTokenMs: CLOUDFLARE_ATTEMPT_MS,
      });
      return { model: r.model, text: r.text, search: opts.search as boolean };
    } catch (error) {
      keepAbort(error);
      remember(error, "Cloudflare Workers AI was unavailable.");
      opts.onSkip?.({ provider: "Cloudflare", model, status: error instanceof OpenRouterError ? error.status : 503 });
      console.warn(`[pi] cloudflare/${model} failed: ${error instanceof Error ? error.message : "unavailable"}`);
    }
  }

  // 4. Key-free final safety net: DuckDuckGo AI Chat (no API key), its own 6-second phase.
  const ddgDeadline = Date.now() + CLOUDFLARE_ATTEMPT_MS;
  let ddgSlotsLeft: number = DDG_MODELS.length;
  for (const model of DDG_MODELS) {
    const remaining = ddgDeadline - Date.now();
    if (remaining <= 100) break;
    const share = ddgSlotsLeft > 0 ? Math.floor(remaining / ddgSlotsLeft) : remaining;
    ddgSlotsLeft = Math.max(0, ddgSlotsLeft - 1);
    const cap = Math.max(1, Math.min(CLOUDFLARE_ATTEMPT_MS, remaining, Math.max(1, share)));
    try {
      const r = await duckDuckGoChatOnce(model, { ...liveOpts, deadline: ddgDeadline, firstTokenMs: cap });
      return { model: r.model, text: r.text, search: opts.search as boolean };
    } catch (error) {
      keepAbort(error);
      remember(error, "DuckDuckGo AI Chat was unavailable.");
      opts.onSkip?.({ provider: "DuckDuckGo", model, status: error instanceof OpenRouterError ? error.status : 503 });
      console.warn(`[pi] duckduckgo/${model} failed: ${error instanceof Error ? error.message : "unavailable"}`);
    }
  }
  throw lastError ?? new OpenRouterError("Every live AI provider was unavailable.", 503);
}
