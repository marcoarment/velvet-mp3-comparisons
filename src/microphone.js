import { audio } from "./player.js";
import { resample } from "./resample.js";

// Copy mono input before any lossy compression. The output remains silent to
// avoid feedback. Batch into 2048 frames to keep traffic off the main thread.
const processor = `
class Input extends AudioWorkletProcessor {
  constructor(){
    super();
    this.block = new Float32Array(2048);
    this.used = 0;
    this.port.onmessage = () => { this.closed = true };
  }
  process(inputs){
    if (this.closed) return false;
    const data = inputs[0][0];
    if(!data) return true;
    for (const sample of data) {
      this.block[this.used++] = sample;
      if(this.used === this.block.length){
        this.port.postMessage(this.block);
        this.used = 0;
      }
    }
    return true;
  }
}
registerProcessor("capture",Input);`;
let installed;
async function captureNode(ctx, ondata) {
  if (ctx.audioWorklet) {
    try {
      if (!installed) {
        const url = URL.createObjectURL(new Blob([processor], { type: "text/javascript" }));
        installed = ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
      }
      await installed;
      const node = new AudioWorkletNode(ctx, "capture", {
        channelCount: 1,
        channelCountMode: "explicit",
      });
      node.port.onmessage = (e) => ondata(e.data);
      return node;
    } catch {
      // Some mobile browsers block worklets from a local file.
    }
  }
  const fallback = ctx.createScriptProcessor(2048, 1, 1);
  fallback.onaudioprocess = (e) => ondata(e.inputBuffer.getChannelData(0));
  return fallback;
}

export class Microphone {
  async start(progress, stop) {
    if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext) {
      throw Error(
        "Microphone access requires a supported browser on HTTPS or localhost. You can still choose a file.",
      );
    }
    const ctx = audio();
    this.rate = ctx.sampleRate;
    this.samples = new Float32Array(this.rate * 30);
    this.length = 0;
    const resumed = ctx.resume();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    this.stream = stream;
    if (this.closed) {
      this.close();
      return;
    }
    const input = (this.input = ctx.createMediaStreamSource(stream));
    const capture = await captureNode(ctx, (block) => {
      if (this.closed) return;
      const n = Math.min(block.length, this.samples.length - this.length);
      this.samples.set(block.subarray(0, n), this.length);
      this.length += n;
      let peak = 0;
      for (const x of block) peak = Math.max(peak, Math.abs(x));
      progress(this.length / this.rate, peak);
      if (this.length === this.samples.length) stop();
    });
    this.capture = capture;
    if (this.closed) {
      this.close();
      return;
    }
    input.connect(capture).connect(ctx.destination);
    stream.getAudioTracks()[0].onended = stop;
    this.timer = setTimeout(stop, 30100);
    await resumed;
  }
  close() {
    this.closed = true;
    clearTimeout(this.timer);
    for (const track of this.stream?.getTracks() ?? []) {
      track.onended = null;
      track.stop();
    }
    this.input?.disconnect();
    if (this.capture) {
      if (this.capture.port) {
        this.capture.port.postMessage("stop");
        this.capture.port.close();
      } else this.capture.onaudioprocess = null;
      this.capture.disconnect();
    }
  }
  finish() {
    this.close();
    if (this.length < this.rate / 2) throw Error("Record at least half a second of audio.");
    return resample([this.samples.subarray(0, this.length)], this.rate);
  }
}
