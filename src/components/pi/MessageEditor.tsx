import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { messageText } from '@/lib/pi/moments';
import type { PiUIMessage } from '@/lib/pi/types';
export function MessageEditor({ message, onClose, onSave }: { message: PiUIMessage | null; onClose: () => void; onSave: (text: string) => Promise<void> }) {
  const [text, setText] = useState(''); const [saving, setSaving] = useState(false); const [error, setError] = useState('');
  useEffect(() => { setText(message ? messageText(message) : ''); setError(''); }, [message]);
  return <Dialog open={!!message} onOpenChange={v => { if (!v && !saving) onClose(); }}><DialogContent className="w-[calc(100%-2rem)] max-w-2xl rounded-lg"><DialogTitle className="font-serif">{message?.role === 'user' ? 'Edit your message' : 'Refine Pi’s reply'}</DialogTitle><DialogDescription>{message?.role === 'user' ? 'Replies after this message will be replaced with a fresh response.' : 'Your refined reply is saved in this chat and Cherished Moments.'}</DialogDescription><Textarea aria-label="Edit message text" className="max-h-[55dvh] min-h-56 font-serif leading-relaxed" value={text} onChange={e => setText(e.target.value)}/>{error && <p role="alert" className="text-sm text-destructive">{error}</p>}<div className="flex justify-end gap-2"><Button variant="quiet" disabled={saving} onClick={onClose}>Cancel</Button><Button disabled={saving || !text.trim()} onClick={async () => { setSaving(true); setError(''); try { await onSave(text); onClose(); } catch (e) { setError(e instanceof Error ? e.message : 'Could not save. Please retry.'); } finally { setSaving(false); } }}>{saving ? 'Saving…' : message?.role === 'user' ? 'Save & regenerate' : 'Save reply'}</Button></div></DialogContent></Dialog>;
}
