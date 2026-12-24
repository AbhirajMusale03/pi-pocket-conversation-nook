import { createFileRoute } from "@tanstack/react-router";
import { createUIMessageStream, createUIMessageStreamResponse } from "ai";
import { z } from "zod";

import { latestUserText, toChatMessages, withStyleReferences, type WireMessage } from "@/lib/pi/convert";
import { readLinks } from "@/lib/pi/links";
import { buildOfflineReply, OpenRouterError, resolveProviderKeys, streamWithBackup } from "@/lib/pi/openrouter";
import { DEFAULT_INSTRUCTIONS } from "@/lib/pi/preferences";
import { buildSystemPrompt } from "@/lib/pi/prompt";
import { liveSearchContext, rememberedResearch, searchNote, searchOffNote, searchQuery, wantsSearch, webSearch, type SearchOutcome } from "@/lib/pi/search";
import type { PiUIMessage } from "@/lib/pi/types";

const partSchema = z.object({ type: z.string().max(64) }).passthrough();

const bodySchema = z.object({
  id: z.string().max(100).optional(),
  messages: z
    .array(
      z
        .object({
          id: z.string().max(200).optional(),
          role: z.enum(["user", "assistant", "system"]),
          parts: z.array(partSchema).max(40),
        })
        .passthrough(),
    )
    .min(1)
    .max(200),
  mode: z.enum(["normal", "thinking"]).default("normal"),
  memories: z
    .array(z.object({ name: z.string().max(300), text: z.string().max(200_000) }))
    .max(100)
    .default([]),
  apiKey: z.string().max(300).optional(),
  search: z.boolean().default(false),
  instructions: z.string().max(20_000).default(""),
  model: z.string().max(150).default(""),
  styleImages: z.array(z.string().max(3_000_000)).max(2).default([]),
});

export const Route = createFileRoute("/api/chat")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let parsed: z.infer<typeof bodySchema>;
        try {
          parsed = bodySchema.parse(await request.json());
        } catch {
          return Response.json({ error: "Invalid chat request." }, { status: 400 });
        }

        // GITHUB_TOKEN (GitHub Models) is tried first, then GEMINI_API_KEY (AQ. or AIza keys),
        // OPENROUTER_API_KEY (openrouter/free + human-like free models), then the key-free
        // Hugging Face Router (HF_TOKEN), OVHcloud AI Endpoints and Kilo AI Gateway.
        // Each model gets 10s inside a 20s live budget.
        const { geminiKey, openRouterKey } = resolveProviderKeys({
          geminiKey: process.env["GEMINI_API_KEY"],
          openRouterKey: process.env["OPENROUTER_API_KEY"],
          clientKey: parsed.apiKey,
        });
        const githubToken = process.env["GITHUB_TOKEN"]?.trim() || "";
        const hfToken = process.env["HF_TOKEN"]?.trim() || "";

        const messages = parsed.messages as unknown as WireMessage[];
        const userText = latestUserText(messages);
        // Research runs only when the 🌐 Google Search toggle is ON. When it is OFF and
        // Abhiraj asks for live research, Pi stays honest and shows a one-tap hint instead.
        const doSearch = parsed.search && userText.trim().length > 0;
        const needsSearch = !doSearch && userText.trim().length > 0 && wantsSearch(userText);
        const firecrawlKey = process.env["FIRECRAWL_API_KEY"];
        const [links, found] = await Promise.all([
          readLinks(userText),
          doSearch
            ? webSearch(userText, {
                firecrawl: firecrawlKey ? { apiKey: firecrawlKey, lovableKey: process.env["LOVABLE_API_KEY"] } : undefined,
              }).catch((e: unknown): SearchOutcome | null => {
                console.error("[pi] search failed", e);
                return null;
              })
            : Promise.resolve(null),
        ]);
        if (found) links.notes.push(searchNote(found));
        if (needsSearch) links.notes.push(searchOffNote(searchQuery(userText)));
        // Live facts go into both the system prompt and the latest user message so the model always sees them,
        // and earlier research is remembered across turns from saved data-sources parts.
        const remembered = rememberedResearch(messages);
        const research = [remembered, found ? liveSearchContext(found) : ""].filter(Boolean).join("\n\n");
        // Pi always carries Abhiraj's Custom Instructions and Memory Vault, so every reply
        // sounds like a loving older brother who already knows him deeply.
        const instructions = parsed.instructions.trim() || DEFAULT_INSTRUCTIONS;
        const chatMessages = withStyleReferences(
          toChatMessages(
            messages,
            buildSystemPrompt(parsed.mode, parsed.memories, instructions, research),
            links,
          ),
          parsed.styleImages,
        );
        const origin = request.headers.get("origin") ?? undefined;

        const stream = createUIMessageStream<PiUIMessage>({
          execute: async ({ writer }) => {
            const textId = crypto.randomUUID();
            let started = false;
            writer.write({ type: "start" });
            if (needsSearch) {
              writer.write({
                type: "data-searchHint",
                data: { query: searchQuery(userText) },
              });
            }
            if (found) {
              writer.write({
                type: "data-sources",
                data: {
                  query: found.query,
                  brief: found.brief ?? "",
                  results: found.results.map(({ title, url, source }) => ({ title, url, source })),
                },
              });
            }
            await streamWithBackup({
              apiKey: openRouterKey,
              githubToken,
              geminiApiKey: geminiKey,
              hfToken,
              preferredModel: parsed.model,
              search: doSearch,
              messages: chatMessages,
              offlineReply: buildOfflineReply(userText, found),
              signal: request.signal,
              referer: origin,
              onDelta: (delta) => {
                if (!started) {
                  writer.write({ type: "text-start", id: textId });
                  started = true;
                }
                writer.write({ type: "text-delta", id: textId, delta });
              },
            });
            if (started) writer.write({ type: "text-end", id: textId });
            writer.write({ type: "finish" });
          },
          onError: (error) => {
            if (error instanceof OpenRouterError) return error.message;
            console.error("[pi] chat error", error);
            return "Pi couldn't reply just now. Please try again.";
          },
        });

        return createUIMessageStreamResponse({ stream });
      },
    },
  },
});
