<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules

- Keep chat on a shared 720px reading column using semantic tokens and AI Elements over a pointer-inert sanctuary backdrop; this preserves reading and scrolling behavior independently of photo changes.
- Apply scrolling acceleration to the explicit `pi-scroll-surface` on ConversationContent; retain use-stick-to-bottom's requestAnimationFrame anchoring and memoized message rendering to avoid competing scroll loops.
- Keep instruction edits as a UI draft until explicit Save; serialize preference cloud writes with background sync and confirm cloud success only after the write resolves, so older saves cannot overwrite newer settings.

- Device persistence goes through `src/lib/pi/storage.ts`: localStorage for chats/settings/resized sanctuary photos and IndexedDB for large memories; optional existing account sync stays separate so storage hooks remain consistent.
- Model calls go through the `/api/chat` server route, which streams the AI SDK UI-message protocol; OpenRouter fallback logic lives in the pure `src/lib/pi/openrouter.ts` so it stays unit-testable (`src/test/pi-chat.test.ts`).
- Live model calls use only three keyed providers with no key-free or weak fallback: Google Gemini (`GEMINI_API_KEY`), OpenRouter (`OPENROUTER_API_KEY`) and Cloudflare Workers AI (`CLOUDFLARE_ACCOUNT_ID` + `CLOUDFLARE_API_TOKEN`). Gemini runs first when `GEMINI_API_KEY` (Google AI Studio key starting with `AQ.` or `AIza`) is set using the native endpoint and `x-goog-api-key`: `gemini-3.5-flash-lite`, `gemini-3.8-flash` and `gemini-3.6-flash` with `thinkingConfig: { thinkingLevel: "LOW", includeThoughts: false }` (never `thinkingBudget`, which Gemini 3+ rejects with 400). OpenRouter runs next when `OPENROUTER_API_KEY` is set with `google/gemma-4-31b-it:free`, `z-ai/glm-5.3:free`, `nvidia/nemotron-3.5-lightning:free`, `google/gemma-4-26b-a4b-it:free`, `prime-intellect/intellect-4:free`, `particle-ai/particle-1:free`, then `openrouter/free`. Cloudflare Workers AI runs next when its account id and token are set with `@cf/meta/llama-3.3-70b-instruct-fp8-fast` and `@cf/google/gemma-4-26b-a4b-it`. Gemini 3 models reject `presencePenalty` / `frequencyPenalty` with HTTP 400 (`Penalty is not enabled for this model`) and ignore `temperature`, so Gemini request bodies carry only `maxOutputTokens` and `thinkingConfig`. `completeWithBackup` (used by `/api/chat`) streams each attempt internally and collects the full text, so only the first visible token is time-bounded (`MODEL_ATTEMPT_MS`, 8s) and a long reply that already started is never cut off. A timeout, 404, 410, 429 rate limit, 402 limit or any error instantly rotates to the next model; the Gemini + OpenRouter phase has an 18-second budget (`FAST_CHAIN_BUDGET_MS`) and Cloudflare gets its own 8-second attempt budget per model (worst case 34s, clear of the 45s client timeout). Retired model IDs (gemini-2.5-flash, gemini-2.0-flash, gemma-3-12b-it, old OpenRouter free slugs) must not be reintroduced. Conversation history is sanitized before every model call and in `/api/chat`: adjacent same-role messages merge into one turn with a newline and roles strictly alternate, so double-sends or retries never trigger a 400 Bad Request. OpenRouter requests carry temperature 0.85, presence_penalty 0.7 and frequency_penalty 0.6 for anti-repetition; Cloudflare requests carry temperature 0.85. When 🌐 Google Search is ON, OpenRouter requests add `plugins: [{ id: "web", max_results: 3 }]`, and if OpenRouter refuses the plugin for lack of credits the same free models are retried once without it. An empty or invalid reply falls through cleanly to the next model. Every skipped model's exact HTTP status is streamed as `data-providerStatus` and shown under "View Pi's reflection". `/api/chat` sends only the last 6 history messages and filters out old assistant turns with banned cliché loops; when every live route fails, Pi never silently replays an interrupted partial reply. Studio image generation goes through `/api/image` using Gemini and `GEMINI_API_KEY`.
- Cinematic clips use browser canvas capture and supported MediaRecorder MIME types, never a renamed container; keep generated video distinct from camera motion over a still.
- The chat screen is client-only (lazy + `ClientOnly`) because it reads localStorage; keep browser-only code out of SSR.
- The service worker is generated by vite-plugin-pwa (`generateSW`, `/sw.js`) and registered only from `src/lib/pwa-register.ts`, which refuses dev, iframes and Lovable preview hosts; the manifest is the static `public/manifest.webmanifest`. The `build` script runs `scripts/copy-pwa-files.mjs` after Vite so `sw.js` and `workbox-*.js` land in `.vercel/output/static/` (live `/sw.js` returns 200 on Vercel) and `public/`; those generated copies are gitignored.
- Web search lives in the pure `src/lib/pi/search.ts` (zero-key parallel sources: Wikipedia Search + Summary REST APIs, Jina Markdown reader over Google Search with a clean Bing fallback, Google News RSS and shared webpages; optional Firecrawl via the connector gateway when `FIRECRAWL_API_KEY` is linked). It strictly discards raw HTML (`<!doctype html>` / `<html>`) and Google captcha pages. `/api/chat` runs research only when the 🌐 Google Search toggle is ON, injects a `[LIVE WEB SEARCH RESULTS]` block into both the system prompt and the latest user message and streams `data-sources` so clickable sources and a Google Search link show in the reply; when the toggle is OFF and research is needed it streams `data-search-hint` instead so Pi stays honest and shows a one-tap enable button.
- Scene continuation passes through ChatScreen to update the active composer or persist another thread's draft before navigating; same-route navigation alone does not refresh local state.
- Skip memory-worker startup when no regular memories need retrieval; style-only and empty vaults should not delay the first model request.
