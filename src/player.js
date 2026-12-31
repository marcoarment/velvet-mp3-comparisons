import { RATE } from "./signal.js";

let context;
export function audio() {
  context ??= new AudioContext();
  return context;
}

// Keep every version running on the same audio clock. Only the gains change
// during a switch, so a listener can compare the same instant in a loop.
export class Player {
  constructor(tracks) {
    this.ctx = audio();
    this.buffers = tracks.map((pcm) => {
      const buffer = this.ctx.createBuffer(pcm.length, pcm[0].length, RATE);
      pcm.forEach((samples, c) => buffer.copyToChannel(samples, c));
      return buffer;
    });
    this.duration = this.buffers[0].duration;
    this.selected = 0;
    this.nodes = [];
    this.at = 0;
  }
  get playing() {
    return this.nodes.length > 0;
  }
  get position() {
    if (!this.playing) return this.at;
    return (this.at + Math.max(0, this.ctx.currentTime - this.started)) % this.duration;
  }
  play() {
    if (this.playing) return;
    this.nodes = this.buffers.map((buffer, index) => {
      const source = this.ctx.createBufferSource();
      const gain = this.ctx.createGain();
      source.buffer = buffer;
      source.loop = true;
      gain.gain.value = Number(index === this.selected);
      source.connect(gain).connect(this.ctx.destination);
      return { source, gain };
    });
    this.started = this.ctx.currentTime + 0.015;
    this.nodes.forEach(({ source }) => source.start(this.started, this.at));
    return this.ctx.resume();
  }
  select(index) {
    if (index === this.selected) return;
    this.selected = index;
    const now = this.ctx.currentTime;
    this.nodes.forEach(({ gain }, i) => {
      gain.gain.setTargetAtTime(Number(index === i), now, 0.0025);
    });
  }
  pause() {
    this.at = this.position;
    this.nodes.forEach(({ source, gain }) => {
      source.stop();
      gain.disconnect();
    });
    this.nodes = [];
  }
  seek(seconds) {
    const restart = this.playing;
    this.pause();
    this.at = Math.min(seconds, this.duration - 1 / RATE);
    if (restart) return this.play();
  }
}
