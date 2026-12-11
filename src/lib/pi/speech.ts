/** Read-aloud helpers for Pi's replies (browser speech, no extra service). */

/** Turns a markdown reply into calm, speakable text: no emojis, links or markdown symbols. */
export function speakableText(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\u200D\uFE0F\u20E3]/gu, "")
    .replace(/[*_`#>~|]/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

/** Picks a speaking language from the script Pi wrote in (Devanagari → Hindi/Marathi voice). */
export function speechLang(text: string): string {
  return /[\u0900-\u097F]/.test(text) ? "hi-IN" : "en-IN";
}

export function canSpeak(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

/** Speaks text, stopping anything already playing. Returns a stop function. */
export function speak(text: string, onEnd: () => void, onError: () => void = onEnd): () => void {
  const synth = window.speechSynthesis;
  synth.cancel();
  const clean = speakableText(text);
  const utterance = new SpeechSynthesisUtterance(clean);
  const lang = speechLang(clean);
  utterance.lang = lang;
  const voices = synth.getVoices();
  const voice =
    voices.find((v) => v.lang === lang) ??
    voices.find((v) => v.lang.startsWith(lang.slice(0, 2))) ??
    voices.find((v) => v.lang.startsWith("en"));
  if (voice) utterance.voice = voice;
  utterance.rate = 0.95;
  utterance.onend = onEnd;
  utterance.onerror = onError;
  synth.speak(utterance);
  return () => synth.cancel();
}
