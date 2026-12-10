import { ArrowRight, Download, Search, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { useNavigate } from '@tanstack/react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { deleteCloudItem } from '@/lib/pi/cloud-sync';
import { MOMENT_PREFIX, momentBody, momentTags } from '@/lib/pi/moments';
import { removeMemory, saveDraft, useMemories } from '@/lib/pi/storage';
import { downloadBlob } from '@/lib/pi/studio';
export function CherishedMoments({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState(''); const navigate = useNavigate();
  const moments = useMemories().filter(m => m.name.startsWith(MOMENT_PREFIX));
  const filtered = moments.filter(m => `${m.name} ${m.text}`.toLowerCase().includes(query.toLowerCase()));
  return <div className="space-y-4"><div className="relative"><Search className="absolute left-3 top-3 size-4 text-muted-foreground"/><Input aria-label="Search cherished moments" placeholder="Search scenes or tags…" value={query} onChange={e => setQuery(e.target.value)} className="pl-9"/></div>
    {!moments.length && <p className="font-serif text-sm text-muted-foreground">Your cherished scenes will bloom here. 🪷</p>}
    {!!moments.length && !filtered.length && <p className="text-sm text-muted-foreground">No matching moments.</p>}
    <ol className="space-y-5 border-l border-sanctuary-gold/40 pl-4">{filtered.map(m => <li key={m.id} className="space-y-2"><time className="text-xs text-muted-foreground">{new Date(m.addedAt).toLocaleDateString()}</time><h4 className="font-serif font-semibold">{m.name.slice(MOMENT_PREFIX.length)}</h4><div className="flex flex-wrap gap-2">{momentTags(m).map(tag => <span key={tag} className="text-xs text-forest-soft">#{tag}</span>)}</div><p className="max-h-48 overflow-y-auto whitespace-pre-wrap font-serif text-sm leading-relaxed">{momentBody(m)}</p><div className="flex gap-1"><Button variant="soft" size="sm" onClick={() => {
      const thread = m.text.match(/\nChat: (.+)/)?.[1]; if (!thread) return;
      saveDraft(thread, `Continue this cherished scene with me:\n\n${momentBody(m)}`); onClose(); void navigate({ to: '/chat/$threadId', params: { threadId: thread } });
    }}><ArrowRight/>Continue scene</Button><Button variant="quiet" size="icon-sm" aria-label={`Download ${m.name}`} onClick={() => downloadBlob(new Blob([m.text], { type: 'text/markdown' }), 'pi-cherished-scene.md')}><Download/></Button><Button variant="quiet" size="icon-sm" aria-label={`Delete ${m.name}`} onClick={async () => { if (!confirm('Remove this cherished moment?')) return; try { await deleteCloudItem('memories', m.id); await removeMemory(m.id); } catch { toast.error('Could not remove the moment. Please retry.'); } }}><Trash2/></Button></div></li>)}</ol></div>;
}
