/**
 * Pi's live chat stream with silent, automatic fallback through real live models:
 * Gemini (gemini-2.5-flash with a fast 512 thinking budget, then gemini-2.5-flash-lite,
 * then gemini-2.0-flash via GEMINI_API_KEY), then OpenRouter free models
 * (openrouter/free and fast flagship free models, OPENROUTER_API_KEY), then the
 * key-free Pollinations text lane (no API key) as the final safety net.
 * A slow, rate-limited or failing model quickly falls through to the next one so simple
 * greetings never hit the Connection failed timeout. Every reply comes from a real live
 * model using the real conversation; there are no canned local reply templates.
 * Pure module (no env reads) so it can be unit-tested and used from the server route.
 */

export const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
export const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

/** OpenRouter's native web plugin: up to 3 fresh web results when 🌐 Google Search is ON. */
export const OPENROUTER_PLUGINS = [{ id: "web", max_results: 3 }] as const;

/** Room for Pi's long, heartfelt replies so they never get cut off. */
export const MAX_TOKENS = 3000;

/** Rich human spontaneity for every live model. */
export const TEMPERATURE = 0.85;
/** Anti-repetition penalties so old cliché loops never come back. */
export const PRESENCE_PENALTY = 0.7;
export const FREQUENCY_PENALTY = 0.6;

/** Fast, responsive thinking depth for Gemini 2.5 Flash (replies stay under ~3s). */
export const GEMINI_THINKING_BUDGET = 512;
/** Thinking is off for gemini-2.5-flash-lite so it answers almost instantly. */
export const GEMINI_LITE_THINKING_BUDGET = 0;

/** Live OpenRouter chain used when OPENROUTER_API_KEY is set, fast free models first. */
export const FREE_MODELS = [
  "openrouter/free",
  "google/gemma-3-27b-it:free",
  "meta-llama/llama-3.3-70b-instruct:free",
  "qwen/qwen-2.5-72b-instruct:free",
  "deepseek/deepseek-r1-0528:free",
] as const;

/** Gemini models used when a GEMINI_API_KEY is set, in fallback order. */
export const GEMINI_MODELS = ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash"] as const;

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
  /** Google AI Studio key (starts with AQ. or AIza) for Gemini flash models. */
  geminiApiKey?: string | undefined;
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
  provider: "Gemini" | "OpenRouter" | "Pollinations";
  model: string;
  status: number;
};

/** Generous first-visible-token deadline for each live model attempt (25s). */
export const FIRST_TOKEN_MS = 25_000;
/** Total live time budget before the last provider in the chain is tried (25s). */
export const RESPONSE_TIMEOUT_MS = 25_000;
/** Per-model first-token cap for Gemini so a slow model cannot use the whole budget (6s). */
export const GEMINI_ATTEMPT_MS = 6_000;
/** Longest time Gemini may use before OpenRouter must get its turn (12s). */
export const GEMINI_PHASE_MS = 12_000;
/** Time kept back for OpenRouter when Gemini is slow (10s). */
export const OPENROUTER_RESERVE_MS = 10_000;
/** Shortest first-token share each OpenRouter model gets when the budget is shared (3s). */
export const OPENROUTER_MIN_ATTEMPT_MS = 3_000;

/** Key-free Pollinations text lane (no API key needed), the final live safety net. */
export const KEYFREE_URL = "https://text.pollinations.ai/openai";
/** The one anonymous Pollinations text model (GPT-6 Luna, no reasoning). */
export const KEYFREE_MODEL = "openai-fast";
/** Shorter reply limit for the safety net so it returns fast. */
export const KEYFREE_MAX_TOKENS = 1200;
/** Longest the key-free safety net may take for a reply (9s). */
export const KEYFREE_TIMEOUT_MS = 9_000;
/** Time kept back from OpenRouter so the key-free safety net can still run (4.5s). */
export const KEYFREE_RESERVE_MS = 4_500;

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
        messages: adaptForModel(opts.messages, model),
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
          opts.onDelta(delta);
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

/** Thinking budget for a Gemini model: 512 for 2.5 Flash, 0 for Flash-Lite, none for 2.0. */
export function thinkingBudgetFor(model: string): number | undefined {
  if (!supportsThinking(model)) return undefined;
  if (/gemini-2\.5-flash-lite/i.test(model)) return GEMINI_LITE_THINKING_BUDGET;
  return GEMINI_THINKING_BUDGET;
}

/** Converts the chat messages into Gemini's native request shape. */
export function toGeminiBody(messages: ChatMessage[], model: string = GEMINI_MODELS[0]): GeminiBody {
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
          opts.onDelta(delta);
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

/** Reads the reply text from Pollinations' OpenAI-style JSON (or SSE) answer. */
function parseOpenAiText(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("data:")) {
    let text = "";
    for (const line of trimmed.split("\n")) {
      const stripped = line.trim();
      if (!stripped.startsWith("data:")) continue;
      const data = stripped.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      try {
        const chunk = JSON.parse(data) as {
          choices?: { delta?: { content?: string | null }; message?: { content?: string | null } }[];
        };
        text += chunk.choices?.[0]?.delta?.content ?? chunk.choices?.[0]?.message?.content ?? "";
      } catch {
        // Ignore keep-alive or partial lines.
      }
    }
    return text;
  }
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as { choices?: { message?: { content?: string | null } }[] };
      return parsed.choices?.[0]?.message?.content ?? "";
    } catch {
      return "";
    }
  }
  return trimmed;
}

/** Key-free Pollinations fallback: no API key, real live model, real conversation only. */
async function tryKeyFree(opts: StreamOptions): Promise<Attempt> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const controller = new AbortController();
  const abort = () => controller.abort(opts.signal?.reason);
  if (opts.signal?.aborted) throw opts.signal.reason;
  opts.signal?.addEventListener("abort", abort, { once: true });
  const remaining = opts.deadline !== undefined ? opts.deadline - Date.now() : KEYFREE_TIMEOUT_MS;
  if (remaining <= 100) {
    opts.signal?.removeEventListener("abort", abort);
    return { ok: false, status: 504, reason: "deadline" };
  }
  const timer = setTimeout(() => controller.abort(), Math.max(1, Math.min(KEYFREE_TIMEOUT_MS, remaining)));
  try {
    const res = await fetchImpl(KEYFREE_URL, {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: KEYFREE_MODEL,
        stream: false,
        max_tokens: KEYFREE_MAX_TOKENS,
        temperature: TEMPERATURE,
        presence_penalty: PRESENCE_PENALTY,
        frequency_penalty: FREQUENCY_PENALTY,
        // Only the real conversation: Pi never injects a scripted or hardcoded prompt here.
        messages: adaptForModel(opts.messages, KEYFREE_MODEL),
      }),
    });
    if (isHtmlContentType(res.headers.get("content-type"))) {
      await res.body?.cancel().catch(() => {});
      return { ok: false, status: 502, reason: "html response" };
    }
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      return { ok: false, status: res.status, reason: body.slice(0, 300) };
    }
    const raw = await res.text();
    if (startsWithHtmlMarkup(raw)) return { ok: false, status: 502, reason: "html response" };
    const text = parseOpenAiText(raw);
    if (!text.trim()) return { ok: false, status: 204, reason: "empty reply" };
    opts.onDelta(text);
    return { ok: true, model: KEYFREE_MODEL };
  } catch (error) {
    if (opts.signal?.aborted) throw error;
    return { ok: false, status: controller.signal.aborted ? 504 : 0, reason: controller.signal.aborted ? "timeout" : "network" };
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", abort);
  }
}

/** Tries the fast Gemini flash models in order, stopping early on a rejected key.
 *  Gemini gets only a bounded slice of the total budget, so a slow model quickly
 *  falls through to the next Gemini model and then to OpenRouter. */
async function streamGemini(opts: StreamOptions, geminiKey: string): Promise<{ model: string }> {
  const now = Date.now();
  const globalDeadline = opts.deadline ?? Number.POSITIVE_INFINITY;
  const totalBudget = Math.max(250, opts.totalTimeoutMs ?? RESPONSE_TIMEOUT_MS);
  const reserve = Math.min(OPENROUTER_RESERVE_MS, Math.floor(totalBudget * 0.4));
  const phaseDeadline = Math.min(globalDeadline, now + GEMINI_PHASE_MS, Math.max(now + 1, globalDeadline - reserve));
  let last: Attempt | undefined;
  for (const model of GEMINI_MODELS) {
    const phaseLeft = phaseDeadline - Date.now();
    if (phaseLeft <= 250) break;
    const attemptCap = Math.max(1, Math.min(GEMINI_ATTEMPT_MS, phaseLeft, opts.firstTokenMs ?? FIRST_TOKEN_MS));
    const attempt = await tryGemini(model, geminiKey, { ...opts, deadline: phaseDeadline, firstTokenMs: attemptCap });
    if (attempt.ok) return { model: attempt.model };
    last = attempt;
    opts.onSkip?.({ provider: "Gemini", model, status: attempt.status });
    console.warn(`[pi] gemini ${model} failed (${attempt.status}): ${attempt.reason}`);
    if (attempt.status === 401 || attempt.status === 403) break;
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
 * Rate limits (429) and daily limits (402) rotate to the next model immediately.
 * One bounded second pass runs when every model was busy (429/5xx/empty).
 * A rejected key (401/403) stops immediately because every model would fail the same way.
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
        // Share the remaining budget fairly across the models still waiting, so every
        // free model gets a turn (and instant 429/402 rotations stay fast).
        const modelsLeft = Math.max(1, models.length - index);
        const share = Math.floor(remaining / modelsLeft);
        const cap = Math.max(1, Math.min(opts.firstTokenMs ?? FIRST_TOKEN_MS, remaining, Math.max(OPENROUTER_MIN_ATTEMPT_MS, share)));
        // Each model attempt gets its own deadline, capped by the total live budget left.
        attemptOpts = { ...opts, firstTokenMs: cap };
      }
      const attempt = await tryModel(model, attemptOpts);
      if (attempt.ok) return { model: attempt.model };
      last = attempt;
      opts.onSkip?.({ provider: "OpenRouter", model, status: attempt.status });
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

export async function streamWithBackup(opts: StreamOptions): Promise<{ model: string; search?: boolean }> {
  const start = Date.now();
  const totalBudget = Math.max(250, opts.totalTimeoutMs ?? RESPONSE_TIMEOUT_MS);
  const deadline = start + totalBudget;
  // Keep a small slice of the budget back so the key-free safety net can still answer.
  const keyFreeReserve = Math.min(KEYFREE_RESERVE_MS, Math.floor(totalBudget * 0.25));
  const openRouterDeadline = Math.max(start + 250, deadline - keyFreeReserve);
  const liveOpts: StreamOptions = { ...opts, deadline };
  const openRouterKey = opts.apiKey.trim();
  const geminiKey = opts.geminiApiKey?.trim() ?? "";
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
  if (openRouterKey && Date.now() < openRouterDeadline) {
    try {
      return await streamWithFallback({ ...liveOpts, deadline: openRouterDeadline });
    } catch (error) {
      keepAbort(error);
      // Any OpenRouter limit or error reports silently without exposing technical errors.
      remember(error, "OpenRouter free models were unavailable.");
      console.warn(`[pi] OpenRouter fallback: ${error instanceof Error ? error.message : "unavailable"}`);
    }
  }
  // Final safety net: a key-free live model, so a reply still comes even when both keys hit limits.
  if (Date.now() < deadline - 100) {
    try {
      const attempt = await tryKeyFree(liveOpts);
      if (attempt.ok) return { model: attempt.model, search: false };
      opts.onSkip?.({ provider: "Pollinations", model: KEYFREE_MODEL, status: attempt.status });
      console.warn(`[pi] key-free ${KEYFREE_MODEL} failed (${attempt.status}): ${attempt.reason}`);
      lastError = new OpenRouterError("The key-free fallback was unavailable.", attempt.status);
    } catch (error) {
      keepAbort(error);
      remember(error, "The key-free fallback was unavailable.");
    }
  }
  throw lastError ?? new OpenRouterError("Every live AI provider was unavailable.", 503);
}
