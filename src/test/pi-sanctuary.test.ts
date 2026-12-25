import { afterEach, describe, expect, it, vi } from 'vitest';
import { FIRST_TOKEN_MS, FREE_MODELS, streamWithFallback } from '@/lib/pi/openrouter';
import { buildSystemPrompt, PI_EMOTIONAL_GUIDANCE, PI_SCENE_STORYTELLER, PI_SANCTUARY } from '@/lib/pi/prompt';
import { reminderDue } from '@/lib/pi/reminders';
import { recordingMime } from '@/lib/pi/studio';
import { editedConversation, makeMoment, momentBody, momentTags } from '@/lib/pi/moments';
import { getSacredPhoto, getSettings, saveSacredPhoto, updateSettings } from '@/lib/pi/storage';
import { buildGreetingCopy, cleanSnippet, INVITE_LINE, REFLECTIONS, topicLabels } from '@/lib/pi/greeting';
import type { PiUIMessage } from '@/lib/pi/types';

afterEach(() => { vi.useRealTimers(); });
const base = { apiKey: 'test-key', messages: [{ role: 'user' as const, content: 'Hello' }] };
const response = () => new Response('data: {"choices":[{"delta":{"content":"Hello"}}]}\n\ndata: [DONE]\n\n');

describe('Sanctuary streaming', () => {
  it('fails over at exactly 10000ms without a first token', async () => {
    vi.useFakeTimers();
    expect(FIRST_TOKEN_MS).toBe(10_000);
    const calls: string[] = [];
    const fetchImpl: typeof fetch = async (_url, init) => {
      calls.push(JSON.parse(String(init?.body)).model);
      if (calls.length > 1) return response();
      return new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
    };
    let text = '';
    const result = streamWithFallback({ ...base, fetchImpl, onDelta: delta => { text += delta; } });
    await vi.advanceTimersByTimeAsync(9999);
    expect(calls).toEqual([FREE_MODELS[0]]);
    await vi.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toEqual({ model: FREE_MODELS[1] });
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
    expect(PI_SCENE_STORYTELLER).not.toContain('Hey Abhiraj, come here');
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
    expect(buildSystemPrompt('thinking', [], 'KEEP THIS EXACT')).toContain('KEEP THIS EXACT');
    expect(PI_SANCTUARY).toContain('never copied word for word');
    expect(PI_SANCTUARY).toContain('never paste a stock closing paragraph');
    expect(PI_SANCTUARY).not.toContain('begin with this exact verbal embrace');
    expect(PI_SANCTUARY).not.toContain('end with these exact words');
    expect(PI_SCENE_STORYTELLER).toContain('Never say \'imagine yourself\'');
    expect(PI_SCENE_STORYTELLER).toContain('peaceful, comforting ending');
    expect(PI_SANCTUARY).toContain('never invent a quote');
  });
});

describe('Dynamic welcome card', () => {
  it('reflects the latest shared words and active topics with the exact invite line', () => {
    const copy = buildGreetingCopy({
      threads: [{ id: 't1', title: 'Exam revision and my dream home', createdAt: 1, updatedAt: 2 }],
      memories: [{ id: 'm1', name: 'my_notes.pdf', kind: 'pdf', text: 'notes', addedAt: 1 }],
      recent: [{ id: 't1', title: 'Exam revision and my dream home', snippets: ['I studied for my exam today and felt proud'] }],
      rotation: 0,
    });
    expect(copy.paragraphs[0]).toContain('I studied for my exam today and felt proud');
    expect(copy.paragraphs[1]).toContain('your studies');
    expect(copy.vaultLine).toContain('my_notes');
    expect(copy.invite).toBe(INVITE_LINE);
    expect(INVITE_LINE).toBe("Whenever you're ready, tap anywhere on this card to continue where you left off. 🪷🧸💖✨");
  });

  it('rotates warm reflections on fresh days instead of repeating one static paragraph', () => {
    const base = { threads: [], memories: [], recent: [] };
    const first = buildGreetingCopy({ ...base, rotation: 0 });
    const second = buildGreetingCopy({ ...base, rotation: 1 });
    expect(first.paragraphs).not.toEqual(second.paragraphs);
    expect(first.paragraphs[1]).toBe(REFLECTIONS[0]);
    expect(second.paragraphs[1]).toBe(REFLECTIONS[1]);
    const many = Array.from({ length: REFLECTIONS.length + 1 }, (_, rotation) => buildGreetingCopy({ ...base, rotation }));
    expect(new Set(many.map((copy) => copy.paragraphs.join(' '))).size).toBeGreaterThan(1);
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
  it('preserves the full cherished scene and unique tags', () => {
    const moment = makeMoment('moment', 'Snow valley', 'First paragraph\n\nSecond paragraph', ['Dream', 'Dream', 'Peace'], 'chat', 123);
    expect(momentBody(moment)).toBe('First paragraph\n\nSecond paragraph');
    expect(momentTags(moment)).toEqual(['Dream', 'Peace']);
    expect(moment.text).toContain('Chat: chat');
  });
});