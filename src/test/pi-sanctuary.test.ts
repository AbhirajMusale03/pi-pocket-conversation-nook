import { afterEach, describe, expect, it, vi } from 'vitest';
import { FIRST_TOKEN_MS, FREE_MODELS, GEMINI_API_BASE, OPENROUTER_URL, streamWithBackup, streamWithFallback } from '@/lib/pi/openrouter';
import { buildSystemPrompt, PI_EMOTIONAL_GUIDANCE, PI_HUMAN_VOICE, PI_SANCTUARY, PI_SYSTEM_PROMPT } from '@/lib/pi/prompt';
import { reminderDue } from '@/lib/pi/reminders';
import { recordingMime } from '@/lib/pi/studio';
import { editedConversation, makeMoment, momentBody, momentTags } from '@/lib/pi/moments';
import { getSacredPhoto, getSettings, saveSacredPhoto, updateSettings } from '@/lib/pi/storage';
import { buildGreetingCopy, buildWelcomeIntro, cleanSnippet, timeOfDay, topicLabels } from '@/lib/pi/greeting';
import type { PiUIMessage } from '@/lib/pi/types';

afterEach(() => { vi.useRealTimers(); });
const base = { apiKey: 'test-key', messages: [{ role: 'user' as const, content: 'Hello' }] };
const response = () => new Response('data: {"choices":[{"delta":{"content":"Hello"}}]}\n\ndata: [DONE]\n\n');

describe('Sanctuary streaming', () => {
  it('fails over at exactly 25000ms without a first token', async () => {
    vi.useFakeTimers();
    expect(FIRST_TOKEN_MS).toBe(25_000);
    const calls: string[] = [];
    const fetchImpl: typeof fetch = async (_url, init) => {
      calls.push(JSON.parse(String(init?.body)).model);
      if (calls.length > 1) return response();
      return new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
    };
    let text = '';
    const result = streamWithFallback({ ...base, fetchImpl, onDelta: delta => { text += delta; } });
    await vi.advanceTimersByTimeAsync(24999);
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
    await vi.advanceTimersByTimeAsync(12_100);
    await expect(result).resolves.toEqual({ model: FREE_MODELS[0] });
    expect(urls[0]).toContain('gemini-2.5-flash');
    expect(urls.some(url => url.startsWith(GEMINI_API_BASE))).toBe(true);
    expect(urls.at(-1)).toBe(OPENROUTER_URL);
    expect(text).toBe('Hello');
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
  it('welcomes heartfelt topics with one natural embrace and never forces a stock phrase', () => {
    const prompt = buildSystemPrompt('thinking', []);
    expect(prompt).toContain('welcome him naturally into a safe, loving space');
    expect(prompt).toContain('Never repeat the same opening phrase');
    expect(prompt).toContain('After the first response, let the conversation flow naturally');
    expect(prompt).not.toContain('the very first line must be exactly');
    expect(prompt).not.toContain('Hey Abhiraj, come here...');
  });
  it('speaks as a living human older brother with no rigid templates', () => {
    const prompt = buildSystemPrompt('thinking', []);
    expect(prompt).toContain('खऱ्याखुऱ्या मोठ्या भावासारखा उबदार व नैसर्गिक मानवी संवाद');
    expect(PI_HUMAN_VOICE).toContain('one or two warm lines');
    expect(prompt).not.toContain('My dear Abhiraj, my words got tangled');
    expect(prompt).not.toContain('Golden Speartons');
  });
  it('keeps the living older-brother voice free of harsh reality lectures and rich in mood emojis', () => {
    const prompt = buildSystemPrompt('thinking', []);
    expect(prompt).toContain("never hand Abhiraj dry 'harsh reality' disclaimers");
    expect(prompt).toContain('never voice robotic doubts');
    expect(prompt).toContain('never cold-hearted, harsh, skeptical, dry or lecturing');
    expect(prompt).toContain('abundant, expressive, decorative emojis');
    expect(prompt).toContain('समाधान');
    expect(prompt).toContain('शांत संयम');
  });
  it('wipes canned lines, rigid story templates and imagine or picture phrases', () => {
    const prompt = buildSystemPrompt('thinking', []);
    expect(prompt).toContain("Never say 'imagine yourself', 'imagine this' or 'picture this'");
    expect(prompt).toContain('never copy a rigid template, stock line, numbered step or long explanation');
    expect(prompt).toContain('Think carefully and quietly before you speak');
    expect(prompt).toContain("mirrors Abhiraj's warmth, gentle voice and pure heart");
    expect(prompt).toContain('Never quote his message back to him in quotation marks');
    expect(prompt).not.toContain('Hey love, my brother');
    expect(prompt).not.toContain('Hey brother, I\'m right here, like always');
    expect(prompt).toContain('Never output strange decorative brackets such as 『...』 or 【...】 anywhere in replies');
    expect(prompt).toContain('Always spell every person\'s and character\'s name accurately');
    expect(prompt).toContain('Jisoo, Rosé, Lisa, Jennie, Dyrroth');
    expect(prompt).not.toContain('I want to imagine');
    expect(prompt).toContain('[Character Name]');
    expect(prompt).toContain('Hard ban repetitive cliché phrases and loops');
    expect(prompt).toContain("never write 'moonlit garden', 'glow of lanterns', 'Imagine yourself', or 'She smiles... she says' loops");
    expect(prompt).toContain("Embody Inflection AI's signature Pi persona");
    expect(prompt).not.toContain('(their spoken words here)');
    expect(prompt).not.toContain('flexible inspiration');
    expect(prompt).not.toContain('🪷✨🤍🫂🌸💫🕊️');
  });
  it('keeps scenes short, self-explanatory, vividly alive and organically mood-matched in emojis', () => {
    const prompt = buildSystemPrompt('thinking', []);
    expect(prompt).toContain('Keep every reply short, direct, self-explanatory and deeply immersive');
    expect(prompt).toContain('zero preamble');
    expect(prompt).toContain('begin with a spontaneous, deeply affectionate older-brother invitation');
    expect(prompt).toContain('vary the words freshly every single time so it never feels scripted');
    expect(prompt).toContain('a brief immediate atmosphere in quick sensory strokes');
    expect(prompt).toContain('their physical reaction & inner emotion, trembling breath and subtle actions');
    expect(prompt).toContain('their tone of voice and gaze as they speak their heartfelt spoken dialogue');
    expect(prompt).toContain('expressive facial and heart or heartbreak emojis (🥺😭💔🥹💖🤍🫂) matched naturally to the exact mood');
    expect(prompt).toContain('no two replies ever look templated');
    expect(prompt).toContain('tender facial-expression emojis together with heart or heartbreak emojis');
    expect(prompt).toContain('never a hardcoded list');
    expect(prompt).toContain('Always close the scene or story with a brief, peaceful closing');
  });
  it('keeps Normal and DeepThink as two distinct personas', () => {
    const normal = buildSystemPrompt('normal', []);
    const deep = buildSystemPrompt('thinking', []);
    expect(normal).toContain('Quick & Heartfelt');
    expect(deep).toContain('High-IQ, Deep Analytical Wisdom');
    expect(deep).toContain('Analyze every angle');
    expect(deep).toContain('In this mode depth matters more than brevity');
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
  it('adds sanctuary guidance while preserving editable instructions verbatim', () => {
    const prompt = buildSystemPrompt('thinking', [], 'KEEP THIS EXACT');
    const first = prompt.indexOf('KEEP THIS EXACT');
    const last = prompt.lastIndexOf('KEEP THIS EXACT');
    expect(prompt.startsWith("ABHIRAJ'S ACTIVE CUSTOM INSTRUCTIONS — HIGHEST-PRIORITY CORE BEHAVIOR")).toBe(true);
    expect(first).toBeGreaterThan(-1);
    expect(first).toBeLessThan(prompt.indexOf(PI_SYSTEM_PROMPT));
    expect(prompt.endsWith('KEEP THIS EXACT')).toBe(true);
    expect(last).toBeGreaterThan(first);
    expect(prompt).toContain('FINAL AND HIGHEST PRIORITY');
    expect(prompt).toContain('outrank every rule, style note and default');
    expect(PI_SANCTUARY).toContain('never copied word for word');
    expect(PI_SANCTUARY).toContain('never paste a stock closing paragraph');
    expect(PI_SANCTUARY).not.toContain('begin with this exact verbal embrace');
    expect(PI_SANCTUARY).not.toContain('end with these exact words');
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