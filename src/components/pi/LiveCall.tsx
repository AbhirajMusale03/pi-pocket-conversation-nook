import { Mic, PhoneOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { speak } from '@/lib/pi/speech';
type Recognition = { lang: string; continuous: boolean; interimResults: boolean; start: () => void; stop: () => void; abort: () => void; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null };
export function LiveCall({ open, onOpenChange, busy, reply, replyId, chatError, onSend, onStop }: { open: boolean; onOpenChange: (open: boolean) => void; busy: boolean; reply: string; replyId: string; chatError: boolean; onSend: (text: string) => void; onStop: () => void }) {
  const [active, setActive] = useState(false); const [phase, setPhase] = useState('Ready when you are'); const [error, setError] = useState(''); const [transcript, setTranscript] = useState('');
  const recognition = useRef<Recognition | null>(null); const stopSpeech = useRef<(() => void) | null>(null); const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef({ busy, onSend }); latest.current = { busy, onSend }; const enabled = useRef(false); const awaiting = useRef(false); const speaking = useRef(false); const previous = useRef('');
  const end = () => { const pending = enabled.current && latest.current.busy; enabled.current = false; awaiting.current = false; speaking.current = false; clearTimeout(timer.current); recognition.current?.abort(); stopSpeech.current?.(); if (pending) onStop(); setActive(false); setPhase('Call ended'); };
  const listen = () => {
    if (!enabled.current || latest.current.busy || awaiting.current || speaking.current) return;
    const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }; const Constructor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Constructor) { setError('Live voice is not supported here. Try Chrome on Android.'); end(); return; }
    const rec = new Constructor(); recognition.current = rec; rec.lang = navigator.language || 'en-IN'; rec.continuous = false; rec.interimResults = false;
    rec.onresult = e => { const text = e.results[0]?.[0]?.transcript; if (!text || !enabled.current) return; awaiting.current = true; setTranscript(text); setPhase('Pi is listening to your heart…'); latest.current.onSend(text); };
    rec.onend = () => { if (enabled.current && !awaiting.current && !speaking.current) timer.current = setTimeout(listen, 600); };
    rec.onerror = e => { if (e.error === 'no-speech' || e.error === 'aborted') return; setError(e.error === 'not-allowed' ? 'Microphone permission was denied.' : 'Voice recognition stopped. Tap Start to retry.'); end(); };
    try { rec.start(); setPhase('Listening…'); } catch { setError('Could not start your microphone. Tap Start to retry.'); end(); }
  };
  useEffect(() => { if (!open) end(); return () => { enabled.current = false; clearTimeout(timer.current); recognition.current?.abort(); stopSpeech.current?.(); }; }, [open]);
  useEffect(() => {
    if (!active) return;
    if (busy) { recognition.current?.abort(); setPhase('Pi is reflecting…'); return; }
    if (chatError) { setError('Pi could not reply. End the call and retry your message.'); end(); return; }
    if (awaiting.current && replyId && replyId !== previous.current && reply) {
      previous.current = replyId; awaiting.current = false; speaking.current = true; setPhase('Pi is speaking…');
      stopSpeech.current = speak(reply, () => { speaking.current = false; if (enabled.current) timer.current = setTimeout(listen, 700); }, () => { if (!enabled.current) return; setError('Spoken playback stopped. Tap Start to retry.'); end(); });
    }
  }, [active, busy, reply, replyId, chatError]);
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="w-[calc(100%-2rem)] max-w-md rounded-lg text-center"><DialogTitle className="font-serif text-xl">📞 Talk Live with Pi</DialogTitle><DialogDescription>A quiet heart-to-heart, one breath at a time. 🤍</DialogDescription><div className={`pi-call-circle mx-auto flex size-40 items-center justify-center rounded-full border border-sanctuary-gold ${active ? 'pi-call-active' : ''}`}><Mic className="size-10 text-forest-soft"/></div><p aria-live="polite" className="font-serif">{phase}</p>{transcript && <p className="max-h-32 overflow-y-auto text-sm text-muted-foreground">{transcript}</p>}{error && <p role="alert" className="text-sm text-destructive">{error}</p>}<Button disabled={busy && !active} onClick={() => { if (active) { end(); return; } if (!('speechSynthesis' in window)) { setError('Spoken replies are unavailable in this browser.'); return; } setError(''); previous.current = replyId; enabled.current = true; setActive(true); listen(); }}>{active ? <PhoneOff/> : <Mic/>}{active ? 'End call' : 'Start conversation'}</Button></DialogContent></Dialog>;
}
