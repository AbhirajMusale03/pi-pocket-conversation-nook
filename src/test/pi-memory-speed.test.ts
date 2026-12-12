import { afterEach, expect, it, vi } from 'vitest';
import { memoryContext } from '@/lib/pi/memory-client';
import { chunkText, selectMemoryContext } from '@/lib/pi/memory-index';

afterEach(() => vi.unstubAllGlobals());

it('does not start a worker before a reply with an empty memory vault', async () => {
  const worker = vi.fn();
  vi.stubGlobal('Worker', worker);
  await expect(memoryContext([], 'Hello')).resolves.toEqual([]);
  expect(worker).not.toHaveBeenCalled();
});

it('retains style preferences without starting an unnecessary retrieval worker', async () => {
  const worker = vi.fn();
  vi.stubGlobal('Worker', worker);
  await expect(memoryContext([{ id: 'style', name: 'Rhythm', text: 'Keep spacious paragraphs', kind: 'text', purpose: 'style', addedAt: 123 }], 'Hello')).resolves.toEqual([{ name: 'Style reference: Rhythm', text: 'Keep spacious paragraphs' }]);
  expect(worker).not.toHaveBeenCalled();
});

it('indexes and retrieves a unique detail from the last of 6200 page-sized sections', () => {
  const text = Array.from({ length: 6200 }, (_, i) => `Page ${i + 1}\n${'Quiet memory of the valley. '.repeat(80)}${i === 6199 ? 'The sapphire lantern belongs to Arunika.' : ''}`).join('\n\n');
  const chunks = chunkText(text);
  expect(chunks.join('')).toContain('The sapphire lantern belongs to Arunika.');
  const selected = selectMemoryContext([{ id: 'archive', name: 'Long archive', kind: 'text', addedAt: 123, text, chunks, pages: 6200 }], 'Who owns the sapphire lantern?');
  expect(selected.some(item => item.text.includes('The sapphire lantern belongs to Arunika.'))).toBe(true);
});