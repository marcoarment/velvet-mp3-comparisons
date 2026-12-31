import { RATE } from "./signal.js";

export async function resample(pcm, rate) {
  const frames = Math.round((pcm[0].length * RATE) / rate);
  const render = new OfflineAudioContext(pcm.length, frames, RATE);
  const source = render.createBufferSource();
  source.buffer = render.createBuffer(pcm.length, pcm[0].length, rate);
  pcm.forEach((samples, c) => source.buffer.copyToChannel(samples, c));
  if (rate === RATE) return source.buffer;
  source.connect(render.destination);
  source.start();
  return render.startRendering();
}
