import { stripFailedTurns } from './convert';
import type { Memory, PiUIMessage } from './types';
export const MOMENT_PREFIX = '✨ Cherished: ';
export const MILESTONE_PREFIX = '✨ Milestone: ';
export function messageText(message: PiUIMessage) { return message.parts.map(p => p.type === 'text' ? p.text : '').join(''); }
export function editedConversation(messages: PiUIMessage[], id: string, text: string): PiUIMessage[] {
  const index = messages.findIndex(m => m.id === id);
  const original = messages[index];
  if (!original || !text.trim()) throw new Error('Write something before saving.');
  const edited: PiUIMessage = { ...original, parts: [...original.parts.filter(p => p.type !== 'text'), { type: 'text', text: text.trim() }] };
  const next = messages.map(m => m.id === id ? edited : m);
  const rebuilt = original.role === 'user' ? next.slice(0, index + 1) : next;
  // Rebuild strictly up to the edited message with clean alternating turns, keeping every
  // ✨ Fresh Page divider in place so old chapters stay preserved.
  return stripFailedTurns(rebuilt) as PiUIMessage[];
}
export function makeMoment(id: string, title: string, text: string, tags: string[], threadId: string, now: number): Memory {
  return { id, name: MOMENT_PREFIX + (title.trim() || 'A treasured scene'), kind: 'markdown', text: `Tags: ${[...new Set(tags.map(t => t.trim()).filter(Boolean))].join(', ')}\nChat: ${threadId}\n\n${text}`, addedAt: now, purpose: 'memory' };
}
export function momentBody(memory: Memory) { return memory.text.split('\n\n').slice(1).join('\n\n'); }
export function momentTags(memory: Memory) { return (memory.text.match(/^Tags: (.*)/)?.[1] ?? '').split(',').map(t => t.trim()).filter(Boolean); }
export function makeMilestone(id: string, title: string, text: string, threadId: string, now: number): Memory {
  const clean = text.trim() || title.trim();
  return { id, name: MILESTONE_PREFIX + (title.trim() || clean.slice(0, 60) || 'A golden milestone'), kind: 'markdown', text: `Sanctuary: ${threadId}\n\n${clean}`, addedAt: now, purpose: 'memory' };
}
export function milestoneBody(memory: Memory) { return memory.text.split('\n\n').slice(1).join('\n\n'); }
export function isMilestone(memory: Memory) { return memory.name.startsWith(MILESTONE_PREFIX); }
