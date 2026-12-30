import { safeEncodeURIComponent, sliceSafe } from "./uri";

export function imageGenerationUrl(prompt: string, seed: number) {
  if (!prompt.trim()) throw new Error('Describe your scene first.');
  return `/api/image?prompt=${safeEncodeURIComponent(sliceSafe(prompt, 1500))}&seed=${seed}`;
}
export function recordingMime(supported: (mime: string) => boolean, format = 'auto') {
  return ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/mp4', 'video/webm'].filter(m => format === 'auto' || m.startsWith(`video/${format}`)).find(supported) ?? '';
}
export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export type Atmosphere = 'none' | 'snow' | 'light';
export function paintScene(ctx: CanvasRenderingContext2D, image: HTMLImageElement, elapsed: number, duration: number, atmosphere: Atmosphere, color: string) {
  const { width, height } = ctx.canvas;
  const progress = Math.min(elapsed / duration, 1); const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight) * (1 + progress * 0.13);
  const w = image.naturalWidth * scale; const h = image.naturalHeight * scale;
  ctx.drawImage(image, (width - w) / 2 + Math.sin(progress * Math.PI) * width * 0.018, (height - h) / 2, w, h);
  if (atmosphere === 'none') return;
  ctx.fillStyle = color;
  for (let i = 0; i < 45; i++) {
    const x = ((i * 193 + Math.sin(elapsed / 2000 + i) * 35) % width + width) % width;
    const y = ((i * 127 + elapsed * (atmosphere === 'snow' ? 0.035 : -0.012)) % height + height) % height;
    ctx.globalAlpha = atmosphere === 'snow' ? 0.65 : 0.25 + Math.sin(i + elapsed / 800) * 0.2;
    ctx.beginPath(); ctx.arc(x, y, atmosphere === 'snow' ? 1.5 + i % 3 : 2 + i % 4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}
