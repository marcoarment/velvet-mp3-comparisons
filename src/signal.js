export const RATE = 48000;
export const PAD = 7200;

export function rms(channels) {
  let energy = 0;
  for (const samples of channels) {
    for (let i = 0; i < samples.length; i++) energy += samples[i] ** 2;
  }
  return Math.sqrt(energy / (channels[0].length * channels.length));
}

// Browsers differ on whether to apply MP3 gapless trimming. Find the best
// whole-sample lag on the louder channel, including for LAME's lower output rates.
export function offset(reference, decoded) {
  const side = reference.length === 2 && rms([reference[1]]) > rms([reference[0]]) ? 1 : 0;
  const x = reference[side],
    y = decoded[side];
  const count = Math.min(2800, x.length);
  const indices = new Int32Array(count);
  let energy = 0;
  for (let i = 0; i < count; i++) {
    // One peak per stratum catches both brief attacks and sustained signals.
    const end = Math.floor(((i + 1) * x.length) / count);
    let peak = Math.floor((i * x.length) / count);
    for (let j = peak + 1; j < end; j++) if (Math.abs(x[j]) > Math.abs(x[peak])) peak = j;
    indices[i] = peak;
    energy += x[peak] ** 2;
  }
  let best = -Infinity,
    lag = 0;
  const end = Math.min(PAD, y.length - x.length - PAD);
  if (end < -PAD) throw new Error("The MP3 decoder returned too little audio.");
  for (let shift = -Math.min(PAD, 2400); shift <= end; shift++) {
    let dot = 0,
      power = 0;
    for (let i = 0; i < count; i++) {
      const j = indices[i];
      const sample = y[PAD + j + shift];
      dot += x[j] * sample;
      power += sample * sample;
    }
    const score = dot / Math.sqrt(energy * power + 1e-30) - Math.abs(shift) * 1e-8;
    if (score > best) {
      best = score;
      lag = shift;
    }
  }
  if (best < 0.2) throw new Error("Couldn’t align this passage. Try a different section or bitrate.");
  return lag;
}

export function trim(reference, decoded, lag) {
  if (decoded.length !== reference.length) throw new Error("Decoder channel count changed.");
  const from = PAD + lag;
  const to = from + reference[0].length;
  if (from < 0 || to > decoded[0].length) throw new Error("Decoder returned incomplete audio.");
  return decoded.map((c) => c.slice(from, to));
}

// One stereo gain per track, followed by common peak headroom. A short
// symmetric fade removes cut transients at the repeating excerpt boundaries.
export function matchLevels(tracks) {
  const ref = rms(tracks[0]);
  let peak = 0;
  for (const track of tracks) {
    const level = rms(track);
    const gain = ref / level;
    if (!Number.isFinite(gain) || gain < 0.25 || gain > 4) {
      throw new Error("Couldn’t match levels for this passage. Try another section.");
    }
    for (const samples of track) {
      for (let i = 0; i < samples.length; i++) {
        samples[i] *= gain * Math.min(1, i / 240, (samples.length - 1 - i) / 240);
        peak = Math.max(peak, Math.abs(samples[i]));
      }
    }
  }
  const scale = Math.min(1, 0.97 / peak);
  if (scale < 1)
    for (const track of tracks)
      for (const samples of track) {
        for (let i = 0; i < samples.length; i++) samples[i] *= scale;
      }
}

export function shuffle(items) {
  const order = [...items];
  for (let i = order.length - 1; i > 0; i--) {
    const draw = new Uint32Array(1);
    const limit = 2 ** 32 - (2 ** 32 % (i + 1));
    do {
      crypto.getRandomValues(draw);
    } while (draw[0] >= limit);
    const j = draw[0] % (i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}
