// Used only when Web Audio cannot read an MP3 or an MPEG-4 audio track.
// The disposable worker owns the WASM instance and all its input memory.
export async function decodeInput(wasm, buffer) {
  const blocks = [];
  let sampleRate,
    channels,
    length = 0;
  const { instance } = await WebAssembly.instantiate(wasm, {
    env: {
      emit(ptr, frames, count, rate) {
        if (length && (channels !== count || sampleRate !== rate))
          throw Error("The audio format changes within this file.");
        if (length + frames > rate * 600) throw Error("Choose a file up to 10 minutes long.");
        sampleRate = rate;
        channels = count;
        blocks.push(new Float32Array(instance.exports.memory.buffer, ptr, frames * count).slice());
        length += frames;
      },
    },
  });
  const lib = instance.exports;
  const ptr = lib.input(buffer.byteLength);
  new Uint8Array(lib.memory.buffer, ptr, buffer.byteLength).set(new Uint8Array(buffer));
  if (!lib.decode() || !length) throw Error("Unsupported or damaged audio track.");
  const pcm = Array.from({ length: channels }, () => new Float32Array(length));
  let offset = 0;
  for (const block of blocks) {
    const frames = block.length / channels;
    for (let c = 0; c < channels; c++) pcm[c].set(block.subarray(c * frames, (c + 1) * frames), offset);
    offset += frames;
  }
  return { pcm, sampleRate };
}
