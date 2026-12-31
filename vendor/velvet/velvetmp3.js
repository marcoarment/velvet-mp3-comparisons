// Velvet MP3 in WebAssembly. Public domain (CC0-1.0).
//
//   const { Encoder } = await load(bytesOfTheWasmFile);
//   const e = new Encoder({ sampleRate: 44100, channels: 2, mode: "cbr", kbps: 128 });
//   try {
//     const first = e.push([left, right]);       // Float32Arrays of the same length; as often as needed
//     const { data, header } = e.finish();       // then put `header` over the start of the stream
//   } finally {
//     e.free();                                  // needed if finish() was not reached; harmless after it
//   }
//
// An encoder holds memory of the instance until finish() or free(). One that is lost without them is freed when
// the garbage collector finds it, which may be late or never. `encode` does all of this for a whole file.
// A WebAssembly.RuntimeError from any call means that the instance is broken: drop it and load() again.

const MODES = { cbr: 0, abr: 1, vbr: 2 };
/** Samples per channel that are copied into the instance at a time. */
const BLOCK = 1 << 15;

export async function load(wasm) {
  const { instance } = await WebAssembly.instantiate(wasm, {});
  const c = instance.exports;
  const text = (p) => {
    const m = new Uint8Array(c.memory.buffer);
    let end = p;
    while (m[end]) end++;
    return new TextDecoder().decode(m.slice(p, end));
  };
  const check = (status) => {
    if (status) throw new Error("Velvet MP3: " + text(c.velvet_error_text(status)));
  };
  const alloc = (bytes) => {
    const p = c.velvet_alloc(bytes);
    if (!p) throw new Error("Velvet MP3: out of memory");
    return p;
  };
  /** Frees what an encoder holds. After a trap the instance is of no use anyway, so errors do not matter here. */
  const release = ({ e, buffers }) => {
    try {
      buffers.forEach((b) => c.velvet_dealloc(b, BLOCK * 4));
      c.velvet_free(e);
    } catch {}
  };
  const lost = new FinalizationRegistry(release);

  class Encoder {
    /** The encoder and its input buffers in the instance; null once finished or freed. */
    #held = null;
    #channels;
    #outputRate;

    constructor({ sampleRate, channels, mode = "vbr", kbps = 192, quality = 2, live = false, outputRate = 0 } = {}) {
      // checked here, because the instance would get a wrapped or zero number and complain about something else
      const number = (name, v) => {
        if (typeof v !== "number" || !(v >= 0 && v <= 0xffffffff)) throw new RangeError(`Velvet MP3: ${name} must be a number from 0, not ${v}`);
      };
      number("sampleRate", sampleRate);
      number("kbps", kbps);
      number("outputRate", outputRate);
      if (channels !== 1 && channels !== 2) throw new RangeError(`Velvet MP3: channels must be 1 or 2, not ${channels}`);
      if (!Object.hasOwn(MODES, mode)) throw new RangeError(`Velvet MP3: mode must be "cbr", "abr" or "vbr", not ${JSON.stringify(mode)}`);
      if (typeof quality !== "number") throw new RangeError(`Velvet MP3: quality must be a number, not ${quality}`);
      const p = alloc(40);
      const v = new DataView(c.memory.buffer, p, 40);
      v.setUint32(0, sampleRate, true);
      v.setUint32(4, channels, true);
      v.setInt32(8, MODES[mode], true);
      v.setUint32(12, kbps, true);
      v.setFloat32(16, quality, true);
      v.setUint32(20, 1, true);
      v.setInt32(24, live ? 1 : 0, true);
      v.setUint32(28, outputRate, true);
      const e = c.velvet_new(p, p + 32);
      const status = new DataView(c.memory.buffer).getUint32(p + 32, true);
      c.velvet_dealloc(p, 40);
      check(status);
      const held = { e, buffers: [] };
      try {
        for (let ch = 0; ch < channels; ch++) held.buffers.push(alloc(BLOCK * 4));
      } catch (error) {
        release(held);
        throw error;
      }
      this.#held = held;
      this.#channels = channels;
      this.#outputRate = c.velvet_output_rate(e);
      lost.register(this, held, held);
    }

    /** Sample rate of the stream. */
    get outputRate() {
      return this.#outputRate;
    }

    #live() {
      if (!this.#held) throw new Error("Velvet MP3: the encoder is finished or freed");
      return this.#held;
    }

    #output(e) {
      const p = c.velvet_output(e);
      return new Uint8Array(c.memory.buffer).slice(p, p + c.velvet_output_size(e));
    }

    /**
     * Takes one Float32Array per channel, all of the same length, with a full scale of 1. Returns the MP3 data that
     * is ready. Other kinds of arrays are refused: convert them first. After an error the encoder still needs free().
     */
    push(pcm) {
      const { e, buffers } = this.#live();
      if (!Array.isArray(pcm) || pcm.length !== this.#channels) throw new RangeError(`Velvet MP3: this encoder needs an array of ${this.#channels} channel(s)`);
      const n = samples(pcm);
      const parts = [];
      for (let at = 0; at < n; at += BLOCK) {
        const len = Math.min(BLOCK, n - at);
        // the memory may have grown, so its buffer is looked up each time
        buffers.forEach((p, ch) => new Float32Array(c.memory.buffer, p, len).set(pcm[ch].subarray(at, at + len)));
        check(c.velvet_push(e, buffers[0], buffers[1] ?? 0, len));
        parts.push(this.#output(e));
      }
      return join(parts);
    }

    /** Returns the last data, and the header that replaces the first bytes of the stream. Frees the encoder, also after an error. */
    finish() {
      const { e } = this.#live();
      try {
        check(c.velvet_finish(e));
        const data = this.#output(e);
        const p = c.velvet_header(e);
        const header = new Uint8Array(c.memory.buffer).slice(p, p + c.velvet_header_size(e));
        return { data, header };
      } finally {
        this.free();
      }
    }

    /** Gives the memory back. For an encoder that will not reach finish(); calling it twice or after finish() is fine. */
    free() {
      const held = this.#held;
      if (!held) return;
      this.#held = null;
      lost.unregister(held);
      release(held);
    }
  }

  /** A whole MP3 file from one Float32Array per channel. `progress` is called with 0 to 1. Leaves nothing behind, also after an error. */
  function encode(pcm, settings, progress = () => {}) {
    if (!Array.isArray(pcm)) throw new RangeError("Velvet MP3: encode needs an array of Float32Arrays, one per channel");
    const n = samples(pcm);
    const e = new Encoder({ ...settings, channels: pcm.length });
    try {
      const parts = [];
      const step = Math.max(1, Math.floor(settings.sampleRate * 5));
      for (let at = 0; at < n; at += step) {
        parts.push(e.push(pcm.map((x) => x.subarray(at, at + step))));
        progress(Math.min(1, (at + step) / n));
      }
      const { data, header } = e.finish();
      parts.push(data);
      const mp3 = join(parts);
      mp3.set(header, 0);
      return mp3;
    } finally {
      e.free();
    }
  }

  return { Encoder, encode };
}

/** Samples per channel. Throws unless all channels are Float32Arrays of one length. */
function samples(pcm) {
  // by the tag, so that arrays from another window pass
  if (pcm.some((x) => x?.[Symbol.toStringTag] !== "Float32Array")) throw new TypeError("Velvet MP3: every channel must be a Float32Array");
  if (pcm.some((x) => x.length !== pcm[0].length)) throw new RangeError("Velvet MP3: all channels must have the same length");
  return pcm[0]?.length ?? 0;
}

function join(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
