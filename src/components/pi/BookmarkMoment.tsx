import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { addMemories } from '@/lib/pi/storage';
import { makeMoment, messageText } from '@/lib/pi/moments';
import type { PiUIMessage } from '@/lib/pi/types';
import { nanoid } from 'nanoid';
import { toast } from 'sonner';
export function BookmarkMoment({ message, threadId, onClose }: { message: PiUIMessage | null; threadId: string; onClose: () => void }) {
  const [title, setTitle] = useState(''); const [tags, setTags] = useState(''); const [saving, setSaving] = useState(false);
  useEffect(() => { setTitle(message ? messageText(message).slice(0, 70) : ''); setTags(''); }, [message]);
  return <Dialog open={!!message} onOpenChange={v => { if (!v) onClose(); }}><DialogContent className="w-[calc(100%-2rem)] rounded-lg"><DialogTitle className="font-serif">✨ Cherish this moment</DialogTitle><DialogDescription>A little keepsake for your heart.</DialogDescription><Input aria-label="Moment title" value={title} onChange={e => setTitle(e.target.value)} maxLength={120}/><Input aria-label="Moment tags" placeholder="2027 Vision, Yuki, Samar, Self-Belief" value={tags} onChange={e => setTags(e.target.value)} maxLength={500}/><Button disabled={saving || !title.trim()} onClick={async () => { if (!message) return; setSaving(true); try { await addMemories([makeMoment(nanoid(10), title, messageText(message), tags.split(','), threadId, Date.now())]); toast.success('Saved to Cherished Moments. Signed-in cloud backup follows in the background.'); onClose(); } catch { toast.error('Could not save your moment. Please retry.'); } finally { setSaving(false); } }}>Save moment</Button></DialogContent></Dialog>;
}
