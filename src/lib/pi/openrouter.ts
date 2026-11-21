/**
 * OpenRouter chat with automatic fallback across free models.
 * Pure module (no env reads) so it can be unit-tested and used from the server route.
 */

export const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";

export const FREE_MODELS = [
  "openrouter/free",
  "meta-llama/llama-3.3-70b-instruct:free",
  "google/gemma-3-27b-it:free",
] as const;

const VISION_MODELS = new Set<string>(["openrouter/free", "google/gemma-3-27b-it:free"]);

export type ContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string | ContentPart[];
};

/** Photos go first to models that can see them; otherwise the listed order. */
export function modelOrder(hasImages: boolean): string[] {
  if (!hasImages) return [...FREE_MODELS];
  return [...FREE_MODELS].sort(
    (a, b) => Number(VISION_MODELS.has(b)) - Number(VISION_MODELS.has(a)),
  );
}

export function messagesHaveImages(messages: ChatMessage[]): boolean {
  return messages.some(
    (m) => Array.isArray(m.content) && m.content.some((p) => p.type === "image_url"),
  );
}

/** Text-only models get a gentle note instead of the photo. */
export function adaptForModel(messages: ChatMessage[], model: string): ChatMessage[] {
  if (VISION_MODELS.has(model)) return messages;
  return messages.map((m) => {
    if (!Array.isArray(m.content)) return m;
    const text = m.content
      .map((p) => (p.type === "text" ? p.text : "[Abhiraj shared a photo with you]"))
      .join("\n");
    return { ...m, content: text };
  });
}

export class OpenRouterError extends Error {
  constructor(
    message: string,
    public status: number,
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
};

type Attempt = { ok: true; model: string } | { ok: false; status: number; reason: string };

async function tryModel(model: string, opts: StreamOptions): Promise<Attempt> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await fetchImpl(OPENROUTER_URL, {
      method: "POST",
      signal: opts.signal ?? null,
      headers: {
        Authorization: `Bearer ${opts.apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": opts.referer ?? "https://personal-pi.app",
        "X-Title": "Pi, Your Personal Ai",
      },
      body: JSON.stringify({
        model,
        stream: true,
        messages: adaptForModel(opts.messages, model),
      }),
    });
  } catch (error) {
    if (opts.signal?.aborted) throw error;
    return { ok: false, status: 0, reason: "network" };
  }

  if (!res.ok || !res.body) {
    const body = await res.text().catch(() => "");
    return { ok: false, status: res.status, reason: body.slice(0, 300) };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let gotText = false;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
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
        if (gotText) return { ok: true, model }; // keep the partial reply
        await reader.cancel().catch(() => {});
        return {
          ok: false,
          status: chunk.error.code ?? 502,
          reason: chunk.error.message ?? "stream error",
        };
      }
      const delta = chunk.choices?.[0]?.delta?.content;
      if (delta) {
        gotText = true;
        opts.onDelta(delta);
      }
    }
  }

  if (!gotText) return { ok: false, status: 204, reason: "empty reply" };
  return { ok: true, model };
}

/**
 * Streams a reply, trying each free model in turn until one answers.
 * One bounded second pass runs when every model was busy (429/5xx/empty).
 * A rejected key (401/403) stops immediately because every model would fail the same way.
 */
export async function streamWithFallback(opts: StreamOptions): Promise<{ model: string }> {
  const models = modelOrder(messagesHaveImages(opts.messages));
  let last: Attempt | undefined;

  for (let pass = 0; pass < 2; pass++) {
    if (pass === 1) {
      const retryable = last && !last.ok && (last.status === 429 || last.status >= 500 || last.status === 0 || last.status === 204);
      if (!retryable) break;
      await new Promise((r) => setTimeout(r, opts.retryDelayMs ?? 1500));
    }
    for (const model of models) {
      const attempt = await tryModel(model, opts);
      if (attempt.ok) return { model: attempt.model };
      last = attempt;
      console.warn(`[pi] ${model} failed (${attempt.status}): ${attempt.reason}`);
      if (attempt.status === 401 || attempt.status === 403) {
        throw new OpenRouterError(
          "Your OpenRouter key was not accepted. Check it in Settings.",
          attempt.status,
        );
      }
      if (attempt.status === 402) {
        throw new OpenRouterError(
          "OpenRouter says this key is out of credits or over its free daily limit.",
          402,
        );
      }
    }
  }

  const status = last && !last.ok ? last.status : 503;
  throw new OpenRouterError(
    status === 429
      ? "All free models are busy or the daily free limit is reached. Please try again in a little while."
      : "Pi couldn't reach any model just now. Please try again.",
    status,
  );
}
