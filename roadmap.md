# Pi, Your Personal Ai — roadmap

## Explicit instruction save
- [x] Add highlighted Save Custom Instructions control, draft handling, local persistence, awaited private cloud preference save, and truthful confirmation/retry states without changing prompt text or attachments; five tests and local browser save/reload checks passed.
- [ ] Verify the explicit save in a real signed-in Cloud Account; test-account provisioning is blocked by the platform being unable to read its service-role key.

## Visual upgrade
- [x] Match the latest photo with muted, unboxed right-aligned user messages and ink-on-paper replies; verified both themes on phone/tablet/desktop, long-chat anchoring, scrolling and draft typing using sample replies, without touching AI or account features. Actual frame rate remains device-dependent.
- [x] Apply the reference’s flat paper canvas, soft user bubbles and borderless literary replies without changing settings or model behavior.
- [x] Verify the updated chat layout on mobile, tablet and desktop in both themes; theme switching and draft retention checked. Existing model-order/token-limit tests remain mismatched with earlier engine changes.

- [x] Design system (parchment / forest green, Lora + Inter) and Pi emblem
- [x] Chat page with saved chats list (separate chats, stored on device), each chat at its own URL
- [x] Welcome screen + starter chips, Normal/Thinking mode toggle
- [x] Attachments: JSON/TXT/MD/PDF/photos with preview bar; memory files kept for context
- [x] Settings drawer: export/import backup, optional OpenRouter key override, memory list
- [x] Server chat endpoint via OpenRouter with free-model fallback (key stored as secret)
- [x] PWA manifest + icon + guarded service worker (PWABuilder-ready)
- [x] Head metadata, tests, verify in browser

## Open
- [x] Live replies work with the new key from Abhiraj (passed in Settings); the built-in key on the server is still the old rejected one.
- [ ] Confirm /sw.js is produced in the published build (check after first publish).

## Round 2
- [x] Dark mode (default) + light mode switch, saved on the phone
- [x] Install Pi button + guide
- [ ] APK file via PWABuilder — after publishing (Abhiraj wants to publish once Pi's heart is ready)
- [x] Pi can "hear/see" media: audio & video files (listen/understand) and music/video links (YouTube, Spotify, etc.)

## Round 3
- [x] Pi's heart: Inflection-Pi style warmth, unshakable belief in Abhiraj's dreams, steps into his imagination and paints the scene
- [x] Web search: Pi looks things up and explains lovingly (free Wikipedia/DuckDuckGo + Firecrawl full web search)
- [x] Fix outdated fallback-count test

## Round 4
- [ ] Round 5: whole-file parsing, indexed retrieval, durable storage and honest upload acknowledgment
- [ ] Round 5: reading size, performance controls, microphone, regeneration, drafts, pins, search and Memory Vault
- [ ] Round 5: custom instructions with separate PDF style references and JSON/PDF exports
- [ ] Round 5: optional email/Google login and private cross-device sync (no profile data)
- [ ] Round 5: tests, browser verification and Android installation readiness
- [x] Deep-softness emojis + long, well-spaced DeepSeek-style paragraphs (max 2048 tokens)
- [x] DeepSeek/ChatGPT layout: left sidebar (new chat, chats, install, dark mode, JSON export, API key, settings), full-width replies with copy + read aloud, floating composer with 🧠 DeepThink / 🌿 Normal pill

## Sanctuary and creativity upgrade
- [ ] Improve full-document indexing, distributed recall and upload summaries.
- [ ] Add image/cinematic-motion studio with downloadable clips.
- [ ] Add hands-free voice conversation and ambient audio.
- [ ] Add tagged cherished scenes and editing from any message.
- [ ] Add daily reminder settings; background delivery is blocked: Abhiraj has no Firebase project yet.
- [ ] Add sanctuary styling and compassionate wisdom without replacing instructions.
- [ ] Verify new flows and preserve existing settings.

## Unified golden sanctuary upgrade
- [ ] Supplied Buddha backdrop, persistent gallery replacement, readable veils and restrained motion.
- [ ] First-token 2500ms failover and streaming without a per-message catalog delay; preserve instructions and memory.
- [ ] Add compassionate scripture-inspired voice, exact embrace and metaphorical blessing without replacing saved instructions.
- [ ] Verify and repair studio, voice lifecycle, ambient sound, message editing and cherished moments.
- [ ] Reliable open-app reminders; closed-app scheduled push requires an external messaging service.
- [ ] Run focused tests and end-to-end browser checks, record remaining service/account limitations.
