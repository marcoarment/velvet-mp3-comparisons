import { presets, preset } from "./presets.js";
import { resample } from "./resample.js";
import { Microphone } from "./microphone.js";
import { RATE, PAD, rms, offset, trim, matchLevels, shuffle } from "./signal.js";
import { Player } from "./player.js";

const $ = (id) => document.getElementById(id);
const binary = (id) => Uint8Array.from(atob($(id).textContent.trim()), (ch) => ch.charCodeAt(0));
const time = (s) => Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
const letter = (i) => String.fromCharCode(65 + i);
const decoder = new OfflineAudioContext(2, 1, RATE);
const channels = (buffer) =>
  Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
let mic,
  file,
  overview,
  wave,
  preview,
  player,
  generation = 0,
  task;
let tracks, order, heard, round, frame, since;
$("includeOpus").checked = false;
for (const [mode, label] of [
  ["cbr", "Constant bitrate"],
  ["abr", "Average bitrate"],
  ["vbr", "Music"],
]) {
  const group = document.createElement("optgroup");
  group.label = label;
  for (const entry of presets.filter((p) => p.mode === mode)) {
    group.append(new Option(entry.label, entry.id, false, entry.id === "128"));
  }
  $("rate").append(group);
}
$("rate").value = "128";

$("rate").onchange = $("includeOpus").onchange = () => {
  $("musicNote").hidden = $("rate").value !== "v0";
  $("musicOpus").hidden = !$("includeOpus").checked;
};

function peaks(pcm) {
  const bins = new Float32Array(1600);
  const width = pcm[0].length / bins.length;
  for (let i = 0; i < bins.length; i++) {
    let peak = 0;
    for (const channel of pcm) {
      const end = Math.floor((i + 1) * width);
      for (let j = Math.floor(i * width); j < end; j++) peak = Math.max(peak, Math.abs(channel[j]));
    }
    bins[i] = Math.sqrt(peak);
  }
  return bins;
}
function draw(canvas, bins, left, right) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  if (!w || !bins) return;
  const dpr = window.devicePixelRatio;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#f9ece6";
  if (canvas.id === "fullWave") ctx.fillRect(w * left, 0, w * (right - left), h);
  for (let x = 0; x < w; x += 3) {
    const start = Math.floor((x / w) * bins.length);
    const end = Math.min(bins.length, Math.ceil(((x + 3) / w) * bins.length));
    let amplitude = 0;
    for (let j = start; j < end; j++) amplitude = Math.max(amplitude, bins[j]);
    const height = Math.min(h, Math.max(3, amplitude * h * 0.88));
    ctx.fillStyle = x >= w * left && x <= w * right ? "#ad2616" : "#bbb";
    ctx.fillRect(x, (h - height) / 2, 2, height);
  }
  ctx.fillStyle = "#81170b";
  ctx.fillRect(w * right - 1, 0, 2, h);
  if (canvas.id === "fullWave") ctx.fillRect(w * left, 0, 2, h);
}
function message(text = "", id = "error") {
  $(id).hidden = !text;
  $(id).textContent = text;
}
function setup(status = "") {
  $("trial").hidden = true;
  $("setup").hidden = false;
  $("loading").hidden = !status;
  $("status").textContent = status;
  $("recording").hidden = !mic;
  $("drop").hidden = Boolean(file || status || mic);
  $("editor").hidden = $("ready").hidden = !file || !!status;
  $("settings").hidden = !!status || !!mic;
  if (file && !status) selection();
}
function stopPreview() {
  preview?.pause();
  preview = null;
  $("preview").textContent = "Preview";
}
function selection() {
  stopPreview();
  drawSelection();
}
function drawSelection() {
  const length = Number($("length").value);
  $("start").max = (file.duration - length).toFixed(6);
  $("start").disabled = file.duration <= length;
  const start = Number($("start").value);
  $("times").textContent = time(start) + " – " + time(start + length);
  $("start").setAttribute("aria-valuetext", start.toFixed(2) + " seconds");
  draw($("fullWave"), overview, start / file.duration, (start + length) / file.duration);
}
function excerpt() {
  const n = Math.round(Number($("length").value) * RATE);
  const at = Math.min(file.length - n, Math.round(Number($("start").value) * RATE));
  return channels(file).map((c) => c.slice(at, at + n));
}
function prepare(decoded, name) {
  if (decoded.numberOfChannels > 2) throw Error("Choose mono or stereo audio.");
  if (decoded.duration < 0.5 || decoded.duration > 600)
    throw Error("Choose a file between 0.5 seconds and 10 minutes long.");
  file = decoded;
  overview = peaks(channels(file));
  $("fileName").textContent = name;
  $("fileDetails").textContent =
    time(file.duration) +
    " · " +
    (file.numberOfChannels === 1 ? "Mono" : "Stereo") +
    " · 48 kHz playback";
  $("start").value = 0;
  $("length").replaceChildren();
  for (const seconds of [5, 10, 15, 20, 30].filter((t) => t < file.duration)) {
    $("length").add(new Option(seconds + " sec", seconds));
  }
  if (file.duration <= 30) $("length").add(new Option("Full clip", file.duration));
  $("length").value = String(Math.min(15, file.duration));
  setup();
}
$("record").onclick = async () => {
  reset(true);
  const recorder = (mic = new Microphone());
  $("micStatus").textContent = "Waiting for microphone permission…";
  $("meterRow").hidden = $("stop").disabled = true;
  $("elapsed").textContent = "0:00";
  $("level").value = 0;
  setup();
  try {
    await recorder.start(
      (seconds, peak) => {
        $("elapsed").textContent = time(seconds);
        $("level").value = Math.sqrt(peak);
        $("stop").disabled = seconds < 0.5;
      },
      () => {
        if (mic === recorder) finishRecording();
      },
    );
    if (mic !== recorder) return;
    $("micStatus").textContent = "Recording…";
    $("meterRow").hidden = false;
  } catch (error) {
    if (mic !== recorder) return;
    reset(true);
    message(
      error.name === "NotAllowedError"
        ? "Microphone permission was denied. Allow access in browser settings or choose a file."
        : error.message || "Couldn’t start the microphone.",
    );
  }
};
async function finishRecording() {
  if (!mic) return;
  const recorder = mic;
  mic = null;
  const ticket = ++generation;
  setup("Preparing recording…");
  try {
    const recorded = await recorder.finish();
    if (ticket === generation) prepare(recorded, "Microphone recording");
  } catch (error) {
    if (ticket === generation) {
      setup();
      message(error.message);
    }
  }
}
$("stop").onclick = finishRecording;
$("discard").onclick = () => reset(true);
document.addEventListener("visibilitychange", () => {
  if (document.hidden && mic) reset(true);
});
async function read(input) {
  if (!input || !$("loading").hidden || !$("trial").hidden) return;
  reset(true);
  const ticket = ++generation;
  setup("Reading audio…");
  try {
    if (input.size > 100000000) throw Error("Choose a file of 100 MB or less.");
    const decoded = await decodeAudio(input, ticket);
    if (ticket !== generation) return;
    prepare(decoded, input.name);
  } catch (error) {
    if (ticket === generation) {
      setup();
      message(error.message);
    }
  }
}

$("fileInput").onchange = (e) => {
  read(e.target.files[0]);
  e.target.value = "";
};
document.ondragover = (e) => {
  e.preventDefault();
  $("drop").classList.add("over");
};
document.ondragleave = () => $("drop").classList.remove("over");
document.ondrop = (e) => {
  e.preventDefault();
  $("drop").classList.remove("over");
  if (!$("drop").hidden) read(e.dataTransfer.files[0]);
};
$("start").oninput = $("length").onchange = selection;
$("preview").onclick = async () => {
  if (preview) return stopPreview();
  try {
    preview = new Player([excerpt()]);
    $("preview").textContent = "Stop";
    await preview.play();
  } catch (error) {
    stopPreview();
    message(error.message);
  }
};

async function runWorker(data, transfer = []) {
  const url = URL.createObjectURL(new Blob([binary("worker")], { type: "text/javascript" }));
  let worker;
  try {
    worker = new Worker(url);
    return await new Promise((resolve, reject) => {
      task = () => reject(Error("Cancelled"));
      worker.onmessage = ({ data }) => (data.error ? reject(Error(data.error)) : resolve(data));
      worker.onerror = () =>
        reject(Error("The audio worker failed. Use a current browser with WebAssembly enabled."));
      worker.postMessage(data, transfer);
    });
  } finally {
    worker?.terminate();
    URL.revokeObjectURL(url);
    task = null;
  }
}
async function decodeAudio(blob, ticket) {
  try {
    return await decoder.decodeAudioData(await blob.arrayBuffer());
  } catch {
    // decodeAudioData detaches its input even on failure. Only read a second
    // copy when needed, especially for large phone recordings and MP4 videos.
    const input = await blob.arrayBuffer();
    if (ticket !== generation) throw Error("Cancelled");
    try {
      const { pcm, sampleRate } = await runWorker({ input, wasm: binary("inputDecoder") }, [input]);
      return await resample(pcm, sampleRate);
    } catch (error) {
      if (error.message.includes("10 minutes")) throw error;
      throw Error(
        "Couldn’t read this audio. Try an unprotected MP3, M4A or MP4 with AAC or ALAC, WAV or FLAC.",
      );
    }
  }
}
async function mp3(name, bytes, reference, ticket) {
  const kbps = (bytes.length * 8 * RATE) / (reference[0].length + 2 * PAD) / 1000;
  const pcm = channels(await decodeAudio(new Blob([bytes], { type: "audio/mpeg" }), ticket));
  if (pcm.length !== reference.length) throw Error("The browser changed the MP3 channel count.");
  return { name, kbps, pcm: trim(reference, pcm, offset(reference, pcm)) };
}
$("begin").onclick = async () => {
  const ticket = ++generation;
  const selected = preset($("rate").value);
  const includeOpus = $("includeOpus").checked;
  stopPreview();
  message();
  setup("Preparing blind samples…");
  try {
    const reference = excerpt();
    if (!(rms(reference) > 0.00001))
      throw Error("This passage is silent or too quiet. Choose another section.");
    for (const channel of reference)
      for (let i = 0; i < channel.length; i++) channel[i] = Math.max(-1, Math.min(1, channel[i]));
    const result = await runWorker({
      pcm: reference,
      id: selected.id,
      includeOpus,
      wasm: { velvet: binary("module"), lame: binary("lame") },
    });
    if (ticket !== generation) return;
    const versions = [];
    for (const [name, bytes] of [
      ["Velvet MP3", result.velvet],
      ["LAME", result.lame],
    ]) {
      versions.push(await mp3(name, bytes, reference, ticket));
      if (ticket !== generation) return;
    }
    if (includeOpus)
      versions.push({
        name: "Opus (VBR)",
        kbps: result.opus.kbps,
        musicTarget: selected.mode === "vbr" ? result.opus.target : null,
        pcm: trim(reference, result.opus.pcm, 0),
      });
    tracks = [{ pcm: reference }, ...versions];
    matchLevels(tracks.map((t) => t.pcm));
    $("passage").textContent = $("fileName").textContent;
    $("target").textContent = selected.mode === "cbr" ? selected.label + " target" : selected.label;
    wave = peaks(reference);
    round = 0;
    startRound();
  } catch (error) {
    if (ticket === generation) {
      setup();
      message(error.message || "Couldn’t prepare this passage. Try another file.");
    }
  }
};
function reset(remove = false) {
  generation++;
  mic?.close();
  mic = null;
  task?.();
  stopPreview();
  player?.pause();
  cancelAnimationFrame(frame);
  player = wave = tracks = order = null;
  if (remove) {
    file = overview = null;
    $("fileName").textContent = $("passage").textContent = "";
    $("fullWave").width = $("excerptWave").width = 0;
  }
  message();
  setup();
}
$("cancel").onclick = $("back").onclick = () => reset();
$("remove").onclick = $("another").onclick = () => reset(true);

function startRound() {
  player?.pause();
  cancelAnimationFrame(frame);
  order = [tracks[0], ...shuffle(tracks.slice(1))];
  player = new Player(order.map((t) => t.pcm));
  heard = new Set();
  $("setup").hidden = $("result").hidden = true;
  $("trial").hidden = $("ballot").hidden = false;
  message("", "playError");
  $("question").textContent = "Which sounds closest?";
  $("instruction").textContent =
    "Listen to the reference, then switch between the samples as the passage loops.";
  $("round").textContent = "Round " + ++round;
  $("mapping").replaceChildren();
  $("method").textContent = "";
  $("seek").max = player.duration;
  $("tracks").replaceChildren();
  $("choices").replaceChildren();
  $("keys").textContent = order.length === 4 ? "1 / 2 / 3" : "1 / 2";
  order.forEach((_, i) => {
    const button = document.createElement("button");
    button.textContent = i ? letter(i - 1) : "Reference";
    button.onclick = () => listen(i);
    $("tracks").append(button);
  });
  for (let i = 1; i <= order.length; i++) {
    const label = document.createElement("label");
    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = "vote";
    radio.value = i === order.length ? "none" : String(i);
    radio.onchange = ballot;
    label.append(radio, i === order.length ? "No difference" : letter(i - 1));
    $("choices").append(label);
  }
  update();
  ballot();
  $("question").focus({ preventScroll: true });
  window.scrollTo(0, 0);
}
function vote() {
  return $("choices").querySelector(":checked")?.value;
}
function ballot() {
  const all = heard.size === order.length;
  $("reveal").disabled = !all || !vote();
  $("hint").textContent = !all
    ? "Listen to each version to reveal."
    : !vote()
      ? "Choose a sample or “No difference.”"
      : "Ready to reveal.";
}
function transport() {
  $("clock").textContent = time(player.position) + " / " + time(player.duration);
  $("seek").value = player.position;
  $("seek").setAttribute("aria-valuetext", player.position.toFixed(1) + " seconds");
  draw($("excerptWave"), wave, 0, player.position / player.duration);
}
function tick() {
  if (!player?.playing) return;
  if (
    player.ctx.state === "running" &&
    player.ctx.currentTime - since >= 0.3 &&
    !heard.has(player.selected)
  ) {
    heard.add(player.selected);
    $("tracks").children[player.selected].classList.add("heard");
    ballot();
  }
  transport();
  frame = requestAnimationFrame(tick);
}
function update() {
  Array.from($("tracks").children).forEach((b, i) =>
    b.setAttribute("aria-pressed", String(player.selected === i)),
  );
  $("toggle").textContent = player.playing ? "Pause" : "Play";
  $("toggle").setAttribute("aria-label", player.playing ? "Pause" : "Play");
  transport();
}
function pause() {
  if (!player) return;
  player.pause();
  cancelAnimationFrame(frame);
  update();
}
async function listen(index) {
  const current = player;
  if (!current.playing || current.selected !== index) since = current.ctx.currentTime;
  current.select(index);
  message("", "playError");
  try {
    const playing = current.play();
    update();
    cancelAnimationFrame(frame);
    tick();
    await playing;
  } catch (error) {
    if (current === player) {
      pause();
      message(error.message, "playError");
    }
  }
}
$("toggle").onclick = () => (player.playing ? pause() : listen(player.selected));
$("seek").oninput = async (e) => {
  since = player.ctx.currentTime;
  try {
    await player.seek(Number(e.target.value));
    if (player) transport();
  } catch (error) {
    pause();
    message(error.message, "playError");
  }
};
$("reveal").onclick = () => {
  if ($("reveal").disabled) return;
  pause();
  const choice = vote();
  $("ballot").hidden = true;
  $("result").hidden = false;
  $("question").textContent = "The results";
  $("instruction").textContent =
    choice === "none"
      ? "You heard no difference."
      : "You chose " + letter(choice - 1) + " · " + order[choice].name + ".";
  order.slice(1).forEach(({ name, kbps }, i) => {
    const row = document.createElement("div");
    if (Number(choice) === i + 1) row.className = "chosen";
    for (const [tag, value] of [
      ["span", letter(i)],
      ["strong", name],
      ["small", kbps.toFixed(1) + " kbps"],
    ]) {
      const cell = document.createElement(tag);
      cell.textContent = value;
      row.append(cell);
    }
    $("mapping").append(row);
    const info = document.createElement("small");
    info.textContent = name;
    $("tracks").children[i + 1].append(info);
  });
  const musicTarget = order.find((t) => t.musicTarget)?.musicTarget;
  $("method").textContent =
    (musicTarget ? "Opus targeted the LAME V0 rate of " + musicTarget.toFixed(1) + " kbps. " : "") +
    "Measured MP3 rates include file headers and padding." +
    (order.length === 4 ? " Opus uses packet bytes without a container." : "") +
    " Short passages can skew these averages.";
  $("question").focus();
};
$("retry").onclick = startRound;
document.onkeydown = (e) => {
  if (
    !player ||
    e.repeat ||
    e.altKey ||
    e.ctrlKey ||
    e.metaKey ||
    document.querySelector("dialog[open]")
  )
    return;
  if (e.key === " ") {
    if (e.target.matches("input,button") && !e.target.closest("#tracks,#toggle")) return;
    e.preventDefault();
    $("toggle").click();
  } else if (e.key.toLowerCase() === "r") listen(0);
  else if (/^[123]$/.test(e.key) && Number(e.key) < order.length) listen(Number(e.key));
};
for (const [button, id] of [
  ["how", "guide"],
  ["credits", "notices"],
]) {
  $(button).onclick = () => {
    stopPreview();
    pause();
    $(id).showModal();
  };
}
window.onresize = () => {
  if (player) transport();
  else if (file && !$("editor").hidden) drawSelection();
};
window.onpagehide = () => {
  if (mic) reset(true);
  stopPreview();
  pause();
};
