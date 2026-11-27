import { Mic, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { PromptInputButton } from "@/components/ai-elements/prompt-input";
type Recognition = { lang: string; continuous: boolean; interimResults: boolean; start: () => void; stop: () => void; onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onerror: ((event: { error: string }) => void) | null; onend: (() => void) | null };
export function VoiceInput({ onText, disabled }: { onText: (text: string) => void; disabled: boolean }) {
  const [active, setActive] = useState(false);
  const ref = useRef<Recognition | null>(null);
  useEffect(() => () => ref.current?.stop(), []);
  return <PromptInputButton size="icon-sm" aria-label={active ? "Stop dictation" : "Dictate message"} disabled={disabled} onClick={() => {
    if (active) { ref.current?.stop(); return; }
    const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
    const Constructor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Constructor) { toast.error("Voice typing isn't supported in this browser. Try Chrome on Android."); return; }
    const recognition = new Constructor(); ref.current = recognition;
    recognition.lang = navigator.language || "en-IN"; recognition.continuous = false; recognition.interimResults = false;
    recognition.onresult = event => { const text = event.results[0]?.[0]?.transcript; if (text) onText(text); };
    recognition.onerror = event => { toast.error(event.error === "not-allowed" ? "Microphone permission was denied." : "Voice typing stopped. Please try again."); setActive(false); };
    recognition.onend = () => setActive(false);
    try { recognition.start(); setActive(true); } catch { toast.error("Couldn't start the microphone."); }
  }}>{active ? <Square className="size-4" /> : <Mic className="size-4" />}</PromptInputButton>;
}
