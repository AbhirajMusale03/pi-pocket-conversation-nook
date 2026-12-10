export type Ambience = 'off' | 'rain' | 'wind' | 'fire';
/** Synthesized locally: no external audio requests or loops competing with chat scrolling. */
export async function startAmbience(mood: Exclude<Ambience, 'off'>, volume: number) {
  const ctx = new AudioContext();
  await ctx.resume();
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 8, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let brown = 0;
  for (let i = 0; i < data.length; i++) {
    const white = Math.random() * 2 - 1;
    brown = (brown + white * 0.02) / 1.02;
    data[i] = mood === 'rain' ? white * 0.25 : brown * 3.5;
    if (mood === 'fire' && Math.random() > 0.998) data[i] = white * 0.7;
  }
  const source = ctx.createBufferSource(); source.buffer = buffer; source.loop = true;
  const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = mood === 'rain' ? 1800 : mood === 'wind' ? 450 : 950;
  const gain = ctx.createGain(); gain.gain.value = volume;
  source.connect(filter); filter.connect(gain); gain.connect(ctx.destination); source.start();
  return { volume: (v: number) => gain.gain.setTargetAtTime(v, ctx.currentTime, 0.15), stop: () => { source.stop(); void ctx.close(); } };
}
