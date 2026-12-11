import { Download, ImagePlus, Loader2, Play, Square, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { downloadBlob, imageGenerationUrl, paintScene, recordingMime, type Atmosphere } from '@/lib/pi/studio';
export function CreativeStudio({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [prompt, setPrompt] = useState(''); const [imageBlob, setImageBlob] = useState<Blob | null>(null); const [imageUrl, setImageUrl] = useState('');
  const [video, setVideo] = useState<Blob | null>(null); const [videoUrl, setVideoUrl] = useState(''); const [working, setWorking] = useState(false); const [error, setError] = useState('');
  const [recording, setRecording] = useState(false); const [progress, setProgress] = useState(0); const [seconds, setSeconds] = useState(6); const [fps, setFps] = useState(60); const [atmosphere, setAtmosphere] = useState<Atmosphere>('snow');
  const [format, setFormat] = useState('auto');
  const canvas = useRef<HTMLCanvasElement>(null); const recorder = useRef<MediaRecorder | null>(null); const controller = useRef<AbortController | null>(null); const capture = useRef<MediaStream | null>(null); const recordingStart = useRef(0); const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!imageBlob) return; const url = URL.createObjectURL(imageBlob); setImageUrl(url); return () => URL.revokeObjectURL(url); }, [imageBlob]);
  useEffect(() => { if (!video) { setVideoUrl(''); return; } const url = URL.createObjectURL(video); setVideoUrl(url); return () => URL.revokeObjectURL(url); }, [video]);
  useEffect(() => { if (!open) { controller.current?.abort(); if (recorder.current?.state === 'recording') recorder.current.stop(); } }, [open]);
  useEffect(() => () => { controller.current?.abort(); if (recorder.current?.state === 'recording') recorder.current.stop(); capture.current?.getTracks().forEach(t => t.stop()); }, []);
  useEffect(() => {
    if (!open || !imageUrl) return; const element = canvas.current; const ctx = element?.getContext('2d'); if (!ctx || !element) return;
    const img = new Image(); let frame = 0; let cancelled = false; let last = 0; const start = performance.now(); const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const color = getComputedStyle(element).getPropertyValue('--sanctuary-glow').trim();
    const draw = (now: number) => {
      if (cancelled) return;
      if (now - last >= 1000 / fps - 1) { last = now; const elapsed = recordingStart.current ? now - recordingStart.current : reduced ? 0 : (now - start) % (seconds * 1000);
        paintScene(ctx, img, elapsed, seconds * 1000, atmosphere, color);
        if (recordingStart.current && elapsed >= seconds * 1000 && recorder.current?.state === 'recording') { recorder.current.stop(); recordingStart.current = 0; }
      }
      frame = requestAnimationFrame(draw);
    };
    img.onload = () => { if (!cancelled) frame = requestAnimationFrame(draw); }; img.onerror = () => setError('The image could not be displayed. Please try another.'); img.src = imageUrl;
    return () => { cancelled = true; cancelAnimationFrame(frame); };
  }, [open, imageUrl, atmosphere, seconds, fps]);
  useEffect(() => { if (!recording) return; const timer = window.setInterval(() => setProgress(Math.min(100, Math.round((performance.now() - recordingStart.current) / (seconds * 10)))), 200); return () => clearInterval(timer); }, [recording, seconds]);
  const generate = async () => {
    setError(''); setWorking(true); controller.current?.abort(); const abort = new AbortController(); controller.current = abort; const timeout = setTimeout(() => abort.abort(), 90000);
    try { const response = await fetch(imageGenerationUrl(prompt, Math.floor(Math.random() * 1000000)), { signal: abort.signal });
      if (!response.ok) throw new Error('The free image service is busy or unavailable. Retry, or use your own photo.');
      const blob = await response.blob(); if (!blob.type.startsWith('image/')) throw new Error('The free service did not return an image. Please retry.');
      setImageBlob(blob); setVideo(null);
    } catch (e) { if (open) setError(e instanceof Error && e.name !== 'AbortError' ? e.message : 'Generation stopped or timed out. Please retry.'); }
    finally { clearTimeout(timeout); setWorking(false); }
  };
  const record = () => {
    const element = canvas.current; if (!element) return; setError('');
    if (!('MediaRecorder' in window) || !element.captureStream) { setError('Video recording is not supported here. Try Chrome or download the image.'); return; }
    const mime = recordingMime(m => MediaRecorder.isTypeSupported(m), format); if (!mime) { setError('This browser cannot export that format. Choose Automatic or WebM.'); return; }
    try { const stream = element.captureStream(fps); capture.current = stream; const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8000000 }); recorder.current = rec; const chunks: Blob[] = [];
      rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      rec.onstop = () => { recordingStart.current = 0; stream.getTracks().forEach(t => t.stop()); setRecording(false); if (chunks.length) setVideo(new Blob(chunks, { type: mime })); else setError('No video frames were recorded. Please retry.'); };
      rec.onerror = () => { recordingStart.current = 0; setError('Recording could not finish. Try 60 FPS.'); stream.getTracks().forEach(t => t.stop()); setRecording(false); };
      setVideo(null); setProgress(0); recordingStart.current = performance.now(); setRecording(true); rec.start(250);
    } catch { setError('Could not start recording. Try 60 FPS in Chrome.'); }
  };
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-2xl overflow-y-auto rounded-lg p-5"><DialogTitle className="font-serif text-xl">🎨 Image & 🎬 Video Studio</DialogTitle><DialogDescription>Imagine a scene, then bring it into motion.</DialogDescription>
    <Textarea aria-label="Scene description" placeholder="A quiet snowy valley, lanterns, and a glowing lotus…" value={prompt} onChange={e => setPrompt(e.target.value)} maxLength={1500}/>
    <p className="text-xs text-muted-foreground">Generation sends this description to Pollinations, an external service. Do not include private details. No paid key is used; availability may vary.</p>
    <div className="flex flex-wrap gap-2"><Button disabled={working || recording || !prompt.trim()} onClick={() => void generate()}>{working ? <Loader2 className="animate-spin"/> : <ImagePlus/>}{working ? 'Creating…' : 'Generate image'}</Button><Button variant="outline" disabled={working || recording} onClick={() => input.current?.click()}><Upload/>Use photo</Button><input type="file" accept="image/*" hidden ref={input} onChange={e => { const file = e.target.files?.[0]; if (file) { setImageBlob(file); setVideo(null); setError(''); } e.target.value = ''; }}/></div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {imageUrl && <><canvas ref={canvas} width={1280} height={720} className="aspect-video w-full rounded-lg bg-surface" aria-label="Cinematic scene preview"/>
      <div className="grid grid-cols-2 gap-2"><label className="space-y-1 text-xs text-muted-foreground">Atmosphere<Select disabled={recording} value={atmosphere} onValueChange={v => setAtmosphere(v as Atmosphere)}><SelectTrigger aria-label="Scene atmosphere"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="none">None</SelectItem><SelectItem value="snow">Snow</SelectItem><SelectItem value="light">Golden light</SelectItem></SelectContent></Select></label><label className="space-y-1 text-xs text-muted-foreground">Duration<Select disabled={recording} value={String(seconds)} onValueChange={v => setSeconds(Number(v))}><SelectTrigger aria-label="Clip duration"><SelectValue/></SelectTrigger><SelectContent>{[6, 10, 15].map(n => <SelectItem key={n} value={String(n)}>{n} seconds</SelectItem>)}</SelectContent></Select></label><label className="space-y-1 text-xs text-muted-foreground">Frame rate<Select disabled={recording} value={String(fps)} onValueChange={v => setFps(Number(v))}><SelectTrigger aria-label="Clip frame rate"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="60">60 FPS</SelectItem><SelectItem value="120">120 FPS</SelectItem></SelectContent></Select></label><label className="space-y-1 text-xs text-muted-foreground">Download format<Select disabled={recording} value={format} onValueChange={setFormat}><SelectTrigger aria-label="Clip download format"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="auto">Automatic</SelectItem><SelectItem value="webm">WebM</SelectItem><SelectItem value="mp4">MP4</SelectItem></SelectContent></Select></label></div>
      <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => { if (imageBlob) downloadBlob(imageBlob, `pi-dream.${imageBlob.type.includes('png') ? 'png' : 'jpg'}`); }}><Download/>Image</Button><Button onClick={recording ? () => recorder.current?.stop() : record}>{recording ? <Square/> : <Play/>}{recording ? `Stop · ${progress}%` : 'Create cinematic clip'}</Button></div><p className="text-xs text-muted-foreground">Camera motion animates the still image; this is not generative video. Achieved frame rate depends on your device.</p>
    </>}
    {videoUrl && video && <><video src={videoUrl} controls playsInline className="aspect-video w-full rounded-lg" aria-label="Recorded cinematic clip"/><Button variant="soft" onClick={() => downloadBlob(video, video.type.includes('mp4') ? 'pi-dream.mp4' : 'pi-dream.webm')}><Download/>Download clip</Button></>}
  </DialogContent></Dialog>;
}
