const freqInput = document.getElementById("freq-input");
const bpmInput = document.getElementById("bpm-input");
const gainSlider = document.getElementById("gain-slider");
const toggleBtn = document.getElementById("toggle-beat");
const exportBtn = document.getElementById("export-wav");
const stateEl = document.getElementById("engine-state");
const statusEl = document.getElementById("status-msg");
const patternButtons = document.querySelectorAll("#patterns .preset");

let audioCtx = null;
let stepTimer = null;
let isPlaying = false;
let stepIndex = 0;
let activePattern = "4on4";

patternButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    patternButtons.forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    activePattern = btn.dataset.pattern;
  });
});

function shouldTrigger(pattern, step) {
  if (pattern === "4on4") return step % 4 === 0;
  if (pattern === "offbeat") return step % 4 === 2;
  if (pattern === "burst") return step % 16 < 4;
  return false;
}

function triggerSubHit(ctx, freq, peakGain, startTime, duration = 0.16) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = "sine";
  osc.frequency.setValueAtTime(freq * 1.15, startTime);
  osc.frequency.exponentialRampToValueAtTime(Math.max(15, freq), startTime + 0.035);

  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(startTime);
  osc.stop(startTime + duration + 0.02);
}

function startBeat() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  audioCtx = audioCtx || new AudioContextClass();
  if (audioCtx.state === "suspended") audioCtx.resume();

  const bpm = Math.max(60, Math.min(220, Number(bpmInput.value) || 140));
  const freq = Math.max(15, Math.min(120, Number(freqInput.value) || 35));
  const stepMs = (60 / bpm / 4) * 1000;

  isPlaying = true;
  stepIndex = 0;
  toggleBtn.textContent = "Stop";
  stateEl.textContent = "LIVE";
  statusEl.textContent = `Läuft: ${freq} Hz @ ${bpm} BPM (${activePattern})`;

  stepTimer = setInterval(() => {
    if (!isPlaying || !audioCtx) return;
    const peak = Number(gainSlider.value) || 0.4;
    if (shouldTrigger(activePattern, stepIndex)) {
      triggerSubHit(
        audioCtx,
        freq,
        peak,
        audioCtx.currentTime,
        activePattern === "burst" ? 0.28 : 0.18
      );
    }
    stepIndex = (stepIndex + 1) % 64;
  }, stepMs);
}

function stopBeat() {
  isPlaying = false;
  clearInterval(stepTimer);
  stepTimer = null;
  toggleBtn.textContent = "Start";
  stateEl.textContent = "AUS";
  statusEl.textContent = "Gestoppt.";
}

toggleBtn.addEventListener("click", () => {
  if (isPlaying) stopBeat();
  else startBeat();
});

function encodeWav(samples, sampleRate) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const writeStr = (off, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, samples.length * 2, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }
  return new Blob([buffer], { type: "audio/wav" });
}

async function blobToBase64(blob) {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

exportBtn.addEventListener("click", async () => {
  const sampleRate = 44100;
  const durationSec = 8;
  const bpm = Math.max(60, Math.min(220, Number(bpmInput.value) || 140));
  const freq = Math.max(15, Math.min(120, Number(freqInput.value) || 35));
  const peak = Number(gainSlider.value) || 0.4;

  const offline = new OfflineAudioContext(1, sampleRate * durationSec, sampleRate);
  const stepSec = 60 / bpm / 4;
  const totalSteps = Math.floor(durationSec / stepSec);

  for (let step = 0; step < totalSteps; step++) {
    if (shouldTrigger(activePattern, step)) {
      triggerSubHit(
        offline,
        freq,
        peak,
        step * stepSec,
        activePattern === "burst" ? 0.28 : 0.18
      );
    }
  }

  const rendered = await offline.startRendering();
  const wavBlob = encodeWav(rendered.getChannelData(0), sampleRate);
  const fileName = `beat-${freq}hz-${bpm}bpm.wav`;

  const cap = window.Capacitor;
  const Filesystem = cap?.Plugins?.Filesystem;
  const Share = cap?.Plugins?.Share;

  if (cap?.isNativePlatform?.() && Filesystem && Share) {
    const base64Data = await blobToBase64(wavBlob);
    const saved = await Filesystem.writeFile({
      path: fileName,
      data: base64Data,
      directory: "CACHE",
    });
    await Share.share({
      title: fileName,
      url: saved.uri,
    });
    statusEl.textContent = `In-App gespeichert & geteilt (${fileName}).`;
    return;
  }

  const url = URL.createObjectURL(wavBlob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
  statusEl.textContent = `WAV exportiert (${freq} Hz, ${bpm} BPM).`;
});