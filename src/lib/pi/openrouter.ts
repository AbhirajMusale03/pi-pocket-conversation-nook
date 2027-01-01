/**
 * Pi's live chat with silent, automatic fallback through a chain of current
 * GEMINI_API_KEY models (gemini-3.5-flash-lite, gemini-3.8-flash, gemini-3.6-flash with
 * thinkingLevel low), OPENROUTER_API_KEY free models (Gemma 4 31B, GLM 5.3, Nemotron 3.5
 * Lightning, Gemma 4 26B A4B, Intellect 4, Particle-1, OpenRouter auto-router), and
 * CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN Workers AI models (gemma-4-26b-a4b-it,
 * llama-3.3-70b-instruct-fp8-fast). Only these three keyed providers are used. Every model
 * attempt has a strict first-visible-token AbortController timeout; a timeout, 404, 410, 429
 * rate limit, 402 limit or any error instantly steps to the next model. Replies arrive as
 * one compact JSON packet (completeWithBackup, streamed internally so long replies finish)
 * or as a stream (streamWithBackup). Every reply comes from a real live model using the
 * real conversation; there are no canned local reply templates. Conversation history is
 * sanitized so same-role messages merge into one turn and roles always alternate (no 400
 * Bad Request). Pure module (no env reads) so it can be unit-tested and used from the server route.
 */

import { safeEncodeURIComponent } from "./uri";

export const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
export const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
/** Cloudflare Workers AI: high-IQ, daily-free provider used when the keys are set. */
export const CLOUDFLARE_AI_MODELS = [
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
  "@cf/google/gemma-4-26b-a4b-it",
] as const;
/** Strict per-attempt timeout for Cloudflare Workers AI (8s). */
export const CLOUDFLARE_ATTEMPT_MS = 8_000;

/** Cloudflare Workers AI run endpoint for one account and model. */
export function cloudflareAiUrl(accountId: string, model: string): string {
  return `https://api.cloudflare.com/client/v4/accounts/${safeEncodeURIComponent(accountId)}/ai/run/${model}`;
}

/** OpenRouter's native web plugin: up to 3 fresh web results when 🌐 Google Search is ON. */
export const OPENROUTER_PLUGINS = [{ id: "web", max_results: 3 }] as const;

/** Room for Pi's long, multi-part, scrollable replies with verses plus the 4-line closing signature. */
export const MAX_TOKENS = 3200;
export const MIN_OUTPUT_TOKENS = 2048;

/** The old canned 1-line closing signature that must never be sent as a whole reply. */
export const CANNED_ONE_LINE_PATTERN =
  /^\s*(?:🧸👑✨🕊️\s*)?i['’]ve got you,?\s*always\.?(?:\s*🧸👑✨🕊️)*\s*$/i;

/** True for a lone canned "I've got you, always." line with no real reply body. */
export function isCannedOneLineReply(text: string): boolean {
  const trimmed = (text ?? "").trim();
  return trimmed.length > 0 && !trimmed.includes("\n") && CANNED_ONE_LINE_PATTERN.test(trimmed);
}

/** Robotic AI disclaimers or technical-failure lines that must never be shown as Pi's reply. */
const ROBOTIC_REPLY_START =
  /^\s*(?:(?:hey|hello|hi)\b[^.!?\n]{0,40}[,.!]?\s*)?(?:i(?:'m| am) sorry,?\s*)?(?:but\s+)?(?:as an?\s+(?:ai|artificial intelligence|language model)\b|i(?:'m| am)\s+(?:just\s+|only\s+)?an?\s+(?:ai|artificial intelligence|language model)\b|i(?:'m| am)\s+(?:having|experiencing|facing)\s+(?:a\s+|some\s+)?(?:technical|connection|server|network)\s+(?:issue|issues|problem|problems|difficulty|difficulties|trouble)\b|i(?:'m| am)\s+(?:currently\s+)?(?:unable|not able)\s+to\s+(?:respond|reply|connect|assist|help)\b|i\s+(?:cannot|can't)\s+(?:respond|reply|connect|assist|help)\b|technical\s+(?:issue|issues|problem|problems|difficulty|difficulties)\b|something\s+(?:broke|went wrong)\b|connection\s+(?:failed|stopped|interrupted)\b|the\s+(?:ai|model|service|server|connection)\s+(?:is|seems to be)\s+(?:down|broken|unavailable)\b)/i;
const ROBOTIC_REPLY_ANYWHERE =
  /\b(?:technical (?:issue|issues|problem|problems|difficulty|difficulties) (?:is|are|has been|have been) (?:going on|occurring|happening)|something (?:broke|went wrong) on my end|the (?:ai|model|service|server|connection) is (?:down|broken|unavailable)|please try again later)\b/i;

/** True for a short robotic technical-error or AI-disclaimer reply. */
export function isUnusableReply(text: string): boolean {
  const trimmed = (text ?? "").trim();
  if (!trimmed) return false;
  if (ROBOTIC_REPLY_START.test(trimmed)) return true;
  return trimmed.length <= 600 && ROBOTIC_REPLY_ANYWHERE.test(trimmed);
}

/** Rich human spontaneity for every live model. */
export const TEMPERATURE = 0.85;
/** Anti-repetition penalties so old cliché loops never come back. */
export const PRESENCE_PENALTY = 0.7;
export const FREQUENCY_PENALTY = 0.6;

/** Thinking level for Gemini 3+ models (REST enum is uppercase). LOW keeps latency fast. */
export const GEMINI_THINKING_LEVEL = "LOW";

/** Gemini models used when a GEMINI_API_KEY is set, in fallback order (current GA models). */
export const GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-3.6-flash"] as const;

/** Live OpenRouter chain used when OPENROUTER_API_KEY is set (current free models). */
export const FREE_MODELS = [
  "google/gemma-4-31b-it:free",
  "z-ai/glm-5.3:free",
  "nvidia/nemotron-3.5-lightning:free",
  "google/gemma-4-26b-a4b-it:free",
  "prime-intellect/intellect-4:free",
  "particle-ai/particle-1:free",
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
  "google/gemma-4-31b-it:free": ["image", "video"],
  "google/gemma-4-26b-a4b-it:free": ["image", "video"],
  "particle-ai/particle-1:free": ["image"],
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free": ["image", "audio", "video"],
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

/**
 * Models that read tender creative scenes with nuance and emotional intelligence,
 * tried first so wholesome storytelling never hits a false-positive refusal.
 */
export const SCENE_MODELS = [
  "google/gemma-4-31b-it:free",
  "z-ai/glm-5.3:free",
] as const;

/** Creative scene request pattern: scene, story, romance, intimacy, seasonal tale, character dialogue. */
const SCENE_PATTERN =
  /\b(scene|story|storytelling|unfold|romantic|romance|intimacy|intimate|tender|cuddle|embrace|seasonal|winter|monsoon|autumn|spring|novel|chapter|dialogue|fanfic|roleplay|character|poem|poetic|दृश्य|कथा|कविता)\b/i;

/** True when Abhiraj's latest message asks to unfold a creative scene or story. */
export function isCreativeScene(messages: ChatMessage[]): boolean {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (!message || message.role !== "user") continue;
    const text =
      typeof message.content === "string"
        ? message.content
        : message.content.map((part) => (part.type === "text" ? part.text : "")).join(" ");
    return SCENE_PATTERN.test(text);
  }
  return false;
}

/** Model order for creative scenes: nuanced storytellers first, then the rest in normal order. */
export function sceneModelOrder(needs: Modality[] | boolean = false): string[] {
  const base = modelOrder(needs);
  const priority: string[] = SCENE_MODELS.filter((model) => base.includes(model));
  return [...priority, ...base.filter((model) => !priority.includes(model))];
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
  provider: "Gemini" | "OpenRouter" | "Cloudflare";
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
/** Total live budget before Cloudflare gets its own dedicated phase (ms). */
export const RESPONSE_TIMEOUT_MS = 45_000;
/**
 * Total budget for the Gemini + OpenRouter phase of /api/chat (18s). Cloudflare then gets
 * up to 2 x 8s of its own, so the worst case (34s) stays clear of the 45s client timeout.
 */
export const FAST_CHAIN_BUDGET_MS = 18_000;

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
          choices?: { delta?: { content?: string | null }; finish_reason?: string | null }[];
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
        // finish_reason only marks the end of one chunk; keep reading the whole stream
        // until the body closes (\[DONE]) so a reply never stops mid-sentence.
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
    thinkingConfig?: { thinkingLevel?: string; includeThoughts?: boolean };
  };
};

/** True for Gemini 3 and newer models, which take thinkingLevel (not thinkingBudget). */
export function supportsThinking(model: string): boolean {
  return /gemini-(?:3|4)/i.test(model);
}

/**
 * thinkingConfig.thinkingLevel is attached to Gemini 3+ models. Older models get none, and
 * thinkingBudget is never sent because Gemini 3+ rejects it with HTTP 400.
 */
export function thinkingLevelFor(model: string): string | undefined {
  return supportsThinking(model) ? GEMINI_THINKING_LEVEL : undefined;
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
  // Gemini 3.x rejects non-zero presencePenalty / frequencyPenalty with HTTP 400
  // ("Penalty is not enabled for this model") and ignores temperature, so send neither.
  const generationConfig: GeminiBody["generationConfig"] = {
    maxOutputTokens: MAX_TOKENS,
  };
  const thinkingLevel = thinkingLevelFor(model);
  if (thinkingLevel !== undefined) {
    generationConfig.thinkingConfig = { thinkingLevel, includeThoughts: false };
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
        // Keep reading every chunk until the stream closes (finishReason STOP / body end)
        // so a long reply never stops on an early chunk.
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
  const needs = neededModalities(opts.messages);
  const ordered = isCreativeScene(opts.messages) ? sceneModelOrder(needs) : modelOrder(needs);
  const available = opts.availableModels ? new Set(opts.availableModels) : null;
  const filtered = available ? ordered.filter((m) => available.has(m)) : ordered;
  const preferred =
    opts.preferredModel &&
    new Set<string>([...FREE_MODELS, ...OPTIONAL_MODELS, ...BACKUP_MODELS]).has(opts.preferredModel) &&
    needs.every((modality) => canHandle(opts.preferredModel as string, modality))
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
  throw lastError ?? new OpenRouterError("Every live AI provider was unavailable.", 503);
}

/**
 * Single-packet reply for /api/chat. Each provider is streamed internally with a
 * first-visible-token deadline, then the full text is returned as one JSON packet.
 * Once the first token arrives the stream is never cut off, so long Pi replies finish.
 * Chain: Gemini -> OpenRouter -> Cloudflare Workers AI, all keyed. A timeout, 404, 410,
 * 429 rate limit, 402 limit or any error instantly rotates to the next model/provider.
 */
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
  const baseCap = opts.firstTokenMs ?? MODEL_ATTEMPT_MS;

  // 1. Gemini: each model gets its own first-visible-token deadline (never a fraction of
  // the budget), so one slow model cannot starve the rest of the chain.
  if (geminiKey) {
    for (const model of GEMINI_MODELS) {
      const remaining = deadline - Date.now();
      if (remaining <= 100) break;
      let text = "";
      try {
        const attempt = await tryGemini(model, geminiKey, {
          ...liveOpts,
          firstTokenMs: Math.max(1, Math.min(baseCap, remaining)),
          onDelta: (delta) => {
            text += delta;
          },
        });
        if (attempt.ok && text.trim()) {
          if (!isCannedOneLineReply(text) && !isUnusableReply(text)) return { model, text, search: opts.search as boolean };
          throw new OpenRouterError("Gemini returned an unusable reply.", 204);
        }
        throw new OpenRouterError("Gemini returned an empty reply.", attempt.ok ? 204 : attempt.status);
      } catch (error) {
        keepAbort(error);
        remember(error, "Gemini was unavailable.");
        opts.onSkip?.({ provider: "Gemini", model, status: error instanceof OpenRouterError ? error.status : 503 });
        console.warn(`[pi] gemini ${model} failed: ${error instanceof Error ? error.message : "unavailable"}`);
      }
    }
  }

  // 2. OpenRouter: stream through the free-model chain, collecting the full reply.
  // A lone canned closing line is rejected and the next model is tried instead.
  if (openRouterKey && Date.now() < deadline - 100) {
    const needs = neededModalities(liveOpts.messages);
    const ordered = isCreativeScene(liveOpts.messages) ? sceneModelOrder(needs) : modelOrder(needs);
    const excluded = new Set<string>();
    while (Date.now() < deadline - 100) {
      const availableModels = ordered.filter((model) => !excluded.has(model));
      if (availableModels.length === 0) break;
      let text = "";
      try {
        const result = await streamWithFallback({
          ...liveOpts,
          availableModels,
          firstTokenMs: Math.max(1, Math.min(baseCap, deadline - Date.now())),
          onDelta: (delta) => {
            text += delta;
          },
          search: !!opts.search,
        });
        if (text.trim() && !isCannedOneLineReply(text) && !isUnusableReply(text)) {
          return { model: result.model, text, search: result.search ?? (opts.search as boolean) };
        }
        if (isCannedOneLineReply(text) || isUnusableReply(text)) {
          excluded.add(result.model);
          opts.onSkip?.({ provider: "OpenRouter", model: result.model, status: 204 });
          remember(new OpenRouterError("OpenRouter returned an unusable reply.", 204), "OpenRouter returned an unusable reply.");
          continue;
        }
        throw new OpenRouterError("OpenRouter returned an empty reply.", 204);
      } catch (error) {
        keepAbort(error);
        remember(error, "OpenRouter free models were unavailable.");
        console.warn(`[pi] OpenRouter fallback: ${error instanceof Error ? error.message : "unavailable"}`);
        break;
      }
    }
  }

  // 3. Cloudflare Workers AI when account id and token are set. Each model gets its own
  // dedicated 8-second deadline so the earlier phase never starves it.
  if (cloudflareAccountId && cloudflareApiToken) {
    for (const model of CLOUDFLARE_AI_MODELS) {
      try {
        const r = await completeCloudflareOnce(model, cloudflareAccountId, cloudflareApiToken, {
          ...liveOpts,
          deadline: Date.now() + CLOUDFLARE_ATTEMPT_MS,
          firstTokenMs: CLOUDFLARE_ATTEMPT_MS,
        });
        if (isCannedOneLineReply(r.text) || isUnusableReply(r.text)) {
          throw new OpenRouterError("Cloudflare returned an unusable reply.", 204);
        }
        return { model: r.model, text: r.text, search: opts.search as boolean };
      } catch (error) {
        keepAbort(error);
        remember(error, "Cloudflare Workers AI was unavailable.");
        opts.onSkip?.({ provider: "Cloudflare", model, status: error instanceof OpenRouterError ? error.status : 503 });
        console.warn(`[pi] cloudflare/${model} failed: ${error instanceof Error ? error.message : "unavailable"}`);
      }
    }
  }

  throw lastError ?? new OpenRouterError("Every live AI provider was unavailable.", 503);
}
