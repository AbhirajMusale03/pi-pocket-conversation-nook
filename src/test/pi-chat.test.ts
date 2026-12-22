import { describe, expect, it } from "vitest";

import { toChatMessages, trimForRequest, type WireMessage } from "@/lib/pi/convert";
import { extractUrls, platformOf, readMeta } from "@/lib/pi/links";
import { adaptForModel, BACKUP_MODELS, canHandle, FREE_MODELS, modelOrder, OPENROUTER_URL, OpenRouterError, POLLINATIONS_MODEL, POLLINATIONS_SEARCH_MODELS, POLLINATIONS_URL, streamWithBackup, streamWithFallback } from "@/lib/pi/openrouter";
import { DEFAULT_SETTINGS, stripHeavyMedia } from "@/lib/pi/storage";
import type { PiUIMessage } from "@/lib/pi/types";
import { buildSystemPrompt, PI_HEART, PI_SEARCH_GUIDANCE, PI_SYSTEM_PROMPT } from "@/lib/pi/prompt";
import { googleSearchUrl, jinaReaderUrl, searchNote, searchOffNote, searchQuery, stripRawHtml, wantsSearch, webSearch } from "@/lib/pi/search";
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
  it("uses the requested fast models before the remaining free fallbacks", () => {
    expect(FREE_MODELS).toEqual([
      "google/gemini-2.0-flash-exp:free",
      "google/gemma-3-27b-it:free",
      "openrouter/free",
      "meta-llama/llama-3.3-70b-instruct:free",
      "openai/gpt-oss-120b:free",
      "nousresearch/hermes-3-llama-3.1-405b:free",
      "deepseek/deepseek-chat-v3-0324:free",
    ]);
    expect(modelOrder(false)).toEqual([...FREE_MODELS, ...BACKUP_MODELS]);
  });

  it("falls back to the next model when the first one is rate limited", async () => {
    const { impl, calls } = mockFetch({
      "google/gemma-3-27b-it:free": () => sse(["Hey ", "Abhiraj 🤍"]),
    });
    let text = "";
    const result = await streamWithFallback({ ...base, fetchImpl: impl, onDelta: (d) => (text += d) });
    expect(result.model).toBe("google/gemma-3-27b-it:free");
    expect(calls).toEqual(["google/gemini-2.0-flash-exp:free", "google/gemma-3-27b-it:free"]);
    expect(text).toBe("Hey Abhiraj 🤍");
  });

  it("treats an empty reply as a failure and tries the next model", async () => {
    const { impl, calls } = mockFetch({
      "google/gemini-2.0-flash-exp:free": () => sse([]),
      "google/gemma-3-27b-it:free": () => sse([]),
      "openrouter/free": () => sse([]),
      "meta-llama/llama-3.3-70b-instruct:free": () => sse(["I'm here 🌿"]),
    });
    let text = "";
    await streamWithFallback({ ...base, fetchImpl: impl, onDelta: (d) => (text += d) });
    expect(calls).toHaveLength(4);
    expect(text).toBe("I'm here 🌿");
  });

  it("makes exactly one extra pass when every model is busy, then reports it", async () => {
    const { impl, calls } = mockFetch({});
    await expect(streamWithFallback({ ...base, fetchImpl: impl, onDelta: () => {} })).rejects.toBeInstanceOf(
      OpenRouterError,
    );
    expect(calls).toHaveLength(modelOrder(false).length * 2);
  });

  it("stops immediately when the key is rejected", async () => {
    const { impl, calls } = mockFetch({ "google/gemini-2.0-flash-exp:free": () => new Response("no", { status: 401 }) });
    await expect(streamWithFallback({ ...base, fetchImpl: impl, onDelta: () => {} })).rejects.toMatchObject({
      status: 401,
    });
    expect(calls).toEqual(["google/gemini-2.0-flash-exp:free"]);
  });

  it("never sends the static pause reply when a key is saved", async () => {
    const impl = (async (url: unknown) =>
      String(url) === OPENROUTER_URL ? new Response("busy", { status: 429 }) : new Response("down", { status: 503 })) as typeof fetch;
    let text = "";
    await expect(streamWithBackup({ ...base, fetchImpl: impl, onDelta: (d) => (text += d) })).rejects.toMatchObject({ status: 429 });
    expect(text).toBe("");
  });

  it("uses key-free Pollinations after every OpenRouter model is busy", async () => {
    const urls: string[] = [];
    const impl = (async (url: unknown, init?: RequestInit) => {
      urls.push(String(url));
      if (String(url) === POLLINATIONS_URL) {
        expect(new Headers(init?.headers).get("Authorization")).toBeNull();
        const body = JSON.parse(String(init?.body));
        expect(body.messages).toEqual(base.messages);
        expect(typeof body.seed).toBe("number");
        return sse(["I'm still here 🤍"]);
      }
      return new Response("busy", { status: 429 });
    }) as typeof fetch;
    let text = "";
    const result = await streamWithBackup({ ...base, fetchImpl: impl, onDelta: (d) => (text += d) });
    expect(result).toEqual({ model: POLLINATIONS_MODEL });
    expect(urls.filter((url) => url === OPENROUTER_URL)).toHaveLength(modelOrder(false).length * 2);
    expect(urls.at(-1)).toBe(POLLINATIONS_URL);
    expect(text).toBe("I'm still here 🤍");
  });

  it("uses Pollinations when OpenRouter rejects the key", async () => {
    const urls: string[] = [];
    const impl = (async (url: unknown) => {
      urls.push(String(url));
      return String(url) === OPENROUTER_URL ? new Response("rejected", { status: 401 }) : sse(["Warm backup 🌿"]);
    }) as typeof fetch;
    let text = "";
    await streamWithBackup({ ...base, fetchImpl: impl, onDelta: (d) => (text += d) });
    expect(urls).toEqual([OPENROUTER_URL, POLLINATIONS_URL]);
    expect(text).toBe("Warm backup 🌿");
  });

  it("uses Pollinations directly when no OpenRouter key exists", async () => {
    const urls: string[] = [];
    const impl = (async (url: unknown) => {
      urls.push(String(url));
      return sse(["Hello Abhiraj 💖"]);
    }) as typeof fetch;
    await streamWithBackup({ ...base, apiKey: "", fetchImpl: impl, onDelta: () => {} });
    expect(urls).toEqual([POLLINATIONS_URL]);
  });

  it("never replays a partial OpenRouter reply through Pollinations", async () => {
    let backupCalls = 0;
    const impl = (async (url: unknown) => {
      if (String(url) === POLLINATIONS_URL) {
        backupCalls += 1;
        return sse(["Duplicate"]);
      }
      return new Response('data: {"choices":[{"delta":{"content":"Keep this"}}]}\n\ndata: {"error":{"message":"broken","code":502}}\n\n');
    }) as typeof fetch;
    let text = "";
    await expect(streamWithBackup({ ...base, fetchImpl: impl, onDelta: (d) => (text += d) })).rejects.toMatchObject({ partial: true });
    expect(text).toBe("Keep this");
    expect(backupCalls).toBe(0);
  });

  it("sends photos to a model that can see them first", () => {
    const order = modelOrder(["image"]);
    expect(canHandle(order[0] ?? "", "image")).toBe(true);
    expect(order.filter(model => !canHandle(model, 'image'))).toEqual(FREE_MODELS.filter(model => !canHandle(model, 'image')));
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
  it("keeps the exact soul prompt first and adds the dream-believing heart after it", () => {
    const prompt = buildSystemPrompt("normal", []);
    expect(prompt.startsWith(`${PI_SYSTEM_PROMPT}\n\n${PI_HEART}`)).toBe(true);
  });
});

describe("Pi web search", () => {
  it("searches when Abhiraj asks to search or google something", () => {
    expect(wantsSearch("Pi, search on google about Ladakh in winter")).toBe(true);
    expect(wantsSearch("bhai Ladakh ke baare me सर्च karo")).toBe(true);
  });

  it("automatically searches for live facts, current events and study topics", () => {
    expect(wantsSearch("what is the weather in Pune right now?")).toBe(true);
    expect(wantsSearch("latest news about ISRO")).toBe(true);
    expect(wantsSearch("explain photosynthesis for class 10")).toBe(true);
    expect(wantsSearch("when is the NEET exam in 2026?")).toBe(true);
  });

  it("doesn't search for ordinary heart-to-heart messages", () => {
    expect(wantsSearch("how is your day today? I feel a bit low")).toBe(false);
  });

  it("turns a chatty request into a clean query", () => {
    const q = searchQuery("Hey Pi, can you search on google about Ladakh in winter please? ❄️");
    expect(q).toBe("Ladakh in winter");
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
      if (u.includes("wikipedia.org")) {
        return Response.json({ query: { pages: { "1": { title: "Ladakh", extract: "Ladakh is a cold desert.", fullurl: "https://en.wikipedia.org/wiki/Ladakh", index: 1 } } } });
      }
      return Response.json({});
    }) as typeof fetch;
    const out = await webSearch("search Ladakh in winter", { fetchImpl, firecrawl: { apiKey: "lovc_test", lovableKey: "lovable_test" } });
    expect(out.results.map((r) => r.url)).toEqual(["https://www.ladakh.travel/winter", "https://en.wikipedia.org/wiki/Ladakh"]);
    expect(searchNote(out)).toContain("Snow and -20C nights");
  });

  it("never uses :online or paid web plugins on OpenRouter, even when search is on", async () => {
    const bodies: Record<string, unknown>[] = [];
    const impl = (async (_url: unknown, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      return sse(["Live answer 🌐"]);
    }) as typeof fetch;
    let text = "";
    await streamWithFallback({ ...base, search: true, fetchImpl: impl, onDelta: (d) => (text += d) });
    expect(bodies[0]?.["model"]).toBe("google/gemini-2.0-flash-exp:free");
    expect(String(bodies[0]?.["model"])).not.toContain(":online");
    expect(bodies[0]?.["plugins"]).toBeUndefined();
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
    expect(urls).toContain(jinaReaderUrl(googleSearchUrl("Ladakh in winter")));
    expect(out.results[0]?.url).toBe("https://www.ladakh.travel/winter");
    expect(out.results[0]?.source).toBe("ladakh.travel");
    expect(out.results[0]?.snippet).toContain("frozen rivers");
    expect(out.results[1]?.url).toBe("https://en.wikipedia.org/wiki/Ladakh");
    expect(searchNote(out)).toContain("Ladakh in winter");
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
    expect(buildSystemPrompt("normal", [])).toContain(PI_SEARCH_GUIDANCE);
    expect(PI_SEARCH_GUIDANCE).toContain("🌐 Turn On Google Search & Research");
  });

  it("uses grounded Pollinations search models when OpenRouter is unavailable", async () => {
    const models: string[] = [];
    const impl = (async (url: unknown, init?: RequestInit) => {
      if (String(url) === POLLINATIONS_URL) {
        const body = JSON.parse(String(init?.body));
        models.push(body.model);
        if (body.model === POLLINATIONS_SEARCH_MODELS[0]) return new Response("busy", { status: 503 });
        return sse(["Grounded reply 🌐"]);
      }
      return new Response("busy", { status: 429 });
    }) as typeof fetch;
    let text = "";
    const result = await streamWithBackup({ ...base, apiKey: "", search: true, fetchImpl: impl, onDelta: (d) => (text += d) });
    expect(models).toEqual([POLLINATIONS_SEARCH_MODELS[0], POLLINATIONS_SEARCH_MODELS[1]]);
    expect(result).toEqual({ model: POLLINATIONS_SEARCH_MODELS[1] });
    expect(text).toBe("Grounded reply 🌐");
  });

  it("still finds something for free when the full search is unavailable", async () => {
    const fetchImpl = (async (url: unknown) =>
      String(url).includes("wikipedia.org")
        ? Response.json({ query: { pages: { "1": { title: "Ladakh", extract: "Cold desert.", index: 1 } } } })
        : new Response("down", { status: 503 })) as typeof fetch;
    const out = await webSearch("google Ladakh", { fetchImpl, firecrawl: { apiKey: "lovc_test", lovableKey: "x" } });
    expect(out.results).toHaveLength(1);
    expect(out.results[0]?.source).toBe("Wikipedia");
  });
});

describe("Pi's long, soft replies", () => {
  it("preserves the requested 3000-token output budget", async () => {
    let sent: { max_tokens?: number } = {};
    const impl = (async (_url: unknown, init?: RequestInit) => {
      sent = JSON.parse(String(init?.body));
      return sse(["Hey Abhiraj 💖"]);
    }) as typeof fetch;
    await streamWithFallback({ ...base, fetchImpl: impl, onDelta: () => {} });
    expect(sent.max_tokens).toBe(3000);
  });

  it("reads replies aloud without the emojis or markdown symbols", () => {
    expect(speakableText("**Yes**, it's coming 💖✨🫶🏽\n\nI'm proud of you 🧸")).toBe("Yes, it's coming\nI'm proud of you");
  });

  it("uses a Hindi/Marathi voice for Devanagari replies", () => {
    expect(speechLang("तू खूप छान आहेस 🤍")).toBe("hi-IN");
    expect(speechLang("You are doing great")).toBe("en-IN");
  });
});
