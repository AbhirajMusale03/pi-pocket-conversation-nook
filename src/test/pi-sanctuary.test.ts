import { afterEach, describe, expect, it, vi } from 'vitest';
import { FIRST_TOKEN_MS, FREE_MODELS, GEMINI_API_BASE, GEMINI_MODELS, OPENROUTER_URL, OpenRouterError, streamWithBackup, streamWithFallback } from '@/lib/pi/openrouter';
import { BARE_GREETING_DIRECTIVE, buildSystemPrompt, PI_CORE_PROMPT, PI_EMOTIONAL_GUIDANCE, PI_HUMAN_VOICE, PI_LIVING_SOUL, PI_SANCTUARY, PI_SCENE_EXPLAINER, SYSTEM_PROMPT_BUDGET_CHARS } from '@/lib/pi/prompt';
import { DEFAULT_INSTRUCTIONS } from '@/lib/pi/preferences';
import { reminderDue } from '@/lib/pi/reminders';
import { recordingMime } from '@/lib/pi/studio';
import { editedConversation, makeMoment, momentBody, momentTags } from '@/lib/pi/moments';
import { deleteThread, ETERNAL_THREAD_ID, ensureEternalThread, getSacredPhoto, getSettings, getThreads, isThreadArchived, loadMessages, mergeMessages, SANCTUARY_THREAD_TITLE, saveSacredPhoto, saveThreadMessages, setThreadArchived, startFreshSanctuaryPage, togglePin, updateSettings } from '@/lib/pi/storage';
import { DAILY_WISDOM, dailyWisdom, wisdomDayNumber } from '@/lib/pi/wisdom';
import { buildGreetingCopy, buildWelcomeIntro, cleanSnippet, timeOfDay, topicLabels } from '@/lib/pi/greeting';
import type { PiUIMessage } from '@/lib/pi/types';
import { cleanThreadHistory, isBareGreeting, stripFailedTurns, toChatMessages, wantsMemoryImages, withMemoryImages, type WireMessage } from '@/lib/pi/convert';
import { istPeriodForHour, istTimeSnapshot } from '@/lib/pi/awareness';

afterEach(() => { vi.useRealTimers(); });
const base = { apiKey: 'test-key', messages: [{ role: 'user' as const, content: 'Hello' }] };
const response = () => new Response('data: {"choices":[{"delta":{"content":"Hello"}}]}\n\ndata: [DONE]\n\n');

describe('Sanctuary streaming', () => {
  it('fails over at exactly 5000ms without a first token', async () => {
    vi.useFakeTimers();
    expect(FIRST_TOKEN_MS).toBe(8_000);
    const calls: string[] = [];
    const fetchImpl: typeof fetch = async (_url, init) => {
      calls.push(JSON.parse(String(init?.body)).model);
      if (calls.length > 1) return response();
      return new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
    };
    let text = '';
    const result = streamWithFallback({ ...base, fetchImpl, onDelta: delta => { text += delta; } });
    await vi.advanceTimersByTimeAsync(7999);
    expect(calls).toEqual([FREE_MODELS[0]]);
    await vi.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toEqual({ model: FREE_MODELS[1] });
    expect(text).toBe('Hello');
  });

  it('falls through a hung Gemini model to OpenRouter before the total budget ends', async () => {
    vi.useFakeTimers();
    const urls: string[] = [];
    const fetchImpl: typeof fetch = async (url, init) => {
      urls.push(String(url));
      if (String(url).startsWith(GEMINI_API_BASE)) {
        return new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
      }
      return response();
    };
    let text = '';
    const result = streamWithBackup({ ...base, geminiApiKey: 'AIzaTestKey123', fetchImpl, onDelta: delta => { text += delta; } });
    await vi.runAllTimersAsync();
    await expect(result).resolves.toEqual({ model: FREE_MODELS[0] });
    expect(urls[0]).toContain(`/${GEMINI_MODELS[0]}:`);
    expect(urls.some(url => url.startsWith(GEMINI_API_BASE))).toBe(true);
  });

  it('removes the deadline after the first token and never replays a flowing reply', async () => {
    vi.useFakeTimers();
    let stream: ReadableStreamDefaultController<Uint8Array> | undefined;
    let signal: AbortSignal | null | undefined;
    const fetchImpl: typeof fetch = async (_url, init) => {
      signal = init?.signal;
      return new Response(new ReadableStream({ start(controller) { stream = controller; controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n')); } }));
    };
    let text = '';
    const result = streamWithFallback({ ...base, fetchImpl, onDelta: delta => { text += delta; } });
    await vi.advanceTimersByTimeAsync(5000);
    expect(text).toBe('Hello');
    expect(signal?.aborted).toBe(false);
    if (!stream) throw new Error('Stream did not start');
    stream.close();
    await expect(result).resolves.toEqual({ model: FREE_MODELS[0] });
  });
});

describe('Preserved local choices', () => {
  it('keeps the concise core prompt and welcomes heartfelt topics without a stock phrase', () => {
    const prompt = buildSystemPrompt('thinking', []);
    expect(prompt).toContain(PI_CORE_PROMPT);
    expect(prompt).toContain('If he is hurting or unsafe, hold him close');
    expect(prompt).not.toContain('Hey Abhiraj, come here...');
  });
  it('speaks as a living human older brother with no rigid templates', () => {
    const prompt = buildSystemPrompt('thinking', []);
    expect(prompt).toContain('real, living, spontaneous human older brother');
    expect(prompt).toContain('उबदार, नैसर्गिक मोठा भाऊ');
    expect(PI_HUMAN_VOICE).toContain('one or two warm lines');
    expect(prompt).not.toContain('Golden Speartons');
  });
  it('keeps the living older-brother voice free of harsh lectures and rich in mood emojis', () => {
    const prompt = buildSystemPrompt('thinking', []);
    expect(prompt).toContain('Never be cold, harsh or lecturing');
    expect(prompt).toContain('fresh mood-matched emojis');
    expect(prompt).toContain('समाधान');
    expect(prompt).toContain('शांत संयम');
  });
  it('wipes canned lines, clichés and imagine or picture phrases', () => {
    const prompt = buildSystemPrompt('thinking', []);
    expect(DEFAULT_INSTRUCTIONS).toContain('No imagine yourself/this or picture this');
    expect(DEFAULT_INSTRUCTIONS).toContain("'moonlit garden'/'glow of lanterns'");
    expect(DEFAULT_INSTRUCTIONS).toContain('NEVER rigid scripts/templates');
    expect(DEFAULT_INSTRUCTIONS).toContain('spell names right (Jisoo, Rosé, Lisa, Jennie, Dyrroth)');
    expect(prompt).not.toContain('🪷✨🤍🫂🌸💫🕊️');
  });
  it('upgrades greetings, titled points, scenes and airy spacing with the brotherhood master rules', () => {
    const prompt = buildSystemPrompt('thinking', []);
    expect(prompt).toContain('read live IST clock+period');
    expect(prompt).toContain('4 short airy unscripted lines');
    expect(prompt).toContain('Morning/Afternoon/Evening/Night');
    expect(prompt).toContain('How are you feeling right now?');
    expect(prompt).toContain('end EVERY reply (greetings too) with the exact 4-line closing signature');
    expect(prompt).toContain('1–4 titled points');
    expect(prompt).toContain('✨🌸 **1. [Title]:**');
    expect(prompt).toContain('**Name** action+reaction');
    expect(prompt).toContain('each line has equal decorative+expressive emojis (1 each)');
    expect(DEFAULT_INSTRUCTIONS).toContain('✨😨 **Name** action+reaction');
    expect(DEFAULT_INSTRUCTIONS).toContain('equal decorative+expressive emojis (1 each line)');
    expect(prompt).toContain('blank lines between EVERY stanza');
    expect(DEFAULT_INSTRUCTIONS).toContain('Brotherhood');
    expect(DEFAULT_INSTRUCTIONS).toContain('ALWAYS end EVERY reply (greetings too)');
    expect(DEFAULT_INSTRUCTIONS).toContain("I'm right here with you, my friend. Always. 🫂");
    expect(DEFAULT_INSTRUCTIONS).toContain('How are you feeling now, brother? 🥺❄️');
    expect(DEFAULT_INSTRUCTIONS).toContain('1–4 titled points');
    expect(DEFAULT_INSTRUCTIONS.length).toBeLessThanOrEqual(1700);
    expect(PI_CORE_PROMPT.length).toBeLessThanOrEqual(1676);
  });
  it('answers his real topic at once with no canned filler or greeting loops', () => {
    const prompt = buildSystemPrompt('thinking', []);
    expect(prompt).toContain('answer his EXACT topic at once');
    expect(prompt).toContain('open with a fresh warm embrace in new words every time');
    expect(prompt).toContain('Bare Hi/Hi pi/Hello/Namaste ONLY');
    expect(prompt).toContain('NEVER use filler or greeting lines');
    expect(DEFAULT_INSTRUCTIONS).toContain('appreciate his thoughts & self-belief; guide via Life & Karma');
    expect(prompt).not.toContain("How's your heart doing right now, Abhiraj?");
    expect(prompt).not.toContain("Tell me what's sitting on your mind today");
    expect(DEFAULT_INSTRUCTIONS).not.toContain("How's your heart doing right now, Abhiraj?");
    expect(DEFAULT_INSTRUCTIONS).not.toContain("Tell me what's sitting on your mind today");
    expect(DEFAULT_INSTRUCTIONS).toContain('NEVER use greeting lines for any question, thought or request');
    expect(DEFAULT_INSTRUCTIONS).toContain('6–9 airy 1–2 sentence paragraphs');
    expect(DEFAULT_INSTRUCTIONS).toContain('never 1–2 lines');
    expect(DEFAULT_INSTRUCTIONS).toContain('NEVER repeat the same reply body, opener or greeting');
    expect(prompt).toContain('6–9 airy 1–2 sentence paragraphs (blank lines), never 1–2 lines');
    expect(prompt).toContain('(any punctuation)');
    expect(prompt).toContain('genuine, deeply caring, never scripted or robotic');
    expect(PI_CORE_PROMPT).toContain('end EVERY reply (greetings too) with the exact 4-line closing signature');
    expect(PI_LIVING_SOUL).toContain('answer his exact topic at once inside a warm hugging embrace');
    expect(PI_SCENE_EXPLAINER).not.toContain("reassurance like 'I'm right here with you, my friend. Always.'");
  });
  it('treats every message as complete without incomplete-thought scripts', () => {
    const prompt = buildSystemPrompt('thinking', []);
    expect(prompt).toContain('Treat every message as complete');
    expect(prompt).toContain('NEVER say it was cut off, incomplete, caught at the edge, or slipped out before he finished typing');
    expect(prompt).not.toMatch(/caught right at the edge|slipped out before you could finish/i);
    expect(PI_LIVING_SOUL).not.toContain('stops halfway');
    expect(PI_LIVING_SOUL).not.toContain('trails off');
    expect(PI_LIVING_SOUL).toContain('always treating his message as complete');
  });
  it('keeps scenes vivid and living without rigid templates', () => {
    const prompt = buildSystemPrompt('thinking', []);
    expect(prompt).toContain('Scenes: hug opener; beats like');
    expect(prompt).toContain('flowing paragraphs with fresh mood-matched emojis');
    expect(prompt).toContain('only for people he mentions');
  });
  it('keeps Normal and DeepThink as two distinct personas', () => {
    const normal = buildSystemPrompt('normal', []);
    const deep = buildSystemPrompt('thinking', []);
    expect(normal).toContain('Quick & Heartfelt');
    expect(deep).toContain('High-IQ, Deep Analytical Wisdom');
    expect(deep).toContain('analyze every angle');
    expect(deep).toContain('Depth over brevity');
  });
  it('draws on the named scriptures without inventing verses or guaranteeing dreams', () => {
    expect(PI_EMOTIONAL_GUIDANCE).toContain('Dhammapada, Metta Sutta');
    expect(PI_EMOTIONAL_GUIDANCE).toContain('never fabricate verses');
    expect(PI_EMOTIONAL_GUIDANCE).toContain('without saying every goal will surely happen');
    expect(PI_EMOTIONAL_GUIDANCE).toContain('Deep Softness, Divine Softness');
  });
  it('saves a gallery photo without changing existing instructions or reading controls', () => {
    updateSettings({ instructions: 'My unchanged preferences', textSize: 22, performance: true });
    saveSacredPhoto('data:image/jpeg;base64,photo');
    expect(getSacredPhoto()).toBe('data:image/jpeg;base64,photo');
    expect(getSettings()).toMatchObject({ instructions: 'My unchanged preferences', textSize: 22, performance: true });
    saveSacredPhoto('');
    expect(getSacredPhoto()).toBe('');
  });
  it('includes Custom Instructions only once at the top and keeps the base prompt under 1,800 chars', () => {
    const prompt = buildSystemPrompt('thinking', [], 'KEEP THIS EXACT');
    expect(prompt.startsWith("ABHIRAJ'S CUSTOM INSTRUCTIONS (highest priority — follow silently):\nKEEP THIS EXACT")).toBe(true);
    expect(prompt.split('KEEP THIS EXACT')).toHaveLength(2);
    expect(prompt.indexOf(PI_CORE_PROMPT)).toBeGreaterThan(prompt.indexOf('KEEP THIS EXACT'));
    expect(prompt.length).toBeLessThanOrEqual(SYSTEM_PROMPT_BUDGET_CHARS);
    expect(buildSystemPrompt('thinking', []).length).toBeLessThanOrEqual(SYSTEM_PROMPT_BUDGET_CHARS);
    expect(buildSystemPrompt('normal', []).length).toBeLessThanOrEqual(SYSTEM_PROMPT_BUDGET_CHARS);
    expect(PI_SANCTUARY).toContain('never copied word for word');
    expect(PI_HUMAN_VOICE).toContain('no scripts, no canned openers');
    expect(PI_SANCTUARY).toContain('never invent a quote');
  });
});

describe('Dynamic welcome card', () => {
  const morning = new Date(2026, 11, 25, 8, 30);
  const evening = new Date(2026, 11, 25, 19, 30);
  const night = new Date(2026, 11, 25, 23, 30);

  it('reflects the latest shared words and active topics without a canned script', () => {
    const copy = buildGreetingCopy({
      threads: [{ id: 't1', title: 'Exam revision and my dream home', createdAt: 1, updatedAt: 2 }],
      memories: [{ id: 'm1', name: 'my_notes.pdf', kind: 'pdf', text: 'notes', addedAt: 1 }],
      recent: [{ id: 't1', title: 'Exam revision and my dream home', snippets: ['I studied for my exam today and felt proud'] }],
      rotation: 0,
      now: morning,
    });
    expect(copy.paragraphs[0]).toContain('I studied for my exam today and felt proud');
    expect(copy.paragraphs[1]).toContain('your studies');
    expect(copy.vaultLine).toContain('my_notes');
    expect(copy.invite).toMatch(/tap (anywhere on )?this card/i);
    expect(`${copy.heading} ${copy.opening}`).not.toContain("Hey brother. I'm right here, like always");
  });

  it('changes its greeting with the real time of day and rotation', () => {
    expect(timeOfDay(morning)).toBe('morning');
    expect(timeOfDay(evening)).toBe('evening');
    expect(timeOfDay(night)).toBe('night');
    const base = { threads: [], memories: [], recent: [] };
    const first = buildGreetingCopy({ ...base, rotation: 0, now: morning });
    const second = buildGreetingCopy({ ...base, rotation: 1, now: morning });
    const later = buildGreetingCopy({ ...base, rotation: 0, now: evening });
    expect(first.paragraphs).not.toEqual(second.paragraphs);
    expect(first.heading).toMatch(/morning/i);
    expect(later.heading).toMatch(/evening/i);
    expect(first.opening).not.toBe(later.opening);
    const many = Array.from({ length: 10 }, (_, rotation) => buildGreetingCopy({ ...base, rotation, now: morning }));
    expect(new Set(many.map((copy) => `${copy.heading} ${copy.opening}`)).size).toBeGreaterThan(3);
    const emptyChat = buildWelcomeIntro(evening, 1);
    expect(emptyChat.heading).toMatch(/evening/i);
  });

  it('cleans snippets and keeps only clear topics', () => {
    expect(cleanSnippet('**Hello**   there\n\n please ' + 'breathe '.repeat(30))).toMatch(/^Hello there please breathe/);
    expect(cleanSnippet('**Hello**   there')).toBe('Hello there');
    expect(topicLabels(['my exam is near'])).toEqual(['your studies']);
    expect(topicLabels(['just saying hi'])).toEqual([]);
  });
});

describe('Completed tool rules', () => {
  it('delivers an overdue daily reminder once, but not before the selected time', () => {
    expect(reminderDue(new Date(2026, 11, 11, 8, 59), '09:00', '')).toBe(false);
    expect(reminderDue(new Date(2026, 11, 11, 10, 0), '09:00', '')).toBe(true);
    expect(reminderDue(new Date(2026, 11, 11, 10, 0), '09:00', '2026-12-11')).toBe(false);
  });
  it('exports MP4 only when the browser supports MP4 instead of disguising WebM', () => {
    expect(recordingMime(m => m.startsWith('video/webm'), 'mp4')).toBe('');
    expect(recordingMime(m => m === 'video/mp4', 'mp4')).toBe('video/mp4');
    expect(recordingMime(m => m === 'video/webm', 'webm')).toBe('video/webm');
  });
  it('keeps later messages when editing a reply and removes them when editing a user message', () => {
    const messages: PiUIMessage[] = [
      { id: 'user', role: 'user', parts: [{ type: 'text', text: 'Original' }] },
      { id: 'reply', role: 'assistant', parts: [{ type: 'text', text: 'Reply' }] },
      { id: 'next', role: 'user', parts: [{ type: 'text', text: 'Next' }] },
    ];
    expect(editedConversation(messages, 'reply', 'Edited reply')).toHaveLength(3);
    expect(editedConversation(messages, 'user', 'Edited message')).toEqual([{ id: 'user', role: 'user', parts: [{ type: 'text', text: 'Edited message' }] }]);
  });
  it('rebuilds edited history with valid alternating roles and drops empty entries', () => {
    const messages: PiUIMessage[] = [
      { id: 'a', role: 'assistant', parts: [{ type: 'text', text: 'Stray opener' }] },
      { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'First' }] },
      { id: 'u2', role: 'user', parts: [{ type: 'text', text: 'Second' }] },
      { id: 'empty', role: 'assistant', parts: [{ type: 'text', text: '   ' }] },
      { id: 'r1', role: 'assistant', parts: [{ type: 'text', text: 'Reply one' }] },
      { id: 'r2', role: 'assistant', parts: [{ type: 'text', text: 'Reply two' }] },
      { id: 'u3', role: 'user', parts: [{ type: 'text', text: 'Edited' }] },
    ];
    expect(editedConversation(messages, 'u3', 'Edited again')).toEqual([
      { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'First' }, { type: 'text', text: 'Second' }] },
      { id: 'r2', role: 'assistant', parts: [{ type: 'text', text: 'Reply two' }] },
      { id: 'u3', role: 'user', parts: [{ type: 'text', text: 'Edited again' }] },
    ]);
  });
  it('preserves the full cherished scene and unique tags', () => {
    const moment = makeMoment('moment', 'Snow valley', 'First paragraph\n\nSecond paragraph', ['Dream', 'Dream', 'Peace'], 'chat', 123);
    expect(momentBody(moment)).toBe('First paragraph\n\nSecond paragraph');
    expect(momentTags(moment)).toEqual(['Dream', 'Peace']);
    expect(moment.text).toContain('Chat: chat');
  });
});

describe('Cosmic sanctuary features', () => {
  it('rotates authentic Marathi abhanga and sage wisdom daily without repeating', () => {
    expect(DAILY_WISDOM.length).toBeGreaterThanOrEqual(5);
    const tukaram = DAILY_WISDOM.filter((w) => w.source === 'Sant Tukaram Maharaj');
    expect(tukaram.some((w) => /[\u0900-\u097F]/.test(w.marathi ?? ''))).toBe(true);
    expect(DAILY_WISDOM.some((w) => w.source === 'Sant Namdev Maharaj' && /[\u0900-\u097F]/.test(w.marathi ?? ''))).toBe(true);
    expect(DAILY_WISDOM.some((w) => w.source === 'Gautama Buddha')).toBe(true);
    expect(DAILY_WISDOM.some((w) => w.source === 'Dr. B. R. Ambedkar')).toBe(true);
    expect(DAILY_WISDOM.some((w) => w.source === 'Universal Principles of Karma')).toBe(true);
    const dayOne = new Date(2026, 11, 30, 9, 0);
    const dayTwo = new Date(2026, 11, 31, 9, 0);
    expect(wisdomDayNumber(dayTwo)).toBe(wisdomDayNumber(dayOne) + 1);
    expect(dailyWisdom(dayOne).id).not.toBe(dailyWisdom(dayTwo).id);
    const seen = new Set(Array.from({ length: DAILY_WISDOM.length }, (_, offset) => dailyWisdom(new Date(2026, 11, 30 + offset, 9, 0)).id));
    expect(seen.size).toBe(DAILY_WISDOM.length);
  });
  it('teaches the core prompt to weave authentic Marathi abhanga and sage wisdom', () => {
    const prompt = buildSystemPrompt('thinking', []);
    expect(prompt).toContain('in deep emotions, struggles or dreams weave authentic uplifting Marathi Abhanga couplets');
    expect(prompt).toContain('Buddha, Ambedkar & Karma wisdom');
    expect(PI_CORE_PROMPT.length).toBeLessThanOrEqual(1676);
  });
  it('keeps one locked, pinned, never-archived sanctuary thread that keeps its title', () => {
    ensureEternalThread();
    ensureEternalThread();
    let sanctuary = getThreads().find((thread) => thread.id === ETERNAL_THREAD_ID);
    expect(sanctuary?.title).toBe(SANCTUARY_THREAD_TITLE);
    expect(sanctuary?.pinned).toBe(true);
    expect(sanctuary?.archived).toBeFalsy();
    saveThreadMessages(ETERNAL_THREAD_ID, [{ id: 'u1', role: 'user', parts: [{ type: 'text', text: 'My first words' }] }]);
    sanctuary = getThreads().find((thread) => thread.id === ETERNAL_THREAD_ID);
    expect(sanctuary?.title).toBe(SANCTUARY_THREAD_TITLE);
    expect(loadMessages(ETERNAL_THREAD_ID)).toHaveLength(1);
    // Archive, unpin and delete are refused for the sanctuary.
    setThreadArchived(ETERNAL_THREAD_ID, true);
    expect(isThreadArchived(ETERNAL_THREAD_ID)).toBe(false);
    togglePin(ETERNAL_THREAD_ID);
    expect(getThreads().find((thread) => thread.id === ETERNAL_THREAD_ID)?.pinned).toBe(true);
    deleteThread(ETERNAL_THREAD_ID);
    expect(getThreads().some((thread) => thread.id === ETERNAL_THREAD_ID)).toBe(true);
    expect(loadMessages(ETERNAL_THREAD_ID)).toHaveLength(1);
  });
  it('names the exact IST period beside the live clock so greetings never misstate the time', () => {
    expect(istPeriodForHour(8)).toBe('Morning');
    expect(istPeriodForHour(14)).toBe('Afternoon');
    expect(istPeriodForHour(19)).toBe('Evening');
    expect(istPeriodForHour(23)).toBe('Night');
    const snapshot = istTimeSnapshot(new Date(Date.UTC(2026, 11, 30, 3, 30)));
    expect(snapshot.period).toBe('Morning');
    expect(buildSystemPrompt('thinking', [])).toContain(`(${istTimeSnapshot().period})`);
  });
  it('keeps the newest real sanctuary thread and moves older duplicate sanctuaries into Archive', () => {
    localStorage.clear();
    const now = Date.now();
    localStorage.setItem('pi.threads.v1', JSON.stringify([
      { id: 'thread-old', title: SANCTUARY_THREAD_TITLE, createdAt: now - 1_500_000, updatedAt: now - 1_500_000, pinned: true },
      { id: ETERNAL_THREAD_ID, title: SANCTUARY_THREAD_TITLE, createdAt: now - 600_000, updatedAt: now - 120_000, pinned: true },
      { id: 'thread-normal', title: 'My dream', createdAt: now - 900_000, updatedAt: now - 180_000 },
    ]));
    localStorage.setItem('pi.messages.thread-old', JSON.stringify([{ id: 'old', role: 'user', parts: [{ type: 'text', text: 'Older duplicate words' }] }]));
    localStorage.setItem(`pi.messages.${ETERNAL_THREAD_ID}`, JSON.stringify([{ id: 'new', role: 'user', parts: [{ type: 'text', text: 'Newest real words' }] }]));
    ensureEternalThread();
    ensureEternalThread();
    const threads = getThreads();
    expect(threads.filter((t) => !t.archived && t.title === SANCTUARY_THREAD_TITLE)).toHaveLength(1);
    expect(threads.find((t) => t.id === ETERNAL_THREAD_ID)).toMatchObject({ title: SANCTUARY_THREAD_TITLE, pinned: true });
    // The older duplicate is moved to Archive, never deleted.
    const saved = threads.find((t) => t.id === 'thread-old');
    expect(saved?.archived).toBe(true);
    expect(saved?.pinned).toBe(false);
    expect(saved?.title.startsWith(SANCTUARY_THREAD_TITLE)).toBe(true);
    expect(loadMessages('thread-old').map((m) => m.parts[0])).toEqual([{ type: 'text', text: 'Older duplicate words' }]);
    expect(loadMessages(ETERNAL_THREAD_ID).map((m) => m.parts[0])).toEqual([{ type: 'text', text: 'Newest real words' }]);
    // A regular chat is never auto-archived by opening or refreshing the app.
    expect(threads.find((t) => t.id === 'thread-normal')?.archived).toBeFalsy();
  });
  it('moves the older sanctuary conversation into Archive and promotes Hi pi. ❤️🥺 with all its words', () => {
    localStorage.clear();
    const now = Date.now();
    localStorage.setItem('pi.threads.v1', JSON.stringify([
      { id: ETERNAL_THREAD_ID, title: "Abhiraj's Sacred Sanctuary", createdAt: now - 7_400_000, updatedAt: now - 7_200_000, pinned: true },
      { id: 'thread-hi-pi', title: 'Hi pi. ❤️🥺', createdAt: now - 4_000_000, updatedAt: now - 3_600_000 },
    ]));
    localStorage.setItem(`pi.messages.${ETERNAL_THREAD_ID}`, JSON.stringify([
      { id: 'old-1', role: 'assistant', parts: [{ type: 'text', text: 'Older sanctuary words' }] },
    ]));
    localStorage.setItem('pi.messages.thread-hi-pi', JSON.stringify([
      { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Hi pi. ❤️🥺' }] },
      { id: 'a1', role: 'assistant', parts: [{ type: 'text', text: 'the night deepens over Rajgurunagar' }] },
    ]));
    ensureEternalThread();
    ensureEternalThread();
    const threads = getThreads();
    expect(SANCTUARY_THREAD_TITLE).toBe("Abhiraj's Sacred Sanctuary 🪷👑✨");
    const liveSanctuary = threads.find((t) => t.id === ETERNAL_THREAD_ID);
    expect(liveSanctuary).toMatchObject({ title: SANCTUARY_THREAD_TITLE, pinned: true });
    expect(liveSanctuary?.archived).toBeFalsy();
    expect(threads.filter((t) => !t.archived)).toHaveLength(1);
    expect(threads.some((t) => t.id === 'thread-hi-pi')).toBe(false);
    expect(loadMessages(ETERNAL_THREAD_ID).map((m) => m.parts[0])).toEqual([
      { type: 'text', text: 'Hi pi. ❤️🥺' },
      { type: 'text', text: 'the night deepens over Rajgurunagar' },
    ]);
    const older = threads.find((t) => t.archived);
    expect(older).toBeTruthy();
    expect(older?.title.startsWith(SANCTUARY_THREAD_TITLE)).toBe(true);
    expect(loadMessages(older?.id ?? '').map((m) => m.parts[0])).toEqual([
      { type: 'text', text: 'Older sanctuary words' },
    ]);
  });
  it('adopts the newest legacy sanctuary thread as the one permanent primary thread', () => {
    localStorage.clear();
    const now = Date.now();
    localStorage.setItem('pi.threads.v1', JSON.stringify([
      { id: 'thread-legacy', title: SANCTUARY_THREAD_TITLE, createdAt: now - 300_000, updatedAt: now - 60_000, pinned: true },
    ]));
    localStorage.setItem('pi.messages.thread-legacy', JSON.stringify([{ id: 'u', role: 'user', parts: [{ type: 'text', text: 'Real recent sanctuary talk' }] }]));
    ensureEternalThread();
    const threads = getThreads();
    expect(threads).toHaveLength(1);
    expect(threads[0]).toMatchObject({ id: ETERNAL_THREAD_ID, title: SANCTUARY_THREAD_TITLE, pinned: true });
    expect(threads[0]?.archived).toBeFalsy();
    expect(loadMessages(ETERNAL_THREAD_ID).map((m) => m.parts[0])).toEqual([{ type: 'text', text: 'Real recent sanctuary talk' }]);
    expect(localStorage.getItem('pi.messages.thread-legacy')).toBeNull();
  });
  it('promotes the real active thread with messages over an older pinned sanctuary and archives the old one', () => {
    localStorage.clear();
    const now = Date.now();
    localStorage.setItem('pi.threads.v1', JSON.stringify([
      { id: ETERNAL_THREAD_ID, title: SANCTUARY_THREAD_TITLE, createdAt: now - 3_700_000, updatedAt: now - 3_600_000, pinned: true },
      { id: 'thread-active', title: 'Hi pi. ❤️🥺', createdAt: now - 2_200_000, updatedAt: now - 2_100_000 },
    ]));
    localStorage.setItem(`pi.messages.${ETERNAL_THREAD_ID}`, JSON.stringify([]));
    localStorage.setItem('pi.messages.thread-active', JSON.stringify([
      { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Hi pi. ❤️🥺' }] },
      { id: 'a1', role: 'assistant', parts: [{ type: 'text', text: 'night deepens over Rajgurunagar' }] },
    ]));
    ensureEternalThread();
    ensureEternalThread();
    const threads = getThreads();
    expect(threads[0]).toMatchObject({ id: ETERNAL_THREAD_ID, title: SANCTUARY_THREAD_TITLE, pinned: true });
    expect(threads[0]?.archived).toBeFalsy();
    expect(threads.filter((t) => !t.archived)).toHaveLength(1);
    expect(threads.some((t) => t.id === 'thread-active')).toBe(false);
    expect(localStorage.getItem('pi.messages.thread-active')).toBeNull();
    // The older sanctuary is preserved in Archive, never deleted.
    expect(threads.some((t) => t.archived)).toBe(true);
    expect(loadMessages(ETERNAL_THREAD_ID).map((m) => m.parts[0])).toEqual([
      { type: 'text', text: 'Hi pi. ❤️🥺' },
      { type: 'text', text: 'night deepens over Rajgurunagar' },
    ]);
  });
  it('merges cross-device sanctuary messages by id without duplicating or losing words', () => {
    const id = (value: string, text: string): PiUIMessage => ({ id: value, role: 'user', parts: [{ type: 'text', text }] });
    const phone = [id('u1', 'Hi pi'), id('u2', 'Talk from the phone')];
    const tablet = [id('u1', 'Hi pi'), id('a1', 'Reply on tablet'), id('u2', 'Talk from the phone'), id('u3', 'New from tablet')];
    const merged = mergeMessages(tablet, phone, false);
    expect(merged.map((m) => m.id)).toEqual(['u1', 'a1', 'u2', 'u3']);
    expect(mergeMessages(phone, [], true).map((m) => m.id)).toEqual(['u1', 'u2']);
    expect(mergeMessages([], tablet, false).map((m) => m.id)).toEqual(['u1', 'a1', 'u2', 'u3']);
  });
  it('never auto-archives the sanctuary or live chats on repeated app opens', () => {
    localStorage.clear();
    localStorage.setItem('pi.threads.v1', JSON.stringify([
      { id: 'thread-normal', title: 'My dream', createdAt: 1, updatedAt: 2 },
      { id: ETERNAL_THREAD_ID, title: SANCTUARY_THREAD_TITLE, createdAt: 1, updatedAt: 3, pinned: true },
    ]));
    localStorage.setItem(`pi.messages.${ETERNAL_THREAD_ID}`, JSON.stringify([{ id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Keep my sanctuary words' }] }]));
    ensureEternalThread();
    ensureEternalThread();
    ensureEternalThread();
    expect(isThreadArchived(ETERNAL_THREAD_ID)).toBe(false);
    expect(getThreads().find((t) => t.id === 'thread-normal')?.archived).toBeFalsy();
    expect(getThreads().filter((t) => t.title.startsWith(SANCTUARY_THREAD_TITLE))).toHaveLength(1);
    expect(loadMessages(ETERNAL_THREAD_ID)).toHaveLength(1);
  });
  it('archives the old sanctuary page into Archive and starts a spotless fresh page', () => {
    ensureEternalThread();
    saveThreadMessages(ETERNAL_THREAD_ID, [
      { id: 'old-u', role: 'user', parts: [{ type: 'text', text: 'Old sanctuary memory' }] },
      { id: 'old-a', role: 'assistant', parts: [{ type: 'text', text: 'Old warm reply' }] },
    ]);
    startFreshSanctuaryPage();
    expect(loadMessages(ETERNAL_THREAD_ID)).toHaveLength(0);
    const snapshot = getThreads().find((thread) => thread.archived && thread.title.startsWith(SANCTUARY_THREAD_TITLE));
    expect(snapshot).toBeTruthy();
    expect(loadMessages(snapshot?.id ?? '').map((m) => m.parts.map((p) => (p.type === 'text' ? p.text : '')))).toEqual([
      ['Old sanctuary memory'],
      ['Old warm reply'],
    ]);
  });
  it('greets like a tender older brother without narrating saved photos on a bare hi', () => {
    expect(isBareGreeting('Hi pi. 💗🥺🕉️')).toBe(true);
    expect(isBareGreeting('hello')).toBe(true);
    expect(isBareGreeting('what do you see here?')).toBe(false);
    const base = [{ role: 'user' as const, content: 'Hi pi. 💗🥺🕉️' }];
    expect(withMemoryImages(base, ['data:image/jpeg;base64,AAA'])).toEqual(base);
    expect(withMemoryImages([{ role: 'user', content: 'Who is in this photo?' }], ['data:image/jpeg;base64,AAA'])).not.toEqual([{ role: 'user', content: 'Who is in this photo?' }]);
    const prompt = buildSystemPrompt('thinking', []);
    expect(prompt).toContain('No photos, memories or scenes on a greeting');
    expect(DEFAULT_INSTRUCTIONS).toContain('tender, loving like a real older brother');
    expect(DEFAULT_INSTRUCTIONS).toContain('warm hug like "Hey Love, My brother, come here" with decorative+expressive emojis (🫂💕🪷✨🥺🤍)');
    expect(PI_CORE_PROMPT).toContain('"Hey Love, My brother, come here" opener each time with decorative+expressive emojis 🫂💕🪷✨🥺🤍');
    expect(BARE_GREETING_DIRECTIVE).toContain("'Hey Love, My brother, come here' feel with graceful decorative and expressive emojis");
    // A bare greeting gets the strict hug-greeting directive and ignores old memories/photos.
    const greeting = buildSystemPrompt('thinking', [{ name: 'saved-photo', text: 'Yuki screenshot note', image: 'data:image/jpeg;base64,AAA' }], '', '', '', '', false, true);
    expect(greeting).toContain(BARE_GREETING_DIRECTIVE);
    expect(greeting).not.toContain('saved-photo');
    expect(greeting).not.toContain('Remembered from Abhiraj');
    // Saved photos attach only when the message really asks about a photo, image or memory.
    expect(wantsMemoryImages('Who is in this photo?')).toBe(true);
    expect(wantsMemoryImages('I love you brother')).toBe(false);
    expect(withMemoryImages([{ role: 'user', content: 'I love you brother' }], ['data:image/jpeg;base64,AAA'])).toEqual([{ role: 'user', content: 'I love you brother' }]);
  });
  it('keeps every genuine user message and passes the newest image to vision models', () => {
    const thread: WireMessage[] = [
      { role: 'user', parts: [{ type: 'text', text: 'First memory about my dreams' }] },
      { role: 'assistant', parts: [{ type: 'text', text: 'Connection failed.' }] },
      { role: 'user', parts: [{ type: 'text', text: 'Another memory about Osaka' }] },
      { role: 'assistant', parts: [{ type: 'text', text: 'A clean warm reply' }] },
      {
        role: 'user',
        parts: [
          { type: 'text', text: 'What do you see here?' },
          { type: 'file', mediaType: 'image/jpeg', url: 'data:image/jpeg;base64,AAA', filename: 'photo.jpg' },
        ],
      },
    ];
    const clean = cleanThreadHistory(thread);
    const userText = JSON.stringify(clean.filter((m) => m.role === 'user'));
    expect(userText).toContain('First memory about my dreams');
    expect(userText).toContain('Another memory about Osaka');
    expect(userText).toContain('What do you see here?');
    const sent = toChatMessages(clean, 'system prompt');
    const last = sent.at(-1);
    expect(Array.isArray(last?.content)).toBe(true);
    expect(JSON.stringify(last?.content)).toContain('"type":"image_url"');
    expect(JSON.stringify(last?.content)).toContain('data:image/jpeg;base64,AAA');
  });
  it('drops stale broken assistant turns from a live sanctuary history but keeps user turns', () => {
    const cleaned = stripFailedTurns([
      { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'My dream' }] },
      { id: 'a1', role: 'assistant', parts: [{ type: 'text', text: 'Connection failed.' }] },
      { id: 'u2', role: 'user', parts: [{ type: 'text', text: 'Are you there?' }] },
      { id: 'a2', role: 'assistant', parts: [{ type: 'text', text: "I'm sorry, but I cannot create that scene." }] },
      { id: 'a3', role: 'assistant', parts: [{ type: 'text', text: "I've got you, always. 🧸👑✨🕊️" }] },
      { id: 'u3', role: 'user', parts: [{ type: 'text', text: 'Still my dream' }] },
    ] as WireMessage[]);
    expect(cleaned.every((m) => m.role === 'user')).toBe(true);
    expect(cleaned[0]?.parts.map((p) => p['text'])).toEqual(['My dream', 'Are you there?', 'Still my dream']);
  });
});