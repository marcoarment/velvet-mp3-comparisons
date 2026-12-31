// Deterministic, non-musical test signal with short transients.
export function noise(count = 2, seconds = 2, rate = 48000) {
  let seed = 45631;
  return Array.from({ length: count }, () =>
    Float32Array.from({ length: seconds * rate }, (_, i) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed / 2 ** 32 - 0.5) * (0.18 + 0.55 * Math.exp(-(i % 9000) / 1300));
    }),
  );
}
export function wav(count = 2, seconds = 2, rate = 44100) {
  const pcm = noise(count, seconds, rate);
  const bytes = Buffer.alloc(44 + 2 * count * pcm[0].length);
  bytes.write("RIFF");
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(count, 22);
  bytes.writeUInt32LE(rate, 24);
  bytes.writeUInt32LE(rate * count * 2, 28);
  bytes.writeUInt16LE(count * 2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36);
  bytes.writeUInt32LE(bytes.length - 44, 40);
  for (let i = 0; i < pcm[0].length; i++)
    pcm.forEach((c, k) => bytes.writeInt16LE(c[i] * 32767, 44 + 2 * (i * count + k)));
  return bytes;
}
