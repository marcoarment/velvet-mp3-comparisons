import { RATE } from "./signal.js";

// The unmodified library is a standalone WASM module with no filesystem.
const badDescriptor = () => 8;
const imports = {
  env: { emscripten_notify_memory_growth() {} },
  wasi_snapshot_preview1: {
    fd_write: badDescriptor,
    fd_close: badDescriptor,
    fd_seek: badDescriptor,
    proc_exit() {
      throw Error("LAME exited before finishing.");
    },
  },
};
const BLOCK = 16384;
const CAPACITY = BLOCK * 1.25 + 7200;
const VBR_ABR = 3,
  VBR_MTRH = 4;

export async function encodeLame(wasm, pcm, { mode, kbps, quality }) {
  const { instance } = await WebAssembly.instantiate(wasm, imports);
  const lib = instance.exports;
  lib._initialize();
  const encoder = lib.lame_init();
  if (!encoder) throw Error("Couldn’t initialize LAME.");
  const left = lib.malloc(4 * BLOCK);
  const right = lib.malloc(4 * BLOCK);
  const output = lib.malloc(CAPACITY);
  const check = (value) => {
    if (value < 0) throw Error("LAME encoding failed (" + value + ").");
    return value;
  };
  const bytes = (n) => new Uint8Array(lib.memory.buffer, output, check(n)).slice();
  try {
    if (!left || !right || !output) throw Error("LAME ran out of memory.");
    check(lib.lame_set_in_samplerate(encoder, RATE));
    check(lib.lame_set_num_channels(encoder, pcm.length));
    if (mode === "abr") {
      check(lib.lame_set_VBR(encoder, VBR_ABR));
      check(lib.lame_set_VBR_mean_bitrate_kbps(encoder, kbps));
    } else if (mode === "vbr") {
      check(lib.lame_set_VBR(encoder, VBR_MTRH));
      check(lib.lame_set_VBR_quality(encoder, quality));
    } else {
      check(lib.lame_set_brate(encoder, kbps));
    }
    check(lib.lame_init_params(encoder));
    const chunks = [];
    for (let i = 0; i < pcm[0].length; i += BLOCK) {
      const n = Math.min(BLOCK, pcm[0].length - i);
      new Float32Array(lib.memory.buffer, left, n).set(pcm[0].subarray(i, i + n));
      if (pcm.length === 2) new Float32Array(lib.memory.buffer, right, n).set(pcm[1].subarray(i, i + n));
      chunks.push(
        bytes(
          lib.lame_encode_buffer_ieee_float(
            encoder,
            left,
            pcm.length === 2 ? right : left,
            n,
            output,
            CAPACITY,
          ),
        ),
      );
    }
    chunks.push(bytes(lib.lame_encode_flush(encoder, output, CAPACITY)));
    const mp3 = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
    let at = 0;
    for (const chunk of chunks) {
      mp3.set(chunk, at);
      at += chunk.length;
    }
    // Replace the reserved Xing/Info frame with final counts and gapless trim.
    const size = lib.lame_get_lametag_frame(encoder, output, CAPACITY);
    if (size > CAPACITY || size > mp3.length) throw Error("Invalid MP3 header size.");
    mp3.set(bytes(size));
    return mp3;
  } finally {
    lib.lame_close(encoder);
    for (const ptr of [left, right, output]) lib.free(ptr);
  }
}
