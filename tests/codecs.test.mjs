import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { compare } from "../src/codecs.js";
import { matchLevels, offset, PAD, rms, shuffle, trim } from "../src/signal.js";
import { noise } from "./fixture.js";
const wasm = {
  velvet: readFileSync("vendor/velvet/velvetmp3.wasm"),
  lame: readFileSync("vendor/lame/lame.wasm"),
};

test("default worker path produces two independent MP3 streams only", async () => {
  const result = await compare(noise(), 128, wasm);
  assert.deepEqual(Object.keys(result), ["velvet", "lame"]);
  for (const mp3 of Object.values(result)) {
    assert.equal(mp3[0], 255);
    assert.equal(mp3[1] & 254, 250);
    assert.equal(mp3[2] >> 4, 9);
    assert.ok(mp3.length > 32000);
  }
  assert.ok(!Buffer.from(result.velvet).equals(result.lame));
});
for (const count of [1, 2])
  test("Opus opt-in preserves channel order and compensates lookahead, " + count + "ch", async () => {
    const ref = noise(count, 1.03125);
    const { opus } = await compare(ref, 160, wasm, true);
    assert.ok(opus.kbps > 50 && opus.kbps < 300);
    assert.equal(opus.pcm.length, count);
    for (let c = 0; c < count; c++) {
      assert.equal(opus.pcm[c].length, ref[c].length + 2 * PAD);
      assert.ok(Math.abs(offset([ref[c]], [opus.pcm[c]])) <= 1);
    }
  });
test("trim compensates positive and negative offsets while preserving stereo", () => {
  const ref = noise(2, 0.5);
  for (const shift of [-531, 1105, 3315]) {
    const pcm = ref.map((channel) => {
      const padded = new Float32Array(channel.length + 2 * PAD);
      padded.set(channel, PAD + shift);
      return padded;
    });
    assert.equal(offset(ref, pcm), shift);
    assert.deepEqual(trim(ref, pcm, shift), ref);
  }
  assert.throws(
    () =>
      offset(
        ref,
        ref.map((c) => new Float32Array(c.length + PAD * 2)),
      ),
    /align/,
  );
});
test("gain matching preserves stereo balance and reserves peak headroom", () => {
  const ref = noise(2, 0.5);
  const other = ref.map((c) => c.map((x) => x * 2));
  matchLevels([ref, other]);
  assert.ok(Math.abs(rms(ref) - rms(other)) < 1e-6);
  assert.deepEqual(ref, other);
  assert.equal(ref[0][0], 0);
  assert.throws(() => matchLevels([ref, [new Float32Array(1000)]]), /match levels/);
});
test("randomization is a permutation and leaves the source list intact", () => {
  const labels = Object.freeze(["A", "B", "C"]);
  for (let i = 0; i < 12; i++) assert.deepEqual(shuffle(labels).sort(), labels);
});

// Inspect the actual MPEG frames, including LAME's lower sample rates.
function rates(bytes) {
  const result = new Set();
  let offset = 0;
  while (offset < bytes.length) {
    assert.equal(bytes[offset], 255);
    const mpeg = (bytes[offset + 1] >> 3) & 3;
    const header = bytes[offset + 2];
    const kbps = (
      mpeg === 3
        ? [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
        : [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]
    )[header >> 4];
    const rate = [44100, 48000, 32000][(header >> 2) & 3] / (mpeg === 3 ? 1 : mpeg === 2 ? 2 : 4);
    assert.ok(kbps && rate);
    result.add(kbps);
    offset += Math.floor(((mpeg === 3 ? 144000 : 72000) * kbps) / rate) + ((header >> 1) & 1);
  }
  assert.equal(offset, bytes.length);
  return result;
}

test("CBR frames use the target rate for every Velvet bitrate", async () => {
  for (const target of [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]) {
    const { velvet, lame } = await compare(noise(), target, wasm);
    for (const bytes of [velvet, lame]) assert.deepEqual([...rates(bytes)], [target]);
  }
});
test("ABR and V0 really vary frame rates and select the intended LAME mode", async () => {
  for (const id of ["abr-64", "abr-80", "abr-96", "abr-112", "abr-128", "abr-160", "abr-256", "v0"]) {
    const src = noise();
    const { velvet, lame, opus } = await compare(src, id, wasm, true);
    for (const bytes of [velvet, lame]) {
      assert.ok(rates(bytes).size > 1);
      assert.ok(Buffer.from(bytes).indexOf("Xing") > 0);
    }
    const tag = Buffer.from(lame).indexOf("LAME");
    assert.ok(tag > 0);
    assert.equal(lame[tag + 9] & 15, id === "v0" ? 4 : 2);
    if (id === "v0")
      assert.equal(
        opus.target,
        Math.round((lame.length * 8 * 48000) / (src[0].length + 2 * PAD)) / 1000,
      );
    else assert.equal(opus.target, Number(id.slice(4)));
  }
});
