import { Volume2, VolumeX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { startAmbience, type Ambience } from '@/lib/pi/ambient';
export function CalmAudio() {
  const [mood, setMood] = useState<Ambience>('off'); const [volume, setVolume] = useState(0.08);
  const audio = useRef<Awaited<ReturnType<typeof startAmbience>> | null>(null);
  const generation = useRef(0);
  useEffect(() => () => { generation.current++; audio.current?.stop(); }, []);
  const change = async (value: Ambience) => {
    const id = ++generation.current; audio.current?.stop(); audio.current = null; setMood(value);
    if (value === 'off') return;
    try { const next = await startAmbience(value, volume); if (id !== generation.current) next.stop(); else audio.current = next; }
    catch { setMood('off'); toast.error('Audio could not start. Tap again to retry.'); }
  };
  return <Popover><PopoverTrigger asChild><Button variant="quiet" size="icon" aria-label="Calm Audio" title="Calm Audio" aria-pressed={mood !== 'off'}>{mood === 'off' ? <VolumeX/> : <Volume2/>}</Button></PopoverTrigger>
    <PopoverContent className="w-60 space-y-3"><h3 className="font-serif">🌿 Calm Audio</h3><Select value={mood} onValueChange={v => void change(v as Ambience)}><SelectTrigger aria-label="Ambient sound"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="off">Off</SelectItem><SelectItem value="rain">Gentle rain</SelectItem><SelectItem value="wind">Winter wind</SelectItem><SelectItem value="fire">Fireplace crackle</SelectItem></SelectContent></Select><label className="block text-xs text-muted-foreground">Volume<input aria-label="Ambient volume" type="range" min="0" max="0.3" step="0.01" value={volume} className="mt-2 w-full accent-primary" onChange={e => { const v = Number(e.target.value); setVolume(v); audio.current?.volume(v); }}/></label></PopoverContent>
  </Popover>;
}
