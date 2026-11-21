import { describe, expect, it } from "vitest";

import { toChatMessages, trimForRequest, type WireMessage } from "@/lib/pi/convert";
import { FREE_MODELS, modelOrder, OpenRouterError, streamWithFallback } from "@/lib/pi/openrouter";
import { buildSystemPrompt, PI_SYSTEM_PROMPT } from "@/lib/pi/prompt";

function sse(chunks: string[]): Response {
  const body = chunks
    .map((c) => `data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`)
    .join("") + "data: [DONE]\n\n";
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

function mockFetch(responses: Record<string, () => Response>) {
  const calls: string[] = [];
  const impl = (async (_url: unknown, init?: RequestInit) => {
    const model = JSON.parse(String(init?.body)).model as string;
    calls.push(model);
    const make = responses[model];
    return make ? make() : new Response("busy", { status: 429 });
  }) as typeof fetch;
  return { impl, calls };
}

const base = { apiKey: "sk-or-test", messages: [{ role: "user" as const, content: "hi" }], retryDelayMs: 0 };

describe("Pi model fallback", () => {
  it("uses the three free models in the requested order", () => {
    expect(FREE_MODELS).toEqual([
      "openrouter/free",
      "meta-llama/llama-3.3-70b-instruct:free",
      "google/gemma-3-27b-it:free",
    ]);
    expect(modelOrder(false)).toEqual([...FREE_MODELS]);
  });

  it("falls back to the next model when the first one is rate limited", async () => {
    const { impl, calls } = mockFetch({
      "meta-llama/llama-3.3-70b-instruct:free": () => sse(["Hey ", "Abhiraj 🤍"]),
    });
    let text = "";
    const result = await streamWithFallback({ ...base, fetchImpl: impl, onDelta: (d) => (text += d) });
    expect(result.model).toBe("meta-llama/llama-3.3-70b-instruct:free");
    expect(calls).toEqual(["openrouter/free", "meta-llama/llama-3.3-70b-instruct:free"]);
    expect(text).toBe("Hey Abhiraj 🤍");
  });

  it("treats an empty reply as a failure and tries the next model", async () => {
    const { impl, calls } = mockFetch({
      "openrouter/free": () => sse([]),
      "meta-llama/llama-3.3-70b-instruct:free": () => sse([]),
      "google/gemma-3-27b-it:free": () => sse(["I'm here 🌿"]),
    });
    let text = "";
    await streamWithFallback({ ...base, fetchImpl: impl, onDelta: (d) => (text += d) });
    expect(calls).toHaveLength(3);
    expect(text).toBe("I'm here 🌿");
  });

  it("makes exactly one extra pass when every model is busy, then reports it", async () => {
    const { impl, calls } = mockFetch({});
    await expect(streamWithFallback({ ...base, fetchImpl: impl, onDelta: () => {} })).rejects.toBeInstanceOf(
      OpenRouterError,
    );
    expect(calls).toHaveLength(6);
  });

  it("stops immediately when the key is rejected", async () => {
    const { impl, calls } = mockFetch({ "openrouter/free": () => new Response("no", { status: 401 }) });
    await expect(streamWithFallback({ ...base, fetchImpl: impl, onDelta: () => {} })).rejects.toMatchObject({
      status: 401,
    });
    expect(calls).toEqual(["openrouter/free"]);
  });

  it("sends photos to a model that can see them first", () => {
    expect(modelOrder(true)[2]).toBe("meta-llama/llama-3.3-70b-instruct:free");
  });
});

describe("Pi prompt and history", () => {
  it("always starts with Pi's exact system prompt", () => {
    const messages = toChatMessages(
      [{ role: "user", parts: [{ type: "text", text: "hello" }] }],
      buildSystemPrompt("normal", []),
    );
    expect(messages[0]?.role).toBe("system");
    expect(String(messages[0]?.content).startsWith(PI_SYSTEM_PROMPT)).toBe(true);
    expect(messages[1]).toEqual({ role: "user", content: "hello" });
  });

  it("includes saved memory files in the system prompt", () => {
    const prompt = buildSystemPrompt("thinking", [{ name: "deepseek_greeting.json", text: '{"hi":"bro"}' }]);
    expect(prompt).toContain("deepseek_greeting.json");
    expect(prompt).toContain('{"hi":"bro"}');
  });

  it("keeps photo data only on the newest message", () => {
    const photo = { type: "file", mediaType: "image/jpeg", url: "data:image/jpeg;base64,AAA" };
    const msgs: WireMessage[] = [
      { role: "user", parts: [photo] },
      { role: "assistant", parts: [{ type: "text", text: "Lovely 🌸" }] },
      { role: "user", parts: [photo, { type: "text", text: "and this?" }] },
    ];
    const trimmed = trimForRequest(msgs);
    expect(trimmed[0]?.parts[0]?.type).toBe("text");
    expect(trimmed[2]?.parts[0]?.type).toBe("file");
  });
});
