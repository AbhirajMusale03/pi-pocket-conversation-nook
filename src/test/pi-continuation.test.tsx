import { fireEvent, render, screen, cleanup } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { makeMoment } from '@/lib/pi/moments';
import { CherishedMoments } from '@/components/pi/CherishedMoments';

vi.mock('@/lib/pi/storage', () => ({
  useMemories: () => [makeMoment('keepsake', 'Snow valley', 'My original scene', ['Peace'], 'original-chat', 123)],
  removeMemory: vi.fn(),
}));
vi.mock('@/lib/pi/cloud-sync', () => ({ deleteCloudItem: vi.fn() }));
afterEach(cleanup);

it('continues the complete cherished scene in its original chat through the composer callback', () => {
  const onContinue = vi.fn();
  const onClose = vi.fn();
  render(<CherishedMoments onClose={onClose} onContinue={onContinue} />);
  fireEvent.click(screen.getByRole('button', { name: 'Continue scene' }));
  expect(onContinue).toHaveBeenCalledWith('original-chat', 'Continue this cherished scene with me:\n\nMy original scene');
  expect(onClose).toHaveBeenCalledOnce();
});