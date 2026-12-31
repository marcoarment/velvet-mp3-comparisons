// The only boundary with Velvet is its published browser API and a release binary.
import { load } from "../vendor/velvet/velvetmp3.js";
import { encodeLame } from "./lame.js";
import { preset } from "./presets.js";
import { Application, createEncoder, createDecoder } from "libopus-wasm";
import { RATE, PAD } from "./signal.js";

async function opusRoundtrip(pcm, kbps) {
  const channels = pcm.length;
  const length = pcm[0].length;
  const options = { channels, sampleRate: RATE };
  const enc = await createEncoder({
    ...options,
    application: Application.Audio,
    frameSize: 960,
    complexity: 10,
    bitrate: Math.round(kbps * 1000),
    vbr: true,
    vbrConstraint: false,
  });
  let dec;
  try {
    dec = await createDecoder(options);
    const delay = enc.getLookahead();
    const frame = new Float32Array(enc.frameSize * channels);
    const result = pcm.map(() => new Float32Array(length));
    let size = 0;
    let frames = 0;
    for (let at = 0; at < length + delay; at += enc.frameSize) {
      for (let c = 0; c < channels; c++) {
        for (let i = 0; i < enc.frameSize; i++) {
          frame[i * channels + c] = pcm[c][at + i] ?? 0;
        }
      }
      const packet = enc.encodeFloat(frame);
      frames++;
      size += packet.length;
      const decoded = dec.decodeFloat(packet);
      for (let c = 0; c < channels; c++) {
        for (let i = Math.max(0, delay - at); i < Math.min(enc.frameSize, length + delay - at); i++) {
          result[c][at + i - delay] = decoded[i * channels + c];
        }
      }
    }
    return { pcm: result, kbps: (size * 8 * RATE) / (frames * enc.frameSize) / 1000 };
  } finally {
    enc.free();
    dec?.free();
  }
}

// Include identical guard intervals so trimming can absorb decoder delay and padding.
export async function compare(source, id, wasm, includeOpus = false) {
  const settings = preset(id);
  const pcm = source.map((channel) => {
    const padded = new Float32Array(channel.length + PAD * 2);
    padded.set(channel, PAD);
    return padded;
  });
  const velvet = await load(wasm.velvet);
  const { mode, kbps, quality } = settings;
  const v = velvet.encode(pcm, { mode, kbps, quality, sampleRate: RATE });
  const l = await encodeLame(wasm.lame, pcm, settings);
  const result = { velvet: v, lame: l };
  if (includeOpus) {
    // V0 is a quality setting. Match the LAME file rate for this particular excerpt.
    const target = kbps ?? Math.round((l.length * 8 * RATE) / pcm[0].length) / 1000;
    result.opus = await opusRoundtrip(pcm, target);
    result.opus.target = target;
  }
  return result;
}
