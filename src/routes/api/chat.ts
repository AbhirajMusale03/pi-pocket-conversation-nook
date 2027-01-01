import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import {
  buildLocationContext,
  DEFAULT_LOCATION,
  googleMapsLocationUrl,
  googleMapsSearchUrl,
  lookupPlaceContext,
  placeSearchQuery,
  resolveLiveLocation,
  wantsLiveTime,
  wantsLocation,
  type LiveLocation,
  type PlaceInfo,
} from "@/lib/pi/awareness";
import {
  cleanThreadHistory,
  isBareGreeting,
  latestUserText,
  recentCleanHistory,
  THREAD_TIMELINE_HEADER,
  threadTimeline,
  toChatMessages,
  withClosingSignature,
  withMemoryImages,
  withStyleReferences,
} from "@/lib/pi/convert";
import { readLinks } from "@/lib/pi/links";
import { completeWithBackup, resolveProviderKeys, sanitizeConversation, FAST_CHAIN_BUDGET_MS, type ChatMessage, type ProviderSkip } from "@/lib/pi/openrouter";
import { DEFAULT_INSTRUCTIONS } from "@/lib/pi/preferences";
import { buildSystemPrompt, wantsEngineeringBrain } from "@/lib/pi/prompt";
import {
  buildSearchQuery,
  liveSearchContext,
  rememberedResearch,
  searchNote,
  wantsPersonStudy,
  wantsSearch,
  webSearchSafe,
  type SearchOutcome,
  type SearchResult,
} from "@/lib/pi/search";

/** Vercel serverless route limit (seconds) so long 2,400-token replies finish completely. */
export const maxDuration = 60;

const bodySchema = z.object({
  id: z.string().max(100).optional(),
  // History is normalized after parsing, so malformed or stale entries never break a reply.
  messages: z.array(z.unknown()).max(400).default([]),
  mode: z.enum(["normal", "thinking"]).default("normal"),
  memories: z
    .array(z.object({ name: z.string().max(300), text: z.string().max(200_000) }))
    .max(100)
    .default([]),
  apiKey: z.string().max(300).optional(),
  search: z.boolean().default(false),
  instructions: z.string().max(20_000).default(""),
  model: z.string().max(150).default(""),
  stream: z.boolean().default(true),
  singlePacket: z.boolean().default(false),
  responseType: z.string().max(20).default(""),
  styleImages: z.array(z.string().max(3_000_000)).max(2).default([]),
  memoryImages: z.array(z.string().max(3_000_000)).max(2).default([]),
  location: z
    .object({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
      label: z.string().max(200).optional(),
      area: z.string().max(120).optional(),
      city: z.string().max(120).optional(),
      state: z.string().max(120).optional(),
      landmarks: z.array(z.string().max(120)).max(10).optional(),
      source: z.enum(["gps", "ip", "default"]).optional(),
    })
    .optional(),
});

/** Search outcome with the live location pin, nearby OpenStreetMap places and Google Maps links. */
function buildPlaceOutcome(location: LiveLocation, places: PlaceInfo[], query: string): SearchOutcome {
  const label = location.label?.trim() || `${location.latitude.toFixed(5)}, ${location.longitude.toFixed(5)}`;
  const results: SearchResult[] = [
    {
      title: `Your live location — ${label}`,
      url: googleMapsLocationUrl(location),
      snippet: `Abhiraj's current location is ${label} (latitude ${location.latitude.toFixed(5)}, longitude ${location.longitude.toFixed(5)}), from ${location.source} location.`,
      source: "Google Maps",
    },
    ...places.map((place) => ({
      title: place.name,
      url: googleMapsSearchUrl(`${place.name}, ${place.address}`),
      snippet: `${place.name} — ${place.address} (OpenStreetMap coordinates ${place.latitude.toFixed(5)}, ${place.longitude.toFixed(5)}).`,
      source: "OpenStreetMap",
    })),
  ];
  if (query) {
    results.push({
      title: `Google Maps results for ${query}`,
      url: googleMapsSearchUrl(`${query} near ${label}`),
      snippet: `Open Google Maps to see ${query} around ${label}.`,
      source: "Google Maps",
    });
  }
  const brief = results.map((result) => `${result.title}: ${result.snippet}`).join(" ");
  return { query: query || "your location", results, brief };
}

/** Safe outer cap so a huge thread still never hits HTTP 413. */
const MAX_CHAT_PAYLOAD_CHARS = 240_000;
/** Room for the base prompt plus the whole Memory Vault budget (40,000 chars). */
const MAX_SYSTEM_PROMPT_CHARS = 60_000;

/** Replaces every media part with a short honest note, keeping all text words. */
function stripMediaParts(messages: ChatMessage[]): ChatMessage[] {
  return messages.map((message) => {
    if (typeof message.content === "string") return message;
    const parts = message.content.map((part) => {
      if (part.type === "text") return part;
      const note =
        part.type === "image_url"
          ? "[shared a photo earlier]"
          : part.type === "input_audio"
            ? "[shared an audio clip earlier]"
            : "[shared a video earlier]";
      return { type: "text" as const, text: note };
    });
    return { ...message, content: parts.map((part) => (part as { text: string }).text).join("\n") };
  });
}

/**
 * Keeps complete conversation memory: every clean message and multimodal image part travels
 * to the model as-is. The system prompt keeps its 3,200-token output cap elsewhere; here only
 * the character budget is guarded. If a thread is enormous, only the very oldest turns are
 * dropped, so the newest exchange and its images always reach the vision models.
 */
function compactChatPayload(messages: ChatMessage[]): ChatMessage[] {
  const system: ChatMessage[] = [];
  let conversation: ChatMessage[] = [];
  for (const message of messages) {
    if (message.role === "system") {
      const content = typeof message.content === "string" ? message.content.slice(0, MAX_SYSTEM_PROMPT_CHARS) : message.content;
      system.push({ ...message, content });
    } else {
      conversation.push(message);
    }
  }
  const payloadSize = () => JSON.stringify([...system, ...conversation]).length;
  while (conversation.length > 2 && payloadSize() > MAX_CHAT_PAYLOAD_CHARS) {
    conversation = conversation.slice(1);
  }
  // Two huge turns can still exceed the limit (for example several large photos in one
  // message). Keep every word: first turn older media into short notes, then drop the
  // oldest photos of the newest message until the payload fits.
  if (payloadSize() > MAX_CHAT_PAYLOAD_CHARS && conversation.length > 0) {
    const lastIndex = conversation.length - 1;
    conversation = conversation.map((message, index) =>
      index === lastIndex || typeof message.content === "string"
        ? message
        : { ...message, content: stripMediaParts([message])[0]?.content ?? message.content },
    );
    while (payloadSize() > MAX_CHAT_PAYLOAD_CHARS) {
      const last = conversation[lastIndex];
      if (!last || typeof last.content === "string") break;
      const firstMedia = last.content.findIndex((part) => part.type !== "text");
      if (firstMedia === -1) break;
      const next = last.content.filter((_, index) => index !== firstMedia);
      conversation = conversation.map((message, index) =>
        index === lastIndex
          ? { ...message, content: next.length === 1 && next[0]?.type === "text" ? next[0].text : next }
          : message,
      );
    }
  }
  return sanitizeConversation([...system, ...conversation]).filter((message) => {
    if (message.role === "system") return true;
    if (typeof message.content === "string") return message.content.trim().length > 0;
    return message.content.length > 0;
  });
}

/** Short, exact reason why every provider failed, shown in the Connection failed note. */
function shortFailureReason(error: unknown, skips: ProviderSkip[]): string {
  let reason = error instanceof Error ? error.message.replace(/\s+/g, " ").trim() : "";
  if (reason.startsWith("{")) {
    try {
      const parsed = JSON.parse(reason) as {
        error?: { message?: unknown } | string;
        message?: unknown;
        errors?: { message?: unknown }[];
      };
      const fromJson =
        (typeof parsed.error === "string" ? parsed.error : parsed.error?.message) ??
        parsed.message ??
        parsed.errors?.[0]?.message;
      if (typeof fromJson === "string" && fromJson.trim()) reason = fromJson.replace(/\s+/g, " ").trim();
    } catch {
      // Keep the trimmed raw text.
    }
  }
  // Never show raw URI/encoding errors: they are internal and not Abhiraj's fault.
  if (/uri\s*malformed|urierror|decodeuri|encodeuri|malformed uri/i.test(reason)) {
    reason = "something in this message could not be read — please try again";
  }
  const lastSkip = skips.length > 0 ? skips[skips.length - 1] : undefined;
  if (lastSkip) {
    const tag = `${lastSkip.provider} ${lastSkip.status}`;
    reason = reason ? `${tag}: ${reason}` : tag;
  }
  if (!reason) reason = "all AI providers were unavailable";
  return reason.length > 140 ? `${reason.slice(0, 139).trimEnd()}…` : reason;
}

/** Clean HTTP 200 JSON response helper, so the client never sees a gateway error. */
function jsonReply(body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

async function handleChatPost(request: Request): Promise<Response> {
        // No scripted reply lives here: an unusable request just fails cleanly.
        const invalidRequest = (status = 400) => new Response(null, { status });
        let parsed: z.infer<typeof bodySchema>;
        try {
          const body = await request.json();
          const result = bodySchema.safeParse(body && typeof body === "object" ? body : {});
          if (!result.success) return invalidRequest();
          parsed = result.data;
        } catch {
          return invalidRequest();
        }

        // Only three keyed AI providers are used, with no key-free or weak fallback:
        // 1. Google Gemini (GEMINI_API_KEY): gemini-3.5-flash-lite, gemini-3.8-flash, gemini-3.6-flash
        // 2. OpenRouter (OPENROUTER_API_KEY): Gemma 4 31B, GLM 5.3, Nemotron 3.5 Lightning,
        //    Gemma 4 26B A4B, Intellect 4, Particle-1 and openrouter/free
        // 3. Cloudflare Workers AI (CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN):
        //    gemma-4-26b-a4b-it and llama-3.3-70b-instruct-fp8-fast.
        // Every attempt has a strict timeout; a timeout, 429, 402 or any error instantly
        // steps to the next model, with temperature 0.85 and anti-repetition penalties.
        // Every skipped model's exact HTTP status is streamed for the reflection panel.
        const { geminiKey, openRouterKey } = resolveProviderKeys({
          geminiKey: process.env["GEMINI_API_KEY"],
          openRouterKey: process.env["OPENROUTER_API_KEY"],
          clientKey: parsed.apiKey,
        });

        // Complete start-to-now thread memory: one compact chronological timeline of every user
        // topic from message #1 to now, plus the newest 10 sanitized messages verbatim.
        // Full clean conversation memory: every genuine message from the start stays, while
        // only broken/error/stale assistant turns are filtered out.
        const messages = cleanThreadHistory(parsed.messages);
        while (messages.length > 0 && messages[messages.length - 1]?.role !== "user") messages.pop();
        if (messages.length === 0) return invalidRequest();
        const userText = latestUserText(messages);
        // A bare hi is answered as a fresh, simple hug greeting. On that turn the server ignores
        // saved memories, screenshots, old thread topics and old scripted replies, so no photo
        // narration, locational script or copied opener can leak into a greeting.
        const bareGreeting = isBareGreeting(userText);
        const timelineRows = bareGreeting ? "" : threadTimeline(cleanThreadHistory(parsed.messages));
        const timeline = timelineRows ? `${THREAD_TIMELINE_HEADER}\n${timelineRows}` : "";
        // Recent conversation text lets research strip filler and resolve pronouns (her, he,
        // them, it…) to the exact person or topic Abhiraj is really discussing.
        const recentTexts: string[] = [];
        for (const message of messages.slice(0, -1).slice(-10)) {
          for (const part of message.parts) {
            if (part.type === "text" && typeof part["text"] === "string") recentTexts.push(part["text"]);
          }
        }
        const researchQuery = buildSearchQuery(userText, recentTexts);
        // Live web search runs ONLY when Abhiraj explicitly asks to research, search, look up,
        // google or find something online, or asks for live time, date or location. Stories and
        // ordinary chats never get random web snippets mixed in.
        const timeQuery = wantsLiveTime(userText);
        const locationQuery = wantsLocation(userText);
        // Questions about any real-life person or fictional character research their genuine
        // personality automatically; other chats still search only when asked explicitly.
        const personQuery = wantsPersonStudy(userText);
        const doSearch =
          !bareGreeting &&
          userText.trim().length > 0 &&
          (timeQuery || locationQuery || ((wantsSearch(userText) || personQuery) && researchQuery.length > 0));
        const firecrawlKey = process.env["FIRECRAWL_API_KEY"];
        const [links, found, baseLocation] = await Promise.all([
          readLinks(userText).catch((): { notes: string[]; videoUrls: string[] } => ({ notes: [], videoUrls: [] })),
          doSearch
            ? webSearchSafe(userText, {
                recent: recentTexts,
                firecrawl: firecrawlKey
                  ? { apiKey: firecrawlKey, lovableKey: process.env["LOVABLE_API_KEY"] }
                  : undefined,
              })
            : Promise.resolve(null),
          resolveLiveLocation(request.headers, parsed.location).catch(() => ({ ...DEFAULT_LOCATION })),
        ]);
        const placeQuery = placeSearchQuery(userText);
        // Always resolve a readable place (city, area/taluka, state, nearby landmarks) so Pi
        // knows where Abhiraj is on every message, using a 2s-capped cached reverse geocode.
        const place = await lookupPlaceContext(baseLocation, locationQuery ? placeQuery : "").catch(() => null);
        const liveLocation = place?.location ?? baseLocation;
        const locationContext = buildLocationContext(liveLocation, {
          places: place?.places ?? [],
          placeQuery,
        });
        const placeOutcome = locationQuery
          ? buildPlaceOutcome(liveLocation, place?.places ?? [], placeQuery)
          : null;
        if (found) links.notes.push(searchNote(found));
        if (placeOutcome) links.notes.push(locationContext);
        // Live facts go into both the system prompt and the latest user message so the model always sees them,
        // and earlier research is remembered across turns from saved data-sources parts.
        const remembered = rememberedResearch(messages);
        const research = [remembered, found ? liveSearchContext(found) : ""].filter(Boolean).join("\n\n");
        // Pi always carries Abhiraj's Custom Instructions and Memory Vault, so every reply
        // sounds like a loving older brother who already knows him deeply.
        const instructions = parsed.instructions.trim() || DEFAULT_INSTRUCTIONS;
        // Last user message's file names, so a code or config file turns on the engineering brain.
        const lastUser = messages[messages.length - 1];
        const attachedNames: string[] = [];
        for (const part of lastUser?.parts ?? []) {
          if (part.type !== "data-attachment") continue;
          const data = part["data"] as { name?: unknown } | undefined;
          if (typeof data?.name === "string") attachedNames.push(data.name);
        }
        const engineering = wantsEngineeringBrain(userText, attachedNames);
        // Merge any consecutive same-role turns with a newline so roles always alternate
        // and double-sends or retries never trigger a 400 Bad Request.
        const sharedMemories = bareGreeting ? [] : parsed.memories;
        const sharedStyleImages = bareGreeting ? [] : parsed.styleImages;
        const sharedMemoryImages = bareGreeting ? [] : parsed.memoryImages;
        const sharedResearch = bareGreeting ? "" : research;
        // On a bare greeting only the hello itself travels, so old replies and topics cannot set a script.
        const historyForModel = bareGreeting ? messages.slice(-1) : recentCleanHistory(parsed.messages);
        const chatMessages = compactChatPayload(sanitizeConversation(
          withMemoryImages(
            withStyleReferences(
              toChatMessages(
                historyForModel,
                // Always use the deepest, most thoughtful voice, silently in the background.
                buildSystemPrompt("thinking", sharedMemories, instructions, sharedResearch, locationContext, timeline, engineering, bareGreeting),
                links,
              ),
              sharedStyleImages,
            ),
            sharedMemoryImages,
          ),
        ));
        const origin = request.headers.get("origin") ?? undefined;
        // Always answer with one clean, non-streaming HTTP 200 JSON packet so an
        // upstream stream error can never crash the serverless process with a 502.
        const skips: ProviderSkip[] = [];
        try {
          const result = await completeWithBackup({
            apiKey: openRouterKey,
            geminiApiKey: geminiKey,
            cloudflareAccountId: process.env["CLOUDFLARE_ACCOUNT_ID"],
            cloudflareApiToken: process.env["CLOUDFLARE_API_TOKEN"],
            preferredModel: parsed.model,
            search: doSearch,
            messages: chatMessages,
            signal: request.signal,
            referer: origin,
            totalTimeoutMs: FAST_CHAIN_BUDGET_MS,
            onSkip: (skip) => {
              skips.push(skip);
            },
          });
          const reply = withClosingSignature(result.text);
          return jsonReply({
            reply,
            text: reply,
            content: reply,
            message: reply,
            model: result.model,
            skipped: skips,
            providerStatus: { skipped: skips },
          });
        } catch (error) {
          const aborted =
            request.signal.aborted ||
            (error instanceof Error && (error.name === "AbortError" || /request stopped|aborted/i.test(error.message)));
          if (!aborted) console.error("[pi] chat error", shortFailureReason(error, skips));
          return jsonReply({
            reply: "",
            text: "",
            content: "",
            message: "",
            error: aborted ? "Connection stopped." : "Connection failed. Tap Try again — Pi is right here with you. 🤍",
            skipped: skips,
          });
        }
}

export const Route = createFileRoute("/api/chat")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        // Rock-solid wrapper: /api/chat never crashes with 500/502/503.
        try {
          return await handleChatPost(request);
        } catch (error) {
          const aborted =
            request.signal.aborted ||
            (error instanceof Error && (error.name === "AbortError" || /request stopped|aborted/i.test(error.message)));
          if (!aborted) console.error("[pi] chat fatal error", shortFailureReason(error, []));
          return jsonReply({
            reply: "",
            text: "",
            content: "",
            message: "",
            error: aborted ? "Connection stopped." : "Connection failed. Tap Try again — Pi is right here with you. 🤍",
            skipped: [],
          });
        }
      },
    },
  },
});
