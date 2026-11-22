import { createFileRoute } from "@tanstack/react-router";
import { createUIMessageStream, createUIMessageStreamResponse } from "ai";
import { z } from "zod";

import { latestUserText, toChatMessages, type WireMessage } from "@/lib/pi/convert";
import { readLinks } from "@/lib/pi/links";
import { OpenRouterError, streamWithFallback } from "@/lib/pi/openrouter";
import { buildSystemPrompt } from "@/lib/pi/prompt";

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
    .max(60),
  mode: z.enum(["normal", "thinking"]).default("normal"),
  memories: z
    .array(z.object({ name: z.string().max(300), text: z.string().max(200_000) }))
    .max(100)
    .default([]),
  apiKey: z.string().max(300).optional(),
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

        const apiKey = parsed.apiKey?.trim() || process.env["OPENROUTER_API_KEY"];
        if (!apiKey) {
          return Response.json(
            { error: "No OpenRouter key is set. Add one in Settings." },
            { status: 500 },
          );
        }

        const messages = parsed.messages as unknown as WireMessage[];
        const links = await readLinks(latestUserText(messages));
        const chatMessages = toChatMessages(
          messages,
          buildSystemPrompt(parsed.mode, parsed.memories),
          links,
        );
        const origin = request.headers.get("origin") ?? undefined;

        const stream = createUIMessageStream({
          execute: async ({ writer }) => {
            const textId = crypto.randomUUID();
            let started = false;
            writer.write({ type: "start" });
            await streamWithFallback({
              apiKey,
              messages: chatMessages,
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
