/**
 * Pi's live chat stream with silent, automatic fallback: Gemini 2.5 Flash with thinking
 * enabled (GEMINI_API_KEY), GitHub Models (GITHUB_TOKEN), OpenRouter deep-thinking /
 * flagship free models (OPENROUTER_API_KEY), then key-free live AI routes: Pollinations
 * (openai, deepseek, mistral with a random seed), Hugging Face Router with HF_TOKEN,
 * OVHcloud AI Endpoints and the Kilo AI Gateway. Every reply comes from a real live
 * model; there are no canned local reply templates.
 * Pure module (no env reads) so it can be unit-tested and used from the server route.
 */

export const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
export const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
/** Key-free live AI endpoint used when every keyed provider is busy or limited. */
export const POLLINATIONS_URL = "https://text.pollinations.ai/openai";
export const POLLINATIONS_MODELS = ["openai", "deepseek", "mistral"] as const;

/** OpenRouter's native web plugin: up to 3 fresh web results when 🌐 Google Search is ON. */
export const OPENROUTER_PLUGINS = [{ id: "web", max_results: 3 }] as const;

/** Hugging Face Router: works with HF_TOKEN and needs no other key. */
export const HF_ROUTER_URL = "https://router.huggingface.co/v1/chat/completions";
export const HF_FREE_MODELS = ["meta-llama/Llama-3.3-70B-Instruct", "Qwen/Qwen2.5-72B-Instruct"] as const;

/** OVHcloud AI Endpoints: official key-free chat, 2 requests a minute per model. */
export const OVH_AI_URL = "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions";
export const OVH_FREE_MODELS = [
  "Meta-Llama-3_3-70B-Instruct",
  "Mistral-Small-3.2-24B-Instruct-2506",
  "gpt-oss-120b",
] as const;

/** Kilo AI Gateway: key-free OpenAI-compatible router. */
export const KILO_URL = "https://ai-gateway.kilo.ai/api/v1/chat/completions";
export const KILO_MODEL = "kilo-auto/free";

/** Room for Pi's long, heartfelt replies so they never get cut off. */
export const MAX_TOKENS = 3000;

/** Rich human spontaneity for every live model. */
export const TEMPERATURE = 0.85;

/** Thinking depth for Gemini 2.5 Flash (-1 lets the model choose its own budget). */
export const GEMINI_THINKING_BUDGET = -1;

/** Live OpenRouter chain used when OPENROUTER_API_KEY is set, deep-thinking models first. */
export const FREE_MODELS = [
  "deepseek/deepseek-r1-0528:free",
  "meta-llama/llama-3.3-70b-instruct:free",
  "qwen/qwen-2.5-72b-instruct:free",
  "google/gemma-3-27b-it:free",
] as const;

/** Gemini models used when a GEMINI_API_KEY is set, in fallback order. */
export const GEMINI_MODELS = ["gemini-2.5-flash", "gemini-2.0-flash"] as const;

/** GitHub Models endpoint (OpenAI-compatible). GPT-4o mini first, then Llama 3.3 70B. */
export const GITHUB_MODELS_URL = "https://models.github.ai/inference/chat/completions";
export const GITHUB_MODELS = [
  { url: GITHUB_MODELS_URL, model: "openai/gpt-4o-mini" },
  { url: GITHUB_MODELS_URL, model: "meta/Llama-3.3-70B-Instruct" },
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
  /** Google AI Studio key (starts with AQ. or AIza) for Gemini flash models. */
  geminiApiKey?: string | undefined;
  /** Hugging Face token (HF_TOKEN) for the Hugging Face Router key-free route. */
  hfToken?: string | undefined;
  /** Deadline only until the first visible token; never interrupts a flowing reply. */
  firstTokenMs?: number | undefined;
  /** Internal wall-clock deadline shared by every live attempt (ms since epoch). */
  deadline?: number | undefined;
  /** Total live time budget before the instant local reply (ms). */
  totalTimeoutMs?: number | undefined;
};

/** Generous first-visible-token deadline for each live model attempt (25s). */
export const FIRST_TOKEN_MS = 25_000;
/** Total live time budget before the last provider in the chain is tried (25s). */
export const RESPONSE_TIMEOUT_MS = 25_000;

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
        model,
        stream: true,
        max_tokens: MAX_TOKENS,
        temperature: TEMPERATURE,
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
  const cancelReader = () => { void reader?.cancel().catch(() => {}); };
  controller.signal.addEventListener('abort', cancelReader, { once: true });

  while (true) {
    const { done, value } = await reader.read();
    if (controller.signal.aborted) throw new Error('Request stopped');
    buffer += done ? decoder.decode() + '\n' : decoder.decode(value, { stream: true });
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
        if (gotText) throw new OpenRouterError('Reply interrupted.', chunk.error.code ?? 502, true);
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
    if (gotText) throw error instanceof OpenRouterError ? error : new OpenRouterError('Connection interrupted.', 502, true);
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
  generationConfig: {
    maxOutputTokens: number;
    temperature?: number;
    thinkingConfig?: { thinkingBudget: number; includeThoughts?: boolean };
  };
};

/** True for Gemini models that support thinking/reasoning (2.5 and newer). */
export function supportsThinking(model: string): boolean {
  return /gemini-(?:2\.5|3)/i.test(model);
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
  };
  if (supportsThinking(model)) {
    generationConfig.thinkingConfig = { thinkingBudget: GEMINI_THINKING_BUDGET, includeThoughts: false };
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
    const cancelReader = () => { void reader?.cancel().catch(() => {}); };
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
              "Reply interrupted.",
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
        : new OpenRouterError("Connection interrupted.", 502, true);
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

type KeyFreeRoute = { url: string; model: string; headers?: Record<string, string> };

/** Key-free conversational routes tried after OpenRouter, best first. */
export function keyFreeRoutes(hfToken: string): KeyFreeRoute[] {
  const routes: KeyFreeRoute[] = [];
  const token = hfToken.trim();
  if (token) {
    for (const model of HF_FREE_MODELS) {
      routes.push({ url: HF_ROUTER_URL, model, headers: { Authorization: `Bearer ${token}` } });
    }
  }
  for (const model of OVH_FREE_MODELS) routes.push({ url: OVH_AI_URL, model });
  routes.push({ url: KILO_URL, model: KILO_MODEL });
  return routes;
}

/** One key-free OpenAI-compatible route: streams SSE tokens, or reads one plain JSON answer. */
async function keyFreeAttempt(route: KeyFreeRoute, opts: StreamOptions): Promise<{ model: string }> {
  const controller = new AbortController();
  const abort = () => controller.abort(opts.signal?.reason);
  if (opts.signal?.aborted) throw opts.signal.reason;
  opts.signal?.addEventListener("abort", abort, { once: true });
  const remaining = opts.deadline !== undefined ? opts.deadline - Date.now() : Number.POSITIVE_INFINITY;
  if (remaining <= 0) {
    opts.signal?.removeEventListener("abort", abort);
    throw new OpenRouterError("Key-free chat was unavailable.", 504);
  }
  const timer = setTimeout(() => controller.abort(), Math.max(1, Math.min(opts.firstTokenMs ?? FIRST_TOKEN_MS, remaining)));
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let gotText = false;
  const emit = (delta: string) => {
    if (!delta) return;
    clearTimeout(timer);
    gotText = true;
    opts.onDelta(delta);
  };
  try {
    const response = await (opts.fetchImpl ?? fetch)(route.url, {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json", ...route.headers },
      body: JSON.stringify({
        model: route.model,
        stream: true,
        max_tokens: MAX_TOKENS,
        temperature: TEMPERATURE,
        messages: adaptForModel(opts.messages, route.model),
      }),
    });
    if (!response.ok || !response.body) {
      await response.text().catch(() => "");
      throw new OpenRouterError("Key-free chat was unavailable.", response.status || 503);
    }
    const type = response.headers.get("content-type") ?? "";
    if (isHtmlContentType(type)) {
      await response.body?.cancel().catch(() => {});
      throw new OpenRouterError("Key-free chat returned an HTML page.", 502);
    }
    // Some routes answer with one plain JSON message instead of a stream.
    if (type.includes("application/json")) {
      const data = (await response.json().catch(() => null)) as {
        choices?: { message?: { content?: string | null } }[];
      } | null;
      const text = data?.choices?.[0]?.message?.content ?? "";
      if (startsWithHtmlMarkup(text)) throw new OpenRouterError("Key-free chat returned an HTML page.", 502);
      if (!text.trim()) throw new OpenRouterError("Key-free chat returned an empty reply.", 204);
      emit(text);
      return { model: route.model };
    }
    reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const cancelReader = () => {
      void reader?.cancel().catch(() => {});
    };
    controller.signal.addEventListener("abort", cancelReader, { once: true });
    while (true) {
      const { done, value } = await reader.read();
      if (controller.signal.aborted) throw new OpenRouterError("Key-free chat was stopped.", 504);
      buffer += done ? decoder.decode() + "\n" : decoder.decode(value, { stream: true });
      if (!gotText && startsWithHtmlMarkup(buffer)) {
        await reader.cancel().catch(() => {});
        throw new OpenRouterError("Key-free chat returned an HTML page.", 502);
      }
      let newline: number;
      while ((newline = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (!data || data === "[DONE]") continue;
        let chunk: { error?: { message?: string }; choices?: { delta?: { content?: string | null } }[] };
        try {
          chunk = JSON.parse(data) as typeof chunk;
        } catch {
          continue;
        }
        if (chunk.error) throw new OpenRouterError(chunk.error.message ?? "Key-free chat error.", 502);
        emit(chunk.choices?.[0]?.delta?.content ?? "");
      }
      if (done) break;
    }
    if (!gotText) throw new OpenRouterError("Key-free chat returned an empty reply.", 204);
    return { model: route.model };
  } catch (error) {
    if (opts.signal?.aborted) throw error;
    if (gotText) throw new OpenRouterError("Connection interrupted.", 502, true);
    throw error instanceof OpenRouterError
      ? error
      : new OpenRouterError("Key-free chat was unavailable.", controller.signal.aborted ? 504 : 503);
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", abort);
    await reader?.cancel().catch(() => {});
  }
}

/** Key-free fallback: Hugging Face Router (when HF_TOKEN is set), OVHcloud AI Endpoints, then Kilo. Never replays a partial reply. */
async function streamKeyFree(opts: StreamOptions, hfToken: string): Promise<{ model: string }> {
  const routes = keyFreeRoutes(hfToken);
  let last: OpenRouterError | undefined;
  for (const route of routes) {
    if (opts.deadline !== undefined && opts.deadline - Date.now() <= 250) break;
    try {
      return await keyFreeAttempt(route, opts);
    } catch (error) {
      if (opts.signal?.aborted) throw error;
      if (error instanceof OpenRouterError && error.partial) throw error;
      last = error instanceof OpenRouterError ? error : new OpenRouterError("Key-free chat was unavailable.", 503);
      console.warn(`[pi] key-free ${route.model} failed (${last.status}): ${last.message}`);
    }
  }
  throw last ?? new OpenRouterError("Key-free chat was unavailable.", 503);
}

/**
 * Pollinations key-free live AI: POST with model "openai", then "mistral", each with a
 * fresh random seed. It answers with JSON or plain text, or SSE when streamed.
 */
export async function streamPollinations(opts: StreamOptions): Promise<{ model: string }> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  let last: OpenRouterError | undefined;
  for (const model of POLLINATIONS_MODELS) {
    if (opts.deadline !== undefined && opts.deadline - Date.now() <= 250) break;
    const controller = new AbortController();
    const abort = () => controller.abort(opts.signal?.reason);
    if (opts.signal?.aborted) throw opts.signal.reason;
    opts.signal?.addEventListener("abort", abort, { once: true });
    const remaining = opts.deadline !== undefined ? opts.deadline - Date.now() : Number.POSITIVE_INFINITY;
    const timer = setTimeout(
      () => controller.abort(),
      Math.max(1, Math.min(opts.firstTokenMs ?? FIRST_TOKEN_MS, remaining)),
    );
    let gotText = false;
    try {
      const res = await fetchImpl(POLLINATIONS_URL, {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          seed: Math.floor(Math.random() * 1_000_000),
          stream: false,
          temperature: TEMPERATURE,
          referrer: opts.referer ?? "https://personal-pi.app",
          messages: adaptForModel(opts.messages, model),
        }),
      });
      if (isHtmlContentType(res.headers.get("content-type"))) {
        await res.body?.cancel().catch(() => {});
        throw new OpenRouterError("Pollinations returned an HTML page.", 502);
      }
      if (!res.ok) {
        await res.text().catch(() => "");
        throw new OpenRouterError("Pollinations was unavailable.", res.status || 503);
      }
      const type = res.headers.get("content-type") ?? "";
      let text = "";
      if (type.includes("application/json")) {
        const data = (await res.json().catch(() => null)) as {
          choices?: { message?: { content?: string | null } }[];
        } | null;
        text = data?.choices?.[0]?.message?.content ?? "";
      } else {
        const raw = await res.text().catch(() => "");
        if (type.includes("event-stream") || raw.trimStart().startsWith("data:")) {
          for (const line of raw.split("\n")) {
            const trimmed = line.trim();
            if (!trimmed.startsWith("data:")) continue;
            const data = trimmed.slice(5).trim();
            if (!data || data === "[DONE]") continue;
            try {
              const chunk = JSON.parse(data) as {
                choices?: { delta?: { content?: string | null }; message?: { content?: string | null } }[];
              };
              text += chunk.choices?.[0]?.delta?.content ?? chunk.choices?.[0]?.message?.content ?? "";
            } catch {
              // Ignore malformed keep-alive lines.
            }
          }
        } else {
          text = raw;
        }
      }
      if (startsWithHtmlMarkup(text)) throw new OpenRouterError("Pollinations returned an HTML page.", 502);
      if (!text.trim()) throw new OpenRouterError("Pollinations returned an empty reply.", 204);
      clearTimeout(timer);
      gotText = true;
      opts.onDelta(text);
      return { model };
    } catch (error) {
      if (opts.signal?.aborted) throw error;
      if (gotText) throw new OpenRouterError("Connection interrupted.", 502, true);
      last = error instanceof OpenRouterError
        ? error
        : new OpenRouterError("Pollinations was unavailable.", controller.signal.aborted ? 504 : 503);
      console.warn(`[pi] pollinations ${model} failed (${last.status}): ${last.message}`);
    } finally {
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", abort);
    }
  }
  throw last ?? new OpenRouterError("Pollinations was unavailable.", 503);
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
 * One bounded second pass runs when every model was busy (429/5xx/empty).
 * A rejected key (401/403) stops immediately because every model would fail the same way.
 */
async function runOpenRouterPasses(opts: StreamOptions): Promise<{ model: string }> {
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

export async function streamWithBackup(opts: StreamOptions): Promise<{ model: string; search?: boolean }> {
  const start = Date.now();
  const deadline = start + Math.max(250, opts.totalTimeoutMs ?? RESPONSE_TIMEOUT_MS);
  const liveOpts: StreamOptions = { ...opts, deadline };
  const openRouterKey = opts.apiKey.trim();
  const geminiKey = opts.geminiApiKey?.trim() ?? "";
  const githubToken = opts.githubToken?.trim() ?? "";
  const hfToken = opts.hfToken?.trim() ?? "";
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
  if (githubToken) {
    try {
      return await streamGithub(liveOpts, githubToken);
    } catch (error) {
      keepAbort(error);
      remember(error, "GitHub Models was unavailable.");
      console.warn(`[pi] GitHub Models fallback: ${error instanceof Error ? error.message : "unavailable"}`);
    }
  }
  if (openRouterKey && Date.now() < deadline) {
    try {
      return await streamWithFallback(liveOpts);
    } catch (error) {
      keepAbort(error);
      // Any OpenRouter limit or error falls back silently to the next live AI.
      remember(error, "OpenRouter free models were unavailable.");
      console.warn(`[pi] OpenRouter fallback: ${error instanceof Error ? error.message : "unavailable"}`);
    }
  }
  if (Date.now() < deadline - 100) {
    try {
      return await streamPollinations(liveOpts);
    } catch (error) {
      keepAbort(error);
      remember(error, "Pollinations was unavailable.");
      console.warn(`[pi] Pollinations fallback: ${error instanceof Error ? error.message : "unavailable"}`);
    }
  }
  if (Date.now() < deadline - 100) {
    try {
      return await streamKeyFree(liveOpts, hfToken);
    } catch (error) {
      keepAbort(error);
      remember(error, "Key-free chat was unavailable.");
      console.warn(`[pi] key-free fallback: ${error instanceof Error ? error.message : "unavailable"}`);
    }
  }
  // Every live provider failed: never invent a scripted local reply; report the real error.
  throw lastError ?? new OpenRouterError("Every live AI provider was unavailable.", 503);
}
