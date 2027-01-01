import { describe, expect, it } from "vitest";

import { cleanThreadHistory, FRESH_PAGE_LABEL, freshPageStart, isFreshPageDivider, recentCleanHistory, REPETITIVE_HISTORY_PATTERN, stripFailedTurns, toChatMessages, trimForRequest, withMemoryImages, withStyleReferences, type WireMessage } from "@/lib/pi/convert";
import { googleMapsSearchUrl, locationFromHeaders, placeSearchQuery } from "@/lib/pi/awareness";
import { hasLoneSurrogate, safeDecodeURIComponent, sanitizeMediaUrl, sliceSafe, stripLoneSurrogates } from "@/lib/pi/uri";
import { extractUrls, platformOf, readMeta } from "@/lib/pi/links";
import { adaptForModel, BACKUP_MODELS, canHandle, CLOUDFLARE_AI_MODELS, CLOUDFLARE_ATTEMPT_MS, cloudflareAiUrl, completeWithBackup, FAST_CHAIN_BUDGET_MS, FIRST_TOKEN_MS, FREE_MODELS, FREQUENCY_PENALTY, GEMINI_API_BASE, GEMINI_MODELS, GEMINI_THINKING_LEVEL, geminiUrl, isGeminiKey, isUnusableReply, MODEL_ATTEMPT_MS, modelOrder, OPENROUTER_PLUGINS, OPENROUTER_URL, OpenRouterError, PRESENCE_PENALTY, resolveProviderKeys, RESPONSE_TIMEOUT_MS, sanitizeConversation, streamWithBackup, streamWithFallback, thinkingLevelFor, toGeminiBody } from "@/lib/pi/openrouter";
import { DEFAULT_SETTINGS, stripHeavyMedia } from "@/lib/pi/storage";
import type { PiUIMessage } from "@/lib/pi/types";
import { buildSystemPrompt, PI_CORE_PROMPT, PI_ENGINEERING_BRAIN, PI_SEARCH_GUIDANCE, wantsEngineeringBrain } from "@/lib/pi/prompt";
import { bingSearchUrl, buildSearchQuery, cleanReplyText, googleNewsSearchUrl, googleResearchUrl, googleSearchUrl, jinaReaderUrl, liveSearchContext, rememberedResearch, resolvePronouns, resolveResultUrl, searchNote, searchOffNote, searchQuery, stripRawHtml, wantsPersonStudy, wantsSearch, webSearch } from "@/lib/pi/search";
import { speakableText, speechLang } from "@/lib/pi/speech";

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
  it("uses the high-IQ fallback chain in order", () => {
    expect(FREE_MODELS).toEqual([
      "google/gemma-4-31b-it:free",
      "z-ai/glm-5.3:free",
      "nvidia/nemotron-3.5-lightning:free",
      "google/gemma-4-26b-a4b-it:free",
      "prime-intellect/intellect-4:free",
      "particle-ai/particle-1:free",
      "openrouter/free",
    ]);
    expect(modelOrder(false)).toEqual([...FREE_MODELS, ...BACKUP_MODELS]);
    expect(GEMINI_MODELS.length + FREE_MODELS.length).toBe(10);
  });

  it("merges consecutive same-role messages with a newline and keeps strict alternation", () => {
    const sanitized = sanitizeConversation([
      { role: "system", content: "You are Pi." },
      { role: "assistant", content: "stray greeting" },
      { role: "user", content: "hello" },
      { role: "user", content: "hello again" },
      { role: "assistant", content: "Hi" },
      { role: "assistant", content: "Hi again" },
      { role: "user", content: "how are you?" },
    ]);
    expect(sanitized).toEqual([
      { role: "system", content: "You are Pi." },
      { role: "user", content: "hello\nhello again" },
      { role: "assistant", content: "Hi\nHi again" },
      { role: "user", content: "how are you?" },
    ]);
    const roles = sanitized.filter((m) => m.role !== "system").map((m) => m.role);
    expect(roles.every((role, i) => i === 0 || role !== roles[i - 1])).toBe(true);
  });

  it("sends a sanitized, strictly alternating conversation to OpenRouter", async () => {
    let sent: { messages?: { role: string; content: unknown }[] } = {};
    const impl = (async (_url: unknown, init?: RequestInit) => {
      sent = JSON.parse(String(init?.body));
      return sse(["Hey Abhiraj 🤍"]);
    }) as typeof fetch;
    await streamWithFallback({
      ...base,
      messages: [
        { role: "user", content: "one" },
        { role: "user", content: "two" },
        { role: "assistant", content: "reply one" },
        { role: "assistant", content: "reply two" },
        { role: "user", content: "three" },
      ],
      fetchImpl: impl,
      onDelta: () => {},
    });
    expect(sent.messages?.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(sent.messages?.[0]?.content).toBe("one\ntwo");
    expect(sent.messages?.[1]?.content).toBe("reply one\nreply two");
  });

  it("sends temperature and anti-repetition penalties to OpenRouter", async () => {
    let sent: Record<string, unknown> = {};
    const impl = (async (_url: unknown, init?: RequestInit) => {
      sent = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return sse(["Hey Abhiraj 🤍"]);
    }) as typeof fetch;
    await streamWithFallback({ ...base, fetchImpl: impl, onDelta: () => {} });
    expect(sent["temperature"]).toBe(0.85);
    expect(sent["presence_penalty"]).toBe(PRESENCE_PENALTY);
    expect(sent["frequency_penalty"]).toBe(FREQUENCY_PENALTY);
    expect(PRESENCE_PENALTY).toBe(0.7);
    expect(FREQUENCY_PENALTY).toBe(0.6);
  });

  it("steps to the next high-IQ model immediately when one is rate limited", async () => {
    const { impl, calls } = mockFetch({
      [FREE_MODELS[1]]: () => sse(["Hey ", "Abhiraj 🤍"]),
    });
    let text = "";
    const result = await streamWithFallback({ ...base, fetchImpl: impl, onDelta: (d) => (text += d) });
    expect(result.model).toBe(FREE_MODELS[1]);
    expect(calls).toEqual([FREE_MODELS[0], FREE_MODELS[1]]);
    expect(text).toBe("Hey Abhiraj 🤍");
  });

  it("treats an empty reply as a failure and tries the next model", async () => {
    const { impl, calls } = mockFetch({
      [FREE_MODELS[0]]: () => sse([]),
      [FREE_MODELS[1]]: () => sse([]),
      [FREE_MODELS[2]]: () => sse(["I'm here 🌿"]),
    });
    let text = "";
    await streamWithFallback({ ...base, fetchImpl: impl, onDelta: (d) => (text += d) });
    expect(calls).toHaveLength(3);
    expect(text).toBe("I'm here 🌿");
  });

  it("tries every model once when all are busy, then reports it", async () => {
    const { impl, calls } = mockFetch({});
    await expect(streamWithFallback({ ...base, fetchImpl: impl, onDelta: () => {} })).rejects.toBeInstanceOf(
      OpenRouterError,
    );
    expect(calls).toEqual(modelOrder(false));
  });

  it("falls through the full 8-model chain and answers from the last model", async () => {
    const last = FREE_MODELS[FREE_MODELS.length - 1] as string;
    const geminiCalls: string[] = [];
    const openRouterCalls: string[] = [];
    const impl = (async (url: unknown, init?: RequestInit) => {
      if (String(url).startsWith(GEMINI_API_BASE)) {
        geminiCalls.push(String(url));
        return new Response("busy", { status: 429 });
      }
      const model = JSON.parse(String(init?.body)).model as string;
      openRouterCalls.push(model);
      return model === last ? sse(["Still here 🤍"]) : new Response("busy", { status: 429 });
    }) as typeof fetch;
    let text = "";
    const result = await streamWithBackup({
      ...base,
      geminiApiKey: "AIzaTestKey123",
      fetchImpl: impl,
      retryDelayMs: 0,
      onDelta: (d) => (text += d),
    });
    expect(geminiCalls).toHaveLength(GEMINI_MODELS.length);
    expect(openRouterCalls).toEqual([...FREE_MODELS]);
    expect(result.model).toBe(last);
    expect(text).toBe("Still here 🤍");
  });

  it("uses only the three keyed providers and never calls a key-free fallback", async () => {
    const urls: string[] = [];
    const impl = (async (url: unknown) => {
      urls.push(String(url));
      return new Response("busy", { status: 429 });
    }) as typeof fetch;
    const skipped: { provider: string; model: string; status: number }[] = [];
    await expect(
      completeWithBackup({
        ...base,
        geminiApiKey: "AIzaTestKey123",
        cloudflareAccountId: "acc123",
        cloudflareApiToken: "cf-token",
        fetchImpl: impl,
        totalTimeoutMs: 5_000,
        onSkip: (skip) => skipped.push(skip),
      }),
    ).rejects.toBeInstanceOf(OpenRouterError);
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.every((u) => u.startsWith(GEMINI_API_BASE) || u === OPENROUTER_URL || u.includes("/ai/run/"))).toBe(true);
    expect(new Set(skipped.map((s) => s.provider))).toEqual(new Set(["Gemini", "OpenRouter", "Cloudflare"]));
  });

  it("falls back to Cloudflare Workers AI when Gemini and OpenRouter hit limits", async () => {
    expect(CLOUDFLARE_AI_MODELS).toEqual(["@cf/meta/llama-3.3-70b-instruct-fp8-fast", "@cf/google/gemma-4-26b-a4b-it"]);
    expect(CLOUDFLARE_ATTEMPT_MS).toBe(8_000);
    expect(cloudflareAiUrl("acc123", CLOUDFLARE_AI_MODELS[0])).toBe(
      "https://api.cloudflare.com/client/v4/accounts/acc123/ai/run/@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    );
    const cfCalls: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
    const impl = (async (url: unknown, init?: RequestInit) => {
      const u = String(url);
      if (u.includes("/ai/run/")) {
        cfCalls.push({
          url: u,
          headers: (init?.headers ?? {}) as Record<string, string>,
          body: JSON.parse(String(init?.body)) as Record<string, unknown>,
        });
        return new Response(JSON.stringify({ success: true, result: { response: "Warm reply 🤍" } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response("limit", { status: 429 });
    }) as typeof fetch;
    const result = await completeWithBackup({
      ...base,
      geminiApiKey: "AIzaTestKey123",
      cloudflareAccountId: "acc123",
      cloudflareApiToken: "cf-token",
      fetchImpl: impl,
      totalTimeoutMs: 5_000,
    });
    expect(cfCalls).toHaveLength(1);
    expect(cfCalls[0]?.url).toBe(cloudflareAiUrl("acc123", CLOUDFLARE_AI_MODELS[0]));
    expect(cfCalls[0]?.headers["Authorization"]).toBe("Bearer cf-token");
    expect(cfCalls[0]?.headers["Content-Type"]).toBe("application/json");
    expect(cfCalls[0]?.body["max_tokens"]).toBe(3200);
    expect(cfCalls[0]?.body["temperature"]).toBe(0.85);
    expect(JSON.stringify(cfCalls[0]?.body).length).toBeLessThan(3_000);
    expect(result.model).toBe(`cloudflare/${CLOUDFLARE_AI_MODELS[0]}`);
    expect(result.text).toBe("Warm reply 🤍");
  });

  it("reads the Cloudflare choices message shape as well as result.response", async () => {
    const impl = (async (url: unknown) => {
      if (String(url).includes("/ai/run/")) {
        return new Response(
          JSON.stringify({ success: true, result: { choices: [{ message: { content: "Choice reply 🤍" } }] } }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("busy", { status: 429 });
    }) as typeof fetch;
    const result = await completeWithBackup({
      ...base,
      apiKey: "",
      geminiApiKey: "",
      cloudflareAccountId: "acc123",
      cloudflareApiToken: "cf-token",
      fetchImpl: impl,
      totalTimeoutMs: 1_000,
    });
    expect(result.model).toBe(`cloudflare/${CLOUDFLARE_AI_MODELS[0]}`);
    expect(result.text).toBe("Choice reply 🤍");
  });

  it("gives Cloudflare its own dedicated budget after the shared chain cap runs out", async () => {
    const cfModels: string[] = [];
    const impl = (async (url: unknown, init?: RequestInit) => {
      const u = String(url);
      if (u.includes("/ai/run/")) {
        cfModels.push(u);
        return new Response(JSON.stringify({ success: true, result: { response: "Cloudflare here 🤍" } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      // Slow earlier provider: burns past the shared fast-chain budget before failing.
      await new Promise((resolve) => setTimeout(resolve, 220));
      return new Response("limit", { status: 429 });
    }) as typeof fetch;
    const result = await completeWithBackup({
      ...base,
      geminiApiKey: "AIzaTestKey123",
      cloudflareAccountId: "acc123",
      cloudflareApiToken: "cf-token",
      fetchImpl: impl,
      totalTimeoutMs: 250,
    });
    expect(cfModels).toEqual([cloudflareAiUrl("acc123", CLOUDFLARE_AI_MODELS[0])]);
    expect(result.model).toBe(`cloudflare/${CLOUDFLARE_AI_MODELS[0]}`);
    expect(result.text).toBe("Cloudflare here 🤍");
  });

  it("strips failed/empty error turns and merges adjacent user turns for old threads", () => {
    const cleaned = stripFailedTurns([
      { role: "user", parts: [{ type: "text", text: "old question" }] },
      { role: "assistant", parts: [{ type: "text", text: "Connection failed." }] },
      { role: "user", parts: [{ type: "text", text: "are you there?" }] },
      { role: "assistant", parts: [{ type: "text", text: "   " }] },
      { role: "user", parts: [{ type: "text", text: "hello again" }] },
    ] as WireMessage[]);
    expect(cleaned).toHaveLength(1);
    expect(cleaned[0]?.role).toBe("user");
    expect(cleaned[0]?.parts.map((part) => part["text"])).toEqual(["old question", "are you there?", "hello again"]);
  });

  it("keeps old chapter messages above a Fresh Page divider away from the model", () => {
    const divider = {
      id: "fresh-page-test1",
      role: "system" as const,
      parts: [{ type: "text", text: FRESH_PAGE_LABEL }],
    };
    const thread: WireMessage[] = [
      { role: "user", parts: [{ type: "text", text: "old chapter question" }] },
      { role: "assistant", parts: [{ type: "text", text: "I'm sorry, but I cannot create that scene." }] },
      divider,
      { role: "user", parts: [{ type: "text", text: "fresh page hello" }] },
    ];
    expect(isFreshPageDivider(divider)).toBe(true);
    expect(isFreshPageDivider(thread[0])).toBe(false);
    expect(freshPageStart(thread).map((m) => m.role)).toEqual(["user"]);
    const clean = recentCleanHistory(thread, 10);
    expect(clean).toHaveLength(1);
    expect(clean[0]?.parts.map((p) => p["text"])).toEqual(["fresh page hello"]);
    const sent = toChatMessages(clean, "system prompt");
    expect(JSON.stringify(sent)).not.toContain("old chapter question");
    // The divider itself is never stripped while cleaning failed turns.
    const kept = stripFailedTurns(thread);
    expect(kept.some((m) => isFreshPageDivider(m))).toBe(true);
  });

  it("drops failed connection turns from recent server history", () => {
    const clean = recentCleanHistory(
      [
        { role: "user", parts: [{ type: "text", text: "hi" }] },
        { role: "assistant", parts: [{ type: "text", text: "Connection failed." }] },
        { role: "user", parts: [{ type: "text", text: "still there?" }] },
      ],
      4,
    );
    expect(clean.map((m) => m.role)).toEqual(["user"]);
    expect(clean[0]?.parts.map((p) => p["text"])).toEqual(["hi", "still there?"]);
  });

  it("reports the exact HTTP status of every skipped provider for the reflection panel", async () => {
    const impl = (async (url: unknown, init?: RequestInit) => {
      if (String(url).startsWith(GEMINI_API_BASE)) return new Response("busy", { status: 429 });
      const model = JSON.parse(String(init?.body)).model as string;
      return new Response("busy", { status: model === FREE_MODELS[0] ? 503 : 429 });
    }) as typeof fetch;
    const skipped: { provider: string; model: string; status: number }[] = [];
    await expect(
      streamWithBackup({
        ...base,
        geminiApiKey: "AIzaTestKey123",
        fetchImpl: impl,
        retryDelayMs: 0,
        onSkip: (skip) => skipped.push(skip),
        onDelta: () => {},
      }),
    ).rejects.toBeInstanceOf(OpenRouterError);
    expect(skipped[0]).toEqual({ provider: "Gemini", model: GEMINI_MODELS[0], status: 429 });
    expect(skipped.some((s) => s.provider === "OpenRouter" && s.model === FREE_MODELS[0] && s.status === 503)).toBe(true);
    expect(skipped.filter((s) => s.provider === "Gemini")).toHaveLength(GEMINI_MODELS.length);
    expect(skipped.filter((s) => s.provider === "OpenRouter")).toHaveLength(FREE_MODELS.length);
    expect(skipped.every((s) => typeof s.status === "number")).toBe(true);
  });

  it("keeps stepping through the whole chain after a rejected OpenRouter key", async () => {
    const calls: string[] = [];
    const impl = (async (_url: unknown, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)).model as string);
      return new Response("no", { status: 401 });
    }) as typeof fetch;
    await expect(streamWithFallback({ ...base, fetchImpl: impl, onDelta: () => {} })).rejects.toMatchObject({
      status: 401,
    });
    expect(calls).toEqual([...FREE_MODELS]);
  });

  it("rotates past a 402 daily free limit through the whole chain, never a canned reply", async () => {
    const calls: string[] = [];
    const impl = (async (url: unknown, init?: RequestInit) => {
      if (String(url) === OPENROUTER_URL) calls.push(JSON.parse(String(init?.body)).model as string);
      return new Response("limit", { status: 402 });
    }) as typeof fetch;
    await expect(streamWithBackup({ ...base, fetchImpl: impl, onDelta: () => {} })).rejects.toBeInstanceOf(OpenRouterError);
    expect(calls).toEqual(modelOrder(false));
  });

  it("attaches OpenRouter's web plugin only when Google Search is on", async () => {
    const bodies: Record<string, unknown>[] = [];
    const impl = (async (url: unknown, init?: RequestInit) => {
      if (String(url) !== OPENROUTER_URL) return new Response("down", { status: 503 });
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return sse(["Grounded reply 🌐"]);
    }) as typeof fetch;
    await streamWithBackup({ ...base, search: true, fetchImpl: impl, onDelta: () => {} });
    await streamWithBackup({ ...base, search: false, fetchImpl: impl, onDelta: () => {} });
    expect(bodies[0]?.["plugins"]).toEqual(OPENROUTER_PLUGINS);
    expect(bodies[0]?.["plugins"]).toEqual([{ id: "web", max_results: 3 }]);
    expect(bodies[1]?.["plugins"]).toBeUndefined();
  });

  it("retries the free models without the web plugin when OpenRouter needs credits for it", async () => {
    const pluginsSeen: unknown[] = [];
    const impl = (async (url: unknown, init?: RequestInit) => {
      if (String(url) !== OPENROUTER_URL) return new Response("down", { status: 503 });
      const body = JSON.parse(String(init?.body)) as { plugins?: unknown };
      pluginsSeen.push(body.plugins);
      return body.plugins ? new Response("credits", { status: 402 }) : sse(["Still here 🤍"]);
    }) as typeof fetch;
    let text = "";
    const result = await streamWithBackup({ ...base, search: true, fetchImpl: impl, onDelta: (d) => (text += d) });
    expect(pluginsSeen[0]).toEqual([{ id: "web", max_results: 3 }]);
    expect(pluginsSeen.at(-1)).toBeUndefined();
    expect(result.model).toBe(FREE_MODELS[0]);
    expect(text).toBe("Still here 🤍");
  });

  it("never replays a partial OpenRouter reply", async () => {
    let calls = 0;
    const impl = (async () => {
      calls += 1;
      return new Response('data: {"choices":[{"delta":{"content":"Keep this"}}]}\n\ndata: {"error":{"message":"broken","code":502}}\n\n');
    }) as typeof fetch;
    let text = "";
    await expect(streamWithBackup({ ...base, fetchImpl: impl, onDelta: (d) => (text += d) })).rejects.toMatchObject({ partial: true });
    expect(text).toBe("Keep this");
    expect(calls).toBe(1);
  });

  it("sends photos to a model that can see them first", () => {
    const order = modelOrder(["image"]);
    expect(canHandle(order[0] ?? "", "image")).toBe(true);
    expect(order.filter((model) => !canHandle(model, "image"))).toEqual(FREE_MODELS.filter((model) => !canHandle(model, "image")));
  });

  it("sends audio to the free model that can listen first", () => {
    expect(modelOrder(["audio"])[0]).toBe("nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free");
  });

  it("sends video to a model that can watch it first", () => {
    expect(canHandle(modelOrder(["video"])[0] ?? "", "video")).toBe(true);
  });

  it("tells text-only models honestly that an audio clip couldn't be heard", () => {
    const adapted = adaptForModel(
      [{ role: "user", content: [{ type: "input_audio", input_audio: { data: "AAA", format: "wav" } }] }],
      "meta-llama/llama-3.3-70b-instruct:free",
    );
    expect(typeof adapted[0]?.content).toBe("string");
    expect(String(adapted[0]?.content)).toContain("can't listen");
  });

  it("accepts AQ. and AIza Gemini keys and resolves both providers", () => {
    expect(isGeminiKey("AQ.test-key")).toBe(true);
    expect(isGeminiKey("AIzaSyExampleKey")).toBe(true);
    expect(isGeminiKey("sk-or-v1-test")).toBe(false);
    expect(
      resolveProviderKeys({ geminiKey: "AQ.test", openRouterKey: "sk-or-v1-test" }),
    ).toEqual({ geminiKey: "AQ.test", openRouterKey: "sk-or-v1-test" });
    expect(resolveProviderKeys({ geminiKey: "AIzaSyExampleKey" })).toEqual({
      geminiKey: "AIzaSyExampleKey",
      openRouterKey: "",
    });
    expect(resolveProviderKeys({ clientKey: "AIzaSyClientKey" })).toEqual({
      geminiKey: "AIzaSyClientKey",
      openRouterKey: "",
    });
  });

  it("gives every model attempt a strict timeout and an 18-second shared chain cap", () => {
    expect(MODEL_ATTEMPT_MS).toBe(8_000);
    expect(FIRST_TOKEN_MS).toBe(8_000);
    expect(RESPONSE_TIMEOUT_MS).toBe(45_000);
    expect(FAST_CHAIN_BUDGET_MS).toBe(18_000);
  });

  it("tries the current Gemini flash models first, then falls back to OpenRouter", async () => {
    expect(GEMINI_MODELS).toEqual(["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-3.6-flash"]);
    const urls: string[] = [];
    const impl = (async (url: unknown) => {
      urls.push(String(url));
      if (String(url).startsWith(GEMINI_API_BASE)) return new Response("busy", { status: 429 });
      return sse(["Gemini warmth 🤍"]);
    }) as typeof fetch;
    let text = "";
    const result = await streamWithBackup({
      ...base,
      apiKey: "sk-or-test",
      geminiApiKey: "AIzaTestKey123",
      fetchImpl: impl,
      onDelta: (d) => (text += d),
    });
    expect(result.model).toBe(FREE_MODELS[0]);
    expect(text).toBe("Gemini warmth 🤍");
    expect(urls[0]).toContain(`/${GEMINI_MODELS[0]}:`);
    expect(urls[urls.length - 1]).toBe(OPENROUTER_URL);
  });

  it("streams Gemini replies with x-goog-api-key, LOW thinking level and no penalties", async () => {
    expect(GEMINI_THINKING_LEVEL).toBe("LOW");
    expect(thinkingLevelFor("gemini-3.5-flash-lite")).toBe("LOW");
    expect(thinkingLevelFor("gemini-3.8-flash")).toBe("LOW");
    expect(thinkingLevelFor("gemini-3.6-flash")).toBe("LOW");
    expect(thinkingLevelFor("gemini-2.5-flash-lite")).toBeUndefined();
    const calls: { url: string; key: string | null; body: ReturnType<typeof toGeminiBody> }[] = [];
    const impl = (async (url: unknown, init?: RequestInit) => {
      calls.push({
        url: String(url),
        key: new Headers(init?.headers).get("x-goog-api-key"),
        body: JSON.parse(String(init?.body)) as ReturnType<typeof toGeminiBody>,
      });
      const body =
        `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: "Hey " }] } }] })}\n\n` +
        `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: "Abhiraj 🤍" }] } }] })}\n\n`;
      return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
    }) as typeof fetch;
    let text = "";
    const result = await streamWithBackup({
      ...base,
      apiKey: "",
      geminiApiKey: "AIzaTestKey123",
      messages: [
        { role: "system", content: "You are Pi." },
        { role: "user", content: "hi" },
      ],
      fetchImpl: impl,
      onDelta: (d) => (text += d),
    });
    expect(result.model).toBe(GEMINI_MODELS[0]);
    expect(calls[0]?.url).toBe(geminiUrl(GEMINI_MODELS[0]));
    expect(calls[0]?.url.startsWith(GEMINI_API_BASE)).toBe(true);
    expect(calls[0]?.key).toBe("AIzaTestKey123");
    expect(calls[0]?.body.systemInstruction?.parts[0]?.text).toBeTruthy();
    expect(calls[0]?.body.generationConfig.maxOutputTokens).toBe(3200);
    expect(calls[0]?.body.generationConfig.temperature).toBeUndefined();
    expect(calls[0]?.body.generationConfig.presencePenalty).toBeUndefined();
    expect(calls[0]?.body.generationConfig.frequencyPenalty).toBeUndefined();
    expect(calls[0]?.body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: "LOW", includeThoughts: false });
    expect(text).toBe("Hey Abhiraj 🤍");
  });

  it("falls back from Gemini to OpenRouter when Gemini fails", async () => {
    const urls: string[] = [];
    const impl = (async (url: unknown) => {
      urls.push(String(url));
      if (String(url).startsWith(GEMINI_API_BASE)) return new Response("busy", { status: 429 });
      return sse(["OpenRouter warm 🤍"]);
    }) as typeof fetch;
    let text = "";
    const result = await streamWithBackup({
      ...base,
      geminiApiKey: "AQ.testKey",
      fetchImpl: impl,
      onDelta: (d) => (text += d),
    });
    expect(result.model).toBe(FREE_MODELS[0]);
    expect(text).toBe("OpenRouter warm 🤍");
    expect(urls.some((url) => url.startsWith(GEMINI_API_BASE))).toBe(true);
    expect(urls.at(-1)).toBe(OPENROUTER_URL);
  });

  it("fails cleanly when no provider key is available", async () => {
    const impl = (async () => new Response("down", { status: 503 })) as typeof fetch;
    await expect(
      streamWithBackup({ ...base, apiKey: "", geminiApiKey: "", fetchImpl: impl, onDelta: () => {} }),
    ).rejects.toBeInstanceOf(OpenRouterError);
  });

  it("keeps only the last 6 messages and drops old cliché assistant turns from history", () => {
    const old = Array.from({ length: 8 }, (_, i) => [
      { role: "user", parts: [{ type: "text", text: `old user ${i}` }] },
      { role: "assistant", parts: [{ type: "text", text: `old reply ${i}` }] },
    ]).flat();
    const withCliché = [
      ...old,
      { role: "assistant", parts: [{ type: "text", text: "In the moonlit garden, she smiles... she says hello." }] },
      { role: "user", parts: [{ type: "text", text: "fresh start" }] },
    ];
    const clean = recentCleanHistory(withCliché, 6);
    expect(clean.length).toBeLessThanOrEqual(6);
    expect(clean.every((m) => m.role === "user" || !REPETITIVE_HISTORY_PATTERN.test(JSON.stringify(m.parts)))).toBe(true);
    expect(JSON.stringify(clean.at(-1)?.parts)).toContain("fresh start");
    expect(clean[0]?.role).toBe("user");
  });

  it("drops old assistant turns with canned filler and greeting loops from history", () => {
    const thread = [
      { role: "user", parts: [{ type: "text", text: "Do you think? How powerful the self belief is?" }] },
      { role: "assistant", parts: [{ type: "text", text: "Your heart is whispering something, and I'm all ears, my friend. 🤍" }] },
      { role: "user", parts: [{ type: "text", text: "Please tell me what you think of self belief." }] },
      { role: "assistant", parts: [{ type: "text", text: "How's your heart doing right now, Abhiraj? 🌸😊🤍 Tell me what's sitting on your mind today, I'm right here. 💕" }] },
      { role: "user", parts: [{ type: "text", text: "Start with a hugging embrace." }] },
      { role: "assistant", parts: [{ type: "text", text: "Yes, I know you. I know the quiet, heavy weight your heart carries." }] },
      { role: "user", parts: [{ type: "text", text: "fresh topic" }] },
    ];
    const clean = recentCleanHistory(thread, 10);
    expect(clean.map((m) => m.role)).toEqual(["user"]);
    expect(JSON.stringify(clean)).not.toMatch(/heart is whispering|heart doing right now|sitting on your mind|yes, i know you/i);
    expect(JSON.stringify(clean)).toContain("fresh topic");
  });

  it("drops saved lone \"I've got you, always.\" turns and old script greetings from history", () => {
    const thread = [
      { role: "user", parts: [{ type: "text", text: "Do you think i would find my yuki.. Do you believe fully?" }] },
      { role: "assistant", parts: [{ type: "text", text: "Right here, Abhiraj — sitting beside you like always. 🫂🌸" }] },
      { role: "user", parts: [{ type: "text", text: "Do you think i would find my yuki Do you believe fully?" }] },
      { role: "assistant", parts: [{ type: "text", text: "I've got you, always. 🧸👑✨🕊️" }] },
      { role: "user", parts: [{ type: "text", text: "fresh question" }] },
    ];
    const clean = recentCleanHistory(thread, 10);
    expect(clean.map((m) => m.role)).toEqual(["user"]);
    expect(JSON.stringify(clean)).not.toMatch(/I've got you, always|sitting beside you like always/i);
    expect(JSON.stringify(clean)).toContain("fresh question");
  });

  it("rejects technical-error and AI-disclaimer replies and falls through to the next model", async () => {
    const calls: string[] = [];
    const impl = (async (_url: unknown, init?: RequestInit) => {
      const model = JSON.parse(String(init?.body)).model as string;
      calls.push(model);
      if (model === FREE_MODELS[0]) {
        return sse(["I'm sorry, I'm having a technical issue right now. Please try again later."]);
      }
      if (model === FREE_MODELS[1]) {
        return sse(["As an AI language model, I can't help with that request."]);
      }
      return sse(["Hey love, my brother. 💕🫂☺️", "\n\n", "Full warm answer."]);
    }) as typeof fetch;
    const result = await completeWithBackup({ ...base, fetchImpl: impl, totalTimeoutMs: 5_000 });
    expect(isUnusableReply("I'm experiencing a technical issue.")).toBe(true);
    expect(isUnusableReply("As an AI, I cannot feel emotions.")).toBe(true);
    expect(isUnusableReply("Something broke on my end. Please try again later.")).toBe(true);
    expect(isUnusableReply("Hey love, my brother. 💕🫂☺️ Full warm answer about AI and history.")).toBe(false);
    expect(calls).toEqual([FREE_MODELS[0], FREE_MODELS[1], FREE_MODELS[2]]);
    expect(result.model).toBe(FREE_MODELS[2]);
    expect(result.text).toContain("Full warm answer.");
  });

  it("drops old technical-error and AI-disclaimer assistant turns from history", () => {
    const thread = [
      { role: "user", parts: [{ type: "text", text: "my question" }] },
      { role: "assistant", parts: [{ type: "text", text: "I'm sorry, I'm having a technical issue right now. Please try again later." }] },
      { role: "user", parts: [{ type: "text", text: "another question" }] },
      { role: "assistant", parts: [{ type: "text", text: "As an AI language model, I can't help with that request." }] },
      { role: "user", parts: [{ type: "text", text: "fresh topic" }] },
    ];
    const cleaned = stripFailedTurns(thread as WireMessage[]);
    expect(cleaned.every((m) => m.role === "user")).toBe(true);
    expect(JSON.stringify(cleaned)).not.toMatch(/technical issue|as an ai/i);
    expect(JSON.stringify(cleaned)).toContain("fresh topic");
    const clean = cleanThreadHistory(thread);
    expect(JSON.stringify(clean)).not.toMatch(/technical issue|as an ai/i);
  });

  it("rejects a canned one-line reply and falls through to the next model", async () => {
    const calls: string[] = [];
    const impl = (async (_url: unknown, init?: RequestInit) => {
      const model = JSON.parse(String(init?.body)).model as string;
      calls.push(model);
      if (model === FREE_MODELS[0]) return sse(["I've got you, always. 🧸👑✨🕊️"]);
      return sse(["Hey love, my brother. 💕🫂☺️", "\n\n", "Full warm answer."]);
    }) as typeof fetch;
    const result = await completeWithBackup({ ...base, fetchImpl: impl, totalTimeoutMs: 5_000 });
    expect(calls).toEqual([FREE_MODELS[0], FREE_MODELS[1]]);
    expect(result.model).toBe(FREE_MODELS[1]);
    expect(result.text).toContain("Full warm answer.");
  });

  it("drops old assistant turns with incomplete-thought scripts from history", () => {
    const thread = [
      { role: "user", parts: [{ type: "text", text: "Do you think? How powerful is self belief?" }] },
      { role: "assistant", parts: [{ type: "text", text: "It looks like your thought got caught right at the edge, brother. 🥺 Take a breath and tell me the rest of it." }] },
      { role: "user", parts: [{ type: "text", text: "What? Tell me about it." }] },
      { role: "assistant", parts: [{ type: "text", text: "It looks like your thought slipped out before you could finish typing, brother. 💕 Tell me what you were about to ask or explore right now." }] },
      { role: "user", parts: [{ type: "text", text: "fresh message" }] },
    ];
    const clean = recentCleanHistory(thread, 10);
    expect(clean.map((m) => m.role)).toEqual(["user"]);
    expect(JSON.stringify(clean)).not.toMatch(/caught right at the edge|slipped out|could finish typing|tell me the rest/i);
    expect(JSON.stringify(clean)).toContain("fresh message");
    expect(clean.at(-1)?.role).toBe("user");
  });

  it("maps chat messages and images into Gemini's request shape", () => {
    const body = toGeminiBody([
      { role: "system", content: "Be kind." },
      { role: "user", content: [{ type: "text", text: "What is this?" }, { type: "image_url", image_url: { url: "data:image/png;base64,AAA" } }] },
      { role: "assistant", content: "A photo." },
    ]);
    expect(body.systemInstruction?.parts[0]?.text).toBe("Be kind.");
    expect(body.contents[0]?.role).toBe("user");
    expect(body.contents[0]?.parts).toEqual([
      { text: "What is this?" },
      { inlineData: { mimeType: "image/png", data: "AAA" } },
    ]);
    expect(body.contents[1]?.role).toBe("model");
  });
});

describe("Pi prompt and history", () => {
  it("always starts with Pi's concise core system prompt", () => {
    const messages = toChatMessages(
      [{ role: "user", parts: [{ type: "text", text: "hello" }] }],
      buildSystemPrompt("normal", []),
    );
    expect(messages[0]?.role).toBe("system");
    expect(String(messages[0]?.content).startsWith(PI_CORE_PROMPT)).toBe(true);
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

  it("passes attached file previews and the newest photo to the model together", () => {
    const sent = toChatMessages(
      [
        {
          role: "user",
          parts: [
            {
              type: "data-attachment",
              data: { name: "notes.md", kind: "markdown", text: "# Study plan\nChapter 4", size: 20 },
            },
            { type: "file", mediaType: "image/jpeg", url: "data:image/jpeg;base64,AAA", filename: "photo.jpg" },
            { type: "text", text: "Read both please" },
          ],
        },
      ],
      "Be kind.",
    );
    const last = sent.at(-1);
    expect(Array.isArray(last?.content)).toBe(true);
    const json = JSON.stringify(last?.content);
    expect(json).toContain("notes.md");
    expect(json).toContain("Chapter 4");
    expect(json).toContain('"type":"image_url"');
  });

  it("uses a vision model first when a photo is attached, even if a text-only model is preferred", async () => {
    const { impl, calls } = mockFetch({ "google/gemma-4-31b-it:free": () => sse(["I see it 🌸"]) });
    await streamWithFallback({
      ...base,
      preferredModel: "z-ai/glm-5.3:free",
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: "What is this?" },
            { type: "image_url", image_url: { url: "data:image/jpeg;base64,AAA" } },
          ],
        },
      ],
      fetchImpl: impl,
    });
    expect(calls[0]).not.toBe("z-ai/glm-5.3:free");
    expect(canHandle(calls[0] ?? "", "image")).toBe(true);
    expect(calls).toContain("google/gemma-4-31b-it:free");
  });
});

describe("Pi media links", () => {
  it("finds shared music and video links", () => {
    expect(extractUrls("listen https://youtu.be/abc123 and https://open.spotify.com/track/xyz!")).toEqual([
      "https://youtu.be/abc123",
      "https://open.spotify.com/track/xyz",
    ]);
    expect(platformOf("https://youtu.be/abc123").name).toBe("YouTube");
    expect(platformOf("https://open.spotify.com/track/xyz").kind).toBe("music");
  });

  it("never opens private network addresses", () => {
    expect(extractUrls("http://localhost:3000 http://192.168.1.1/x http://10.0.0.2")).toEqual([]);
  });

  it("reads a page's title and description", () => {
    const meta = readMeta('<title>Song</title><meta property="og:title" content="Kesariya &amp; more"><meta name="description" content="Love song">');
    expect(meta["og:title"]).toBe("Kesariya & more");
    expect(meta["description"]).toBe("Love song");
  });
});

describe("Pi on-device storage", () => {
  it("opens in dark mode by default", () => {
    expect(DEFAULT_SETTINGS.theme).toBe("dark");
  });

  it("doesn't keep heavy audio/video data on the phone, but keeps photos", () => {
    const msgs = [
      {
        id: "1",
        role: "user",
        parts: [
          { type: "file", mediaType: "audio/wav", url: "data:audio/wav;base64,AAA", filename: "voice.ogg" },
          { type: "file", mediaType: "image/jpeg", url: "data:image/jpeg;base64,BBB" },
        ],
      },
    ] as PiUIMessage[];
    const [m] = stripHeavyMedia(msgs);
    const [audio, image] = m?.parts ?? [];
    expect(audio && audio.type === "file" ? audio.url : "x").toBe("");
    expect(image && image.type === "file" ? image.url : "").toBe("data:image/jpeg;base64,BBB");
  });
});

describe("Pi's heart", () => {
  it("keeps the core prompt concise under 1,800 chars and adds the mode note after it", () => {
    const prompt = buildSystemPrompt("normal", []);
    expect(prompt.startsWith(`${PI_CORE_PROMPT}\n\n`)).toBe(true);
    expect(prompt).toContain("Quick & Heartfelt");
    expect(prompt.length).toBeLessThanOrEqual(1_800);
  });

  it("adds the engineering brain only for code, debugging and architecture requests", () => {
    expect(wantsEngineeringBrain("Why does the Vercel build fail with a TypeScript error?")).toBe(true);
    expect(wantsEngineeringBrain("Please refactor this React component")).toBe(true);
    expect(wantsEngineeringBrain("Look at this file", ["ChatScreen.tsx"])).toBe(true);
    expect(wantsEngineeringBrain("I studied for my exam test today")).toBe(false);
    expect(wantsEngineeringBrain("I feel a little low tonight")).toBe(false);
    expect(buildSystemPrompt("thinking", [])).not.toContain(PI_ENGINEERING_BRAIN);
    const prompt = buildSystemPrompt("thinking", [], "", "", "", "", true);
    expect(prompt).toContain(PI_ENGINEERING_BRAIN);
    expect(prompt.startsWith(`${PI_CORE_PROMPT}\n\n`)).toBe(true);
  });
});

describe("Pi web search", () => {
  it("searches when Abhiraj explicitly asks to search, google, research or look something up", () => {
    expect(wantsSearch("Pi, search on google about Ladakh in winter")).toBe(true);
    expect(wantsSearch("bhai Ladakh ke baare me सर्च karo")).toBe(true);
    expect(wantsSearch("please research Dyrroth lore")).toBe(true);
    expect(wantsSearch("look up the history of Rome")).toBe(true);
    expect(wantsSearch("find online about snowfall in Ladakh")).toBe(true);
  });

  it("never searches without an explicit request, keeping stories and scenes clean", () => {
    expect(wantsSearch("what is the weather in Pune right now?")).toBe(false);
    expect(wantsSearch("latest news about ISRO")).toBe(false);
    expect(wantsSearch("explain photosynthesis for class 10")).toBe(false);
    expect(wantsSearch("when is the NEET exam in 2026?")).toBe(false);
    expect(wantsSearch("tell me a scene where Dyrroth fights his mother")).toBe(false);
  });

  it("studies any real-life person or fictional character automatically", () => {
    expect(wantsPersonStudy("Who is Virat Kohli?")).toBe(true);
    expect(wantsPersonStudy("Tell me about Dyrroth's personality")).toBe(true);
    expect(wantsPersonStudy("What kind of person is Ratan Tata?")).toBe(true);
    expect(wantsPersonStudy("तुझ्या आवडत्या व्यक्तीचे व्यक्तिमत्त्व कसे असेल?")).toBe(true);
    expect(wantsPersonStudy("how is your day today? I feel a bit low")).toBe(false);
    expect(wantsPersonStudy("tell me a scene where Dyrroth fights his mother")).toBe(false);
  });

  it("doesn't search for ordinary heart-to-heart messages", () => {
    expect(wantsSearch("how is your day today? I feel a bit low")).toBe(false);
  });

  it("turns a chatty request into a clean query", () => {
    const q = searchQuery("Hey Pi, can you search on google about Ladakh in winter please? ❄️");
    expect(q).toBe("Ladakh in winter");
    expect(searchQuery("Who is Dyrroth in Mobile Legends lore?")).toBe("Dyrroth in Mobile Legends lore");
    expect(searchQuery("Please research of this again about buer the demon")).toBe("Buer demon Ars Goetia");
    expect(searchQuery("Hey Pi, please tell me the full history of the ancient city of Rome in Italy").split(" ").length).toBeLessThanOrEqual(5);
  });

  it("never searches filler phrases and strips spoken noise from the query", () => {
    expect(buildSearchQuery("You don't need to")).toBe("");
    expect(buildSearchQuery("You don't need to search")).toBe("");
    expect(buildSearchQuery("You don't need to search about Lisa")).toBe("Lisa");
    expect(buildSearchQuery("I was just wondering, honestly, can you search about Ladakh in winter please?")).toBe("Ladakh in winter");
  });

  it("resolves pronouns from recent conversation messages so research locks the exact subject", () => {
    expect(resolvePronouns("search about her", ["I was listening to Lisa's songs all evening"])).toContain("Lisa");
    expect(buildSearchQuery("You don't need to search about her", ["I was listening to Lisa's songs all evening"])).toBe("Lisa");
    expect(buildSearchQuery("Who is she?", ["Lisa is a wonderful singer and a calm soul"])).toBe("Lisa");
    expect(buildSearchQuery("search about him", ["I love Virat Kohli"])).toBe("Virat Kohli");
    expect(buildSearchQuery("tell me about them", ["Dyrroth in Mobile Legends"])).toBe("Dyrroth Mobile Legends");
    // A bare unresolved pronoun is never searched.
    expect(buildSearchQuery("search about her")).toBe("");
  });

  it("uses the resolved subject when researching a pronoun follow-up", async () => {
    const seen: string[] = [];
    const fetchImpl = (async (url: unknown) => {
      seen.push(String(url));
      return Response.json({});
    }) as typeof fetch;
    const out = await webSearch("who is she?", { fetchImpl, recent: ["Lisa is a singer"] });
    expect(out.query).toBe("Lisa");
    expect(seen.some((u) => u.includes("Lisa") || decodeURIComponent(u).includes("Lisa"))).toBe(true);
    const filler = await webSearch("You don't need to", { fetchImpl, recent: ["Lisa is a singer"] });
    expect(filler).toEqual({ query: "", results: [], brief: "" });
  });

  it("turns Marathi and Hinglish voice typing into a clean English query", () => {
    expect(searchQuery("डायरोथ चा डायलॉग सांग")).toBe("Dyrroth Mobile Legends Bang Bang");
    expect(searchQuery("bhai Dyrroth ke bare me batao")).toBe("Dyrroth Mobile Legends Bang Bang");
    expect(searchQuery("ताज्या बातमी सांगा")).toBe("latest news");
    expect(searchQuery("Havaman kase aahe")).toBe("weather");
  });

  it("fetches Wikipedia Search API and Summary API facts", async () => {
    const urls: string[] = [];
    const fetchImpl = (async (url: unknown) => {
      const u = String(url);
      urls.push(u);
      if (u.includes("list=search")) {
        expect(u).toContain("origin=*");
        expect(u).toContain("format=json");
        return Response.json({ query: { search: [{ title: "Mobile Legends: Bang Bang" }] } });
      }
      if (u.includes("/api/rest_v1/page/summary/")) {
        return Response.json({
          extract: "Mobile Legends: Bang Bang is a multiplayer online battle arena game.",
          content_urls: { desktop: { page: "https://en.wikipedia.org/wiki/Mobile_Legends:_Bang_Bang" } },
        });
      }
      return Response.json({});
    }) as typeof fetch;
    const out = await webSearch("Dyrroth in Mobile Legends lore", { fetchImpl });
    expect(urls.some((u) => u.includes("list=search"))).toBe(true);
    expect(urls.some((u) => u.includes("/api/rest_v1/page/summary/Mobile_Legends"))).toBe(true);
    expect(out.results[0]?.source).toBe("Wikipedia");
    expect(out.results[0]?.snippet).toContain("multiplayer online battle arena");
    expect(out.results[0]?.url).toBe("https://en.wikipedia.org/wiki/Mobile_Legends:_Bang_Bang");
  });

  it("discards Google sorry/captcha pages and falls back to clean Bing-via-Jina results", async () => {
    const target = "https://mobile-legends.fandom.com/wiki/Dyrroth";
    const bingWrapped = `https://www.bing.com/ck/a?!&&p=abc&u=a1${btoa(target).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}&ntb=1`;
    expect(resolveResultUrl(bingWrapped)).toBe(target);
    const fetchImpl = (async (url: unknown) => {
      const u = String(url);
      if (u === jinaReaderUrl(googleResearchUrl("Dyrroth in Mobile Legends lore"))) {
        return new Response(
          "Title: https://www.google.com/search?q=Dyrroth\nURL Source: https://www.google.com/search?q=Dyrroth\nFinal URL: https://www.google.com/sorry/index?continue=x\nWarning: Target URL returned error 429: Too Many Requests\nMarkdown Content:\nOur systems have detected unusual traffic. Please verify you are a human.",
          { status: 200 },
        );
      }
      if (u === jinaReaderUrl(bingSearchUrl("Dyrroth in Mobile Legends lore"))) {
        return new Response(
          `Title: Dyrroth lore - Bing\nMarkdown Content:\n1. [fandom.com https://mobile-legends.fandom.com › wiki › Dyrroth](${bingWrapped})\n## [**Dyrroth** | Mobile Legends Wiki](${bingWrapped})\n\nDyrroth, the Prince of the Abyss, was once the Prince of Light.\n`,
          { status: 200 },
        );
      }
      return Response.json({});
    }) as typeof fetch;
    const out = await webSearch("Who is Dyrroth in Mobile Legends lore?", { fetchImpl });
    expect(out.results[0]?.url).toBe(target);
    expect(out.results[0]?.source).toBe("mobile-legends.fandom.com");
    expect(out.results[0]?.snippet).toContain("Prince of the Abyss");
    expect(out.results.every((r) => !/sorry|unusual traffic/i.test(`${r.title} ${r.snippet}`))).toBe(true);
  });

  it("injects live search results into both the system prompt and the user message", () => {
    const outcome = {
      query: "Dyrroth in Mobile Legends lore",
      results: [
        {
          title: "Dyrroth | Mobile Legends Wiki",
          url: "https://mobile-legends.fandom.com/wiki/Dyrroth",
          snippet: "Dyrroth, the Prince of the Abyss, was once the Prince of Light.",
          source: "mobile-legends.fandom.com",
        },
      ],
    };
    const note = searchNote(outcome);
    const system = buildSystemPrompt("normal", [], "", liveSearchContext(outcome));
    expect(note).toContain("[LIVE WEB SEARCH RESULTS]");
    expect(note).toContain("https://mobile-legends.fandom.com/wiki/Dyrroth");
    expect(note).toContain("Prince of the Abyss");
    expect(system).toContain("[LIVE WEB SEARCH RESULTS]");
    expect(system).toContain("Prince of the Abyss");
    const chat = toChatMessages(
      [{ role: "user", parts: [{ type: "text", text: "Who is Dyrroth in Mobile Legends lore?" }] }],
      system,
      { notes: [note], videoUrls: [] },
    );
    expect(String(chat[1]?.content)).toContain("[LIVE WEB SEARCH RESULTS]");
    expect(String(chat[1]?.content)).toContain("Prince of the Abyss");
  });

  it("uses full web search through the connection and adds Wikipedia", async () => {
    const seen: string[] = [];
    const fetchImpl = (async (url: unknown, init?: RequestInit) => {
      const u = String(url);
      seen.push(u);
      if (u.includes("connector-gateway.lovable.dev/firecrawl/v2/search")) {
        const headers = new Headers(init?.headers);
        expect(headers.get("X-Connection-Api-Key")).toBe("lovc_test");
        expect(headers.get("Authorization")).toBe("Bearer lovable_test");
        return Response.json({ data: { web: [{ url: "https://www.ladakh.travel/winter", title: "Ladakh in winter", description: "Snow and -20C nights" }] } });
      }
      if (u.includes("list=search")) {
        return Response.json({ query: { search: [{ title: "Ladakh" }] } });
      }
      if (u.includes("/api/rest_v1/page/summary/")) {
        return Response.json({
          extract: "Ladakh is a cold desert.",
          content_urls: { desktop: { page: "https://en.wikipedia.org/wiki/Ladakh" } },
        });
      }
      return Response.json({});
    }) as typeof fetch;
    const out = await webSearch("search Ladakh in winter", { fetchImpl, firecrawl: { apiKey: "lovc_test", lovableKey: "lovable_test" } });
    expect(out.results.map((r) => r.url)).toEqual(["https://en.wikipedia.org/wiki/Ladakh", "https://www.ladakh.travel/winter"]);
    expect(searchNote(out)).toContain("Snow and -20C nights");
  });

  it("keeps the plain free model name and uses only the native web plugin when search is on", async () => {
    const bodies: Record<string, unknown>[] = [];
    const impl = (async (_url: unknown, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      return sse(["Live answer 🌐"]);
    }) as typeof fetch;
    let text = "";
    await streamWithFallback({ ...base, search: true, fetchImpl: impl, onDelta: (d) => (text += d) });
    expect(bodies[0]?.["model"]).toBe(FREE_MODELS[0]);
    expect(String(bodies[0]?.["model"])).not.toContain(":online");
    expect(bodies[0]?.["plugins"]).toEqual([{ id: "web", max_results: 3 }]);
    expect(text).toBe("Live answer 🌐");
  });

  it("builds a one-tap Google Search link for the query", () => {
    expect(googleSearchUrl("Ladakh in winter")).toBe("https://www.google.com/search?q=Ladakh%20in%20winter");
  });

  it("reads direct Google Search results and clean webpage text through the zero-key Jina reader", async () => {
    const urls: string[] = [];
    const fetchImpl = (async (url: unknown) => {
      const u = String(url);
      urls.push(u);
      if (u.startsWith("https://r.jina.ai/")) {
        if (u.includes("google.com/search")) {
          return new Response(
            "[Ladakh Winter Guide](https://www.ladakh.travel/winter)\nSnow and -20C nights in Ladakh.\n\n[Ladakh Wiki](https://en.wikipedia.org/wiki/Ladakh)\nA cold desert.\n",
            { status: 200 },
          );
        }
        if (u.includes("ladakh.travel")) {
          return new Response("# Ladakh in winter\n\nLadakh is a cold desert with snow and frozen rivers in winter.", { status: 200 });
        }
        return new Response("", { status: 503 });
      }
      return Response.json({});
    }) as typeof fetch;
    const out = await webSearch("Ladakh in winter", { fetchImpl });
    expect(urls).toContain(jinaReaderUrl(googleResearchUrl("Ladakh in winter")));
    expect(out.results[0]?.url).toBe("https://www.ladakh.travel/winter");
    expect(out.results[0]?.source).toBe("ladakh.travel");
    expect(out.results[0]?.snippet).toContain("frozen rivers");
    expect(out.results[1]?.url).toBe("https://en.wikipedia.org/wiki/Ladakh");
    expect(searchNote(out)).toContain("Ladakh in winter");
  });

  it("collects Google, Google News, Wikipedia and Fandom and filters Spanish spam", async () => {
    const urls: string[] = [];
    const fetchImpl = (async (url: unknown) => {
      const u = String(url);
      urls.push(u);
      if (u.includes("google.com/search")) {
        return new Response(
          "Markdown Content:\n[Spanish Spam](https://spam.example/es)\nDyrroth es el mejor personaje español, descargar gratis juegos para todos los jugadores.\n\n[English Lore](https://guide.example/dyrroth)\nDyrroth is the Prince of the Abyss and was once the Prince of Light in Mobile Legends.\n",
          { status: 200 },
        );
      }
      if (u.includes("news.google.com/rss/search")) {
        return new Response(
          `<rss><channel><item><title>Dyrroth new skin announced</title><link>https://news.google.com/rss/articles/dyrroth</link><description>Dyrroth returns in a new Mobile Legends event.</description></item></channel></rss>`,
          { status: 200 },
        );
      }
      if (u.includes("en.wikipedia.org/w/api.php") && u.includes("list=search")) return Response.json({});
      if (u.includes("mobile-legends.fandom.com/api.php") && u.includes("list=search")) {
        return Response.json({ query: { search: [{ title: "Dyrroth" }] } });
      }
      if (u.includes("mobile-legends.fandom.com/api.php") && u.includes("action=parse")) {
        return Response.json({
          parse: {
            title: "Dyrroth",
            wikitext: { "*": "== Story ==\n'''Dyrroth''' is the Prince of the Abyss, once the prince of the Moniyan Empire. He wields the power of darkness." },
          },
        });
      }
      return Response.json({});
    }) as typeof fetch;

    const out = await webSearch("डायरोथ चा डायलॉग सांग", { fetchImpl });
    expect(out.query).toBe("Dyrroth Mobile Legends Bang Bang");
    expect(urls.some((u) => u.includes("google.com/search") && u.includes("hl=en&gl=in"))).toBe(true);
    expect(urls.some((u) => u.includes("news.google.com/rss/search") && u.includes("hl=en-IN&gl=IN&ceid=IN:en"))).toBe(true);
    expect(urls.some((u) => u.includes("mobile-legends.fandom.com/api.php"))).toBe(true);

    const fandomResult = out.results.find((r) => r.source === "mobile-legends.fandom.com");
    expect(fandomResult?.snippet).toContain("Prince of the Abyss");
    expect(fandomResult?.snippet).not.toContain("==");
    expect(out.results.every((r) => !/español|es el mejor|descargar gratis/i.test(`${r.title} ${r.snippet}`))).toBe(true);
    expect(out.results.some((r) => r.url === "https://guide.example/dyrroth")).toBe(true);
    expect(out.results.some((r) => r.source === "Google News")).toBe(true);
    expect(out.brief).toContain("Prince of the Abyss");
    expect(searchNote(out)).toContain("Synthesized summary");
    expect(liveSearchContext(out)).toContain("Synthesized summary");
  });

  it("remembers earlier live research for follow-up messages", () => {
    const memory = rememberedResearch([
      {
        parts: [
          {
            type: "data-sources",
            data: {
              query: "Dyrroth Mobile Legends Bang Bang",
              brief: "Dyrroth is the Prince of the Abyss and once the Prince of Light.",
              results: [
                { title: "Dyrroth | Fandom", url: "https://mobile-legends.fandom.com/wiki/Dyrroth", source: "mobile-legends.fandom.com" },
              ],
            },
          },
        ],
      },
      { parts: [{ type: "text", text: "Tell me more about his second skill" }] },
    ]);
    expect(memory).toContain("RESEARCH MEMORY FROM EARLIER IN THIS CONVERSATION");
    expect(memory).toContain("Prince of the Abyss");
    expect(buildSystemPrompt("normal", [], "", memory)).toContain("Prince of the Abyss");
    expect(rememberedResearch([{ parts: [{ type: "text", text: "hello" }] }])).toBe("");
  });

  it("uses clean Google News RSS as a zero-key fallback", async () => {
    const fetchImpl = (async (url: unknown) => {
      if (String(url).includes("news.google.com/rss/search")) {
        return new Response(
          `<rss><channel><item><title>ISRO launches new mission</title><link>https://news.google.com/rss/articles/abc</link><description>&lt;a href="https://example.com"&gt;ISRO&lt;/a&gt; launched today.</description></item></channel></rss>`,
          { status: 200 },
        );
      }
      return Response.json({});
    }) as typeof fetch;
    const out = await webSearch("ISRO news", { fetchImpl });
    expect(out.results[0]?.source).toBe("Google News");
    expect(out.results[0]?.title).toBe("ISRO launches new mission");
    expect(out.results[0]?.snippet).toBe("ISRO launched today.");
  });

  it("strictly discards raw HTML from search results and chat replies", async () => {
    expect(stripRawHtml("<!doctype html><html><body>Hello</body></html>")).toBe("");
    expect(stripRawHtml("Hello Abhiraj 🤍\n\n<!doctype html><html><body>Oops</body></html>")).toBe("Hello Abhiraj 🤍");
    expect(stripRawHtml("Warm reply from Pi 🌿")).toBe("Warm reply from Pi 🌿");
    expect(cleanReplyText("Check https://example.com/page for more.")).toBe("Check for more.");
    expect(cleanReplyText("Read [the guide](https://example.com/guide) and [https://x.com](https://x.com).")).toBe("Read the guide and.");
    expect(cleanReplyText("Warm reply from Pi 🌿")).toBe("Warm reply from Pi 🌿");
    const fetchImpl = (async (url: unknown) => {
      if (String(url).startsWith("https://r.jina.ai/")) {
        return new Response("<!doctype html><html><body>Google blocked us</body></html>", { status: 200 });
      }
      return Response.json({});
    }) as typeof fetch;
    const out = await webSearch("Ladakh in winter", { fetchImpl });
    expect(out.results).toEqual([]);
  });

  it("asks Abhiraj honestly to turn on Google Search when research is needed with the toggle off", () => {
    const note = searchOffNote("Ladakh in winter");
    expect(note).toContain("🌐 Google Search");
    expect(note).toContain("Never");
    expect(buildSystemPrompt("normal", [])).toContain("Google Search");
    expect(PI_SEARCH_GUIDANCE).toContain("🌐 Turn On Google Search & Research");
  });

  it("still finds something for free when the full search is unavailable", async () => {
    const fetchImpl = (async (url: unknown) => {
      const u = String(url);
      if (u.includes("list=search")) return Response.json({ query: { search: [{ title: "Ladakh" }] } });
      if (u.includes("/api/rest_v1/page/summary/")) {
        return Response.json({
          extract: "Ladakh is a cold desert.",
          description: "Cold desert.",
          content_urls: { desktop: { page: "https://en.wikipedia.org/wiki/Ladakh" } },
        });
      }
      return new Response("down", { status: 503 });
    }) as typeof fetch;
    const out = await webSearch("google Ladakh", { fetchImpl, firecrawl: { apiKey: "lovc_test", lovableKey: "x" } });
    expect(out.results).toHaveLength(1);
    expect(out.results[0]?.source).toBe("Wikipedia");
  });
});

describe("Pi's long, soft replies", () => {
  it("preserves the requested 3200-token output budget and rich human temperature", async () => {
    let sent: { max_tokens?: number; temperature?: number; presence_penalty?: number; frequency_penalty?: number } = {};
    const impl = (async (_url: unknown, init?: RequestInit) => {
      sent = JSON.parse(String(init?.body));
      return sse(["Hey Abhiraj 💖"]);
    }) as typeof fetch;
    await streamWithFallback({ ...base, fetchImpl: impl, onDelta: () => {} });
    expect(sent.max_tokens).toBe(3200);
    expect(sent.temperature).toBe(0.85);
    expect(sent.presence_penalty).toBe(0.7);
    expect(sent.frequency_penalty).toBe(0.6);
  });

  it("reads replies aloud without the emojis or markdown symbols", () => {
    expect(speakableText("**Yes**, it's coming 💖✨🫶🏽\n\nI'm proud of you 🧸")).toBe("Yes, it's coming\nI'm proud of you");
  });

  it("uses a Hindi/Marathi voice for Devanagari replies", () => {
    expect(speechLang("तू खूप छान आहेस 🤍")).toBe("hi-IN");
    expect(speechLang("You are doing great")).toBe("en-IN");
  });
});

describe("URI safety on chat send", () => {
  // An emoji cut in half by a slice leaves a lone surrogate that makes encodeURIComponent throw.
  const loneSurrogate = "hello 🥺 world".slice(0, 7);

  it("never throws on broken text in map, search and location helpers", () => {
    expect(hasLoneSurrogate(loneSurrogate)).toBe(true);
    expect(() => googleMapsSearchUrl(`near ${loneSurrogate}`)).not.toThrow();
    expect(googleMapsSearchUrl(`near ${loneSurrogate}`)).toContain("near%20");
    expect(() => googleSearchUrl(`who ${loneSurrogate}`)).not.toThrow();
    expect(() => googleResearchUrl(`who ${loneSurrogate}`)).not.toThrow();
    expect(() => googleNewsSearchUrl(loneSurrogate)).not.toThrow();
    expect(() => bingSearchUrl(loneSurrogate)).not.toThrow();
    expect(safeDecodeURIComponent("%E0%A4%A")).toBe("%E0%A4%A");
    expect(hasLoneSurrogate(stripLoneSurrogates(`ab${loneSurrogate}cd`))).toBe(false);
  });

  it("slices emoji safely in placeSearchQuery, client trimming and location headers", () => {
    const query = placeSearchQuery(`near ${"a".repeat(118)}🥺`);
    expect(hasLoneSurrogate(query)).toBe(false);
    expect(() => googleMapsSearchUrl(query)).not.toThrow();
    const header = locationFromHeaders(
      new Headers({
        "x-vercel-ip-latitude": "18.9",
        "x-vercel-ip-longitude": "73.9",
        "x-vercel-ip-city": "%E0%A4%A",
      }),
    );
    expect(header?.latitude).toBe(18.9);
    expect(hasLoneSurrogate(sliceSafe("abc🥺def", 4))).toBe(false);
    expect(hasLoneSurrogate(sliceSafe("abc🥺def", 5))).toBe(false);
  });

  it("strips expired blob: and malformed image URLs from history and requests", () => {
    const messages: WireMessage[] = [
      {
        role: "user",
        parts: [
          { type: "text", text: "old" },
          { type: "file", mediaType: "image/jpeg", filename: "old.jpg", url: "blob:https://example.com/dead" },
        ],
      },
      { role: "assistant", parts: [{ type: "text", text: "reply" }] },
      {
        role: "user",
        parts: [
          { type: "text", text: `new ${loneSurrogate}` },
          { type: "file", mediaType: "image/jpeg", filename: "new.jpg", url: "data:image/jpeg;base64,AAA" },
          { type: "file", mediaType: "image/png", filename: "bad.png", url: "data:image/png;base64,@@@" },
        ],
      },
    ];
    const clean = cleanThreadHistory(messages);
    expect(JSON.stringify(clean)).not.toContain("blob:");
    expect(JSON.stringify(clean)).not.toContain("@@@");
    const cleanText = clean.at(-1)?.parts.map((p) => String(p["text"] ?? "")).join("") ?? "";
    expect(hasLoneSurrogate(cleanText)).toBe(false);

    expect(sanitizeMediaUrl("blob:https://example.com/dead", "image")).toBeNull();
    expect(sanitizeMediaUrl("data:image/png;base64,@@@", "image")).toBeNull();
    expect(sanitizeMediaUrl("data:text/html;base64,AAAA", "image")).toBeNull();
    expect(sanitizeMediaUrl("javascript:alert(1)", "image")).toBeNull();
    expect(sanitizeMediaUrl("data:image/jpeg;base64,AAA", "image")).toBe("data:image/jpeg;base64,AAA");

    const chat = toChatMessages(clean, "sys");
    const last = chat.at(-1);
    const parts = Array.isArray(last?.content) ? last.content : [];
    expect(parts.some((p) => p.type === "image_url" && p.image_url.url === "data:image/jpeg;base64,AAA")).toBe(true);
    expect(JSON.stringify(chat)).not.toContain("@@@");

    // A latest message with only an expired blob: image still sends its text cleanly.
    const plain = toChatMessages(
      [
        {
          role: "user",
          parts: [
            { type: "text", text: "hi" },
            { type: "file", mediaType: "image/jpeg", filename: "x.jpg", url: "blob:https://example.com/dead" },
          ],
        },
      ],
      "sys",
    );
    const plainContent = String(plain.at(-1)?.content ?? "");
    expect(plainContent).toContain("hi");
    expect(plainContent).not.toContain("blob:");
  });

  it("drops invalid style and memory image references safely", () => {
    const base = [{ role: "user" as const, content: "hello" }];
    expect(withStyleReferences(base, ["blob:https://example.com/x", "data:image/jpeg;base64,AAA"])[0]?.content).not.toBe("hello");
    expect(withMemoryImages(base, ["blob:https://example.com/x"])).toEqual(base);
    expect(withMemoryImages(base, ["data:image/png;base64,@@@"])).toEqual(base);
  });
});
