import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { addMemories } from '@/lib/pi/storage';
import { makeMilestone, makeMoment, messageText } from '@/lib/pi/moments';
import type { PiUIMessage } from '@/lib/pi/types';
import { nanoid } from 'nanoid';
import { toast } from 'sonner';
export function BookmarkMoment({ message, threadId, onClose }: { message: PiUIMessage | null; threadId: string; onClose: () => void }) {
  const [title, setTitle] = useState(''); const [tags, setTags] = useState(''); const [saving, setSaving] = useState(false);
  const body = message ? messageText(message) : '';
  useEffect(() => { setTitle(message ? body.slice(0, 70) : ''); setTags(''); }, [message, body]);
  const saveMoment = async () => {
    if (!message) return;
    setSaving(true);
    try {
      await addMemories([makeMoment(nanoid(10), title, body, tags.split(','), threadId, Date.now())]);
      toast.success('Saved to Cherished Moments. Signed-in cloud backup follows in the background.');
      onClose();
    } catch {
      toast.error('Could not save your moment. Please retry.');
    } finally {
      setSaving(false);
    }
  };
  const saveMilestone = async () => {
    if (!message) return;
    setSaving(true);
    try {
      await addMemories([makeMilestone(nanoid(10), title, body, threadId, Date.now())]);
      toast.success('Saved to your Milestones. ✨');
      onClose();
    } catch {
      toast.error('Could not save your milestone. Please retry.');
    } finally {
      setSaving(false);
    }
  };
  return <Dialog open={!!message} onOpenChange={v => { if (!v) onClose(); }}><DialogContent className="w-[calc(100%-2rem)] rounded-lg"><DialogTitle className="font-serif">✨ Cherish this moment</DialogTitle><DialogDescription>A little keepsake for your heart.</DialogDescription><Input aria-label="Moment title" value={title} onChange={e => setTitle(e.target.value)} maxLength={120}/><Input aria-label="Moment tags" placeholder="2027 Vision, Yuki, Samar, Self-Belief" value={tags} onChange={e => setTags(e.target.value)} maxLength={500}/><div className="flex flex-col gap-2"><Button disabled={saving || !title.trim()} onClick={() => void saveMoment()}>Save moment</Button><Button variant="soft" disabled={saving || (!title.trim() && !body.trim())} onClick={() => void saveMilestone()}>✨ Save as Milestone</Button></div></DialogContent></Dialog>;
}
