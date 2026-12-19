const STORAGE_KEY = "gz_spl_logs_v3";

const hzSlider = document.getElementById("hz-slider");
const hzMinus = document.getElementById("hz-minus");
const hzPlus = document.getElementById("hz-plus");
const hdHz = document.getElementById("hd-hz");
const sliderCurrentHz = document.getElementById("slider-current-hz");
const statusText = document.getElementById("status-text");
const dangerPill = document.getElementById("danger-pill");
const powerBtn = document.getElementById("power-btn");
const powerIcon = document.getElementById("power-icon");
const powerLabel = document.getElementById("power-label");
const modeBtns = document.querySelectorAll(".mode-btn");
const wooferWrapper = document.getElementById("woofer-wrapper");
const ambientGlow = document.getElementById("ambient-glow");

const fxCanvas = document.getElementById("fx-canvas");
const ctx = fxCanvas.getContext("2d");

// Drawer / Notizen
const openDrawer = document.getElementById("open-drawer");
const closeDrawer = document.getElementById("close-drawer");
const drawer = document.getElementById("drawer");
const backdrop = document.getElementById("drawer-backdrop");
const noteHz = document.getElementById("note-hz");
const noteDb = document.getElementById("note-db");
const noteVol = document.getElementById("note-vol");
const saveNoteBtn = document.getElementById("save-note-btn");
const logBody = document.getElementById("log-body");

// Skala-Ticks generieren
function buildTicks(containerId) {
  const el = document.getElementById(containerId);
  el.innerHTML = "";
  const total = 44;
  for (let i = 0; i <= total; i++) {
    const tick = document.createElement("span");
    tick.className = i % 5 === 0 ? "tick major" : "tick";
    el.appendChild(tick);
  }
}
buildTicks("ticks-top");
buildTicks("ticks-bottom");

let audioCtx = null;
let osc = null;
let gainNode = null;
let isRunning = false;
let activeMode = "sine"; // "sine" | "beat" | "sweep"
let beatTimer = null;
let sweepTimer = null;
let currentVolume = 0;
let phase = 0;

// Sweep-Grenzen für die Peak-Suche
const SWEEP_MIN = 25;
const SWEEP_MAX = 55;
const SWEEP_STEP_MS = 450;

function toggleDrawer(open) {
  drawer.classList.toggle("open", open);
  backdrop.classList.toggle("open", open);
}
openDrawer.addEventListener("click", () => toggleDrawer(true));
closeDrawer.addEventListener("click", () => toggleDrawer(false));
backdrop.addEventListener("click", () => toggleDrawer(false));

// Modus umschalten
modeBtns.forEach(btn => {
  btn.addEventListener("click", () => {
    modeBtns.forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    activeMode = btn.dataset.mode;

    if (activeMode === "sine") statusText.textContent = "SPL SINE";
    if (activeMode === "beat") statusText.textContent = "4/4 BEAT";
    if (activeMode === "sweep") statusText.textContent = "SWEEP 25–55";

    if (isRunning) {
      restartAudio();
    }
  });
});

function setFrequency(freq) {
  const clamped = Math.max(5, Math.min(60, parseInt(freq, 10) || 35));
  hzSlider.value = clamped;
  hdHz.textContent = `${clamped} Hz`;
  sliderCurrentHz.textContent = `${clamped} Hz`;
  noteHz.value = clamped;

  if (clamped < 25) {
    dangerPill.classList.remove("hidden");
  } else {
    dangerPill.classList.add("hidden");
  }

  if (osc && isRunning && audioCtx) {
    osc.frequency.setTargetAtTime(clamped, audioCtx.currentTime, 0.02);
  }
}

hzSlider.addEventListener("input", (e) => {
  setFrequency(e.target.value);
});

// +/- 1 Hz Feintuning-Buttons
hzMinus.addEventListener("click", () => {
  setFrequency(parseInt(hzSlider.value, 10) - 1);
});

hzPlus.addEventListener("click", () => {
  setFrequency(parseInt(hzSlider.value, 10) + 1);
});

// Zeichnet die konzentrischen Bögen + Waveform-Balken hinter dem Subwoofer
function drawFX(intensity, freq) {
  const w = fxCanvas.width;
  const h = fxCanvas.height;
  const cx = w / 2;
  const cy = h / 2;

  ctx.clearRect(0, 0, w, h);

  const radii = [125, 146, 168];
  radii.forEach((r, idx) => {
    const dynR = r + intensity * (idx + 1) * 7;
    const alpha = isRunning ? (0.16 + intensity * 0.22 - idx * 0.04) : (0.12 - idx * 0.025);
    ctx.strokeStyle = `rgba(111, 227, 242, ${Math.max(0.03, alpha)})`;
    ctx.lineWidth = 1.6;

    ctx.beginPath();
    ctx.arc(cx, cy, dynR, Math.PI * 1.18, Math.PI * 1.48);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, dynR, Math.PI * 1.62, Math.PI * 1.88);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, dynR, Math.PI * 0.62, Math.PI * 0.88);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, dynR, Math.PI * 0.14, Math.PI * 0.42);
    ctx.stroke();
  });

  const barCount = 54;
  const barSpacing = w / barCount;
  for (let i = 0; i < barCount; i++) {
    const x = i * barSpacing + barSpacing / 2;
    const distFromCenter = Math.abs(x - cx) / (w / 2);
    const envelope = Math.sin(distFromCenter * Math.PI);
    const wave = Math.abs(Math.sin(phase * 0.12 + i * (0.28 + freq * 0.004)));
    const baseHeight = 8 + envelope * 42;
    const height = isRunning ? baseHeight * (0.45 + intensity * 0.95) * (0.4 + wave * 0.8) : baseHeight * 0.55;

    const alpha = isRunning ? 0.14 + intensity * 0.25 : 0.12;
    ctx.strokeStyle = `rgba(111, 227, 242, ${alpha * (0.4 + envelope)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, cy - height / 2);
    ctx.lineTo(x, cy + height / 2);
    ctx.stroke();
  }
}

function renderLoop() {
  phase += 1;
  const freq = parseInt(hzSlider.value, 10);
  let excursionIntensity = 0;

  if (isRunning) {
    const maxScale = freq < 25 ? 1.19 : freq < 40 ? 1.13 : 1.07;

    if (activeMode === "beat") {
      excursionIntensity = currentVolume;
      currentVolume *= 0.88;
    } else {
      const wave = 0.5 + 0.5 * Math.sin(Date.now() * 0.001 * freq * Math.PI * 0.5);
      excursionIntensity = 0.35 + wave * 0.65;
    }

    const scale = 1 + (maxScale - 1) * excursionIntensity;
    wooferWrapper.style.transform = `scale(${scale.toFixed(4)})`;
    ambientGlow.style.transform = `scale(${(1 + excursionIntensity * 0.18).toFixed(3)})`;
  } else {
    wooferWrapper.style.transform = "scale(1)";
    ambientGlow.style.transform = "scale(1)";
  }

  drawFX(excursionIntensity, freq);
  requestAnimationFrame(renderLoop);
}
requestAnimationFrame(renderLoop);

function stopAudio() {
  if (beatTimer) {
    clearInterval(beatTimer);
    beatTimer = null;
  }
  if (sweepTimer) {
    clearInterval(sweepTimer);
    sweepTimer = null;
  }
  if (osc) {
    try { osc.stop(); osc.disconnect(); } catch (e) {}
    osc = null;
  }
  if (gainNode) {
    try { gainNode.disconnect(); } catch (e) {}
    gainNode = null;
  }
  if (audioCtx) {
    audioCtx.close().catch(() => {});
    audioCtx = null;
  }
  isRunning = false;
  currentVolume = 0;
  powerBtn.classList.remove("active");
  powerIcon.textContent = "▶";
  powerLabel.textContent = "START SPL";
}

function startAudio() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  audioCtx = new AudioContextClass();
  osc = audioCtx.createOscillator();
  gainNode = audioCtx.createGain();

  let startFreq = parseInt(hzSlider.value, 10);
  if (activeMode === "sweep") {
    startFreq = SWEEP_MIN;
    setFrequency(SWEEP_MIN);
  }

  osc.type = "sine";
  osc.frequency.setValueAtTime(startFreq, audioCtx.currentTime);

  osc.connect(gainNode);
  gainNode.connect(audioCtx.destination);
  osc.start();

  isRunning = true;
  powerBtn.classList.add("active");
  powerIcon.textContent = "■";
  powerLabel.textContent = "STOP SPL";

  if (activeMode === "beat") {
    const triggerKick = () => {
      if (!audioCtx || !gainNode) return;
      const now = audioCtx.currentTime;
      gainNode.gain.cancelScheduledValues(now);
      gainNode.gain.setValueAtTime(0.001, now);
      gainNode.gain.linearRampToValueAtTime(0.65, now + 0.015);
      gainNode.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      currentVolume = 1;
    };

    triggerKick();
    beatTimer = setInterval(triggerKick, 461);
  } else if (activeMode === "sweep") {
    gainNode.gain.setValueAtTime(0.001, audioCtx.currentTime);
    gainNode.gain.linearRampToValueAtTime(0.45, audioCtx.currentTime + 0.08);

    let currentSweepHz = SWEEP_MIN;
    sweepTimer = setInterval(() => {
      currentSweepHz += 1;
      if (currentSweepHz > SWEEP_MAX) {
        currentSweepHz = SWEEP_MIN;
      }
      setFrequency(currentSweepHz);
    }, SWEEP_STEP_MS);
  } else {
    gainNode.gain.setValueAtTime(0.001, audioCtx.currentTime);
    gainNode.gain.linearRampToValueAtTime(0.45, audioCtx.currentTime + 0.08);
  }
}

function restartAudio() {
  stopAudio();
  setTimeout(startAudio, 60);
}

powerBtn.addEventListener("click", () => {
  if (isRunning) {
    stopAudio();
  } else {
    startAudio();
  }
});

// === LOGBUCH ===
function loadNotes() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
  } catch {
    return [];
  }
}

function renderNotes() {
  const notes = loadNotes();
  logBody.innerHTML = "";
  notes.forEach((item, index) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${item.hz} Hz</td>
      <td><strong>${item.db} dB</strong></td>
      <td>Vol ${item.vol}</td>
      <td><button type="button" class="del-btn" onclick="deleteNote(${index})">×</button></td>
    `;
    logBody.appendChild(tr);
  });
}

window.deleteNote = (index) => {
  const notes = loadNotes();
  notes.splice(index, 1);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(notes));
  renderNotes();
};

saveNoteBtn.addEventListener("click", (e) => {
  e.preventDefault();
  const hz = noteHz.value.trim() || hzSlider.value;
  const dbRaw = noteDb.value.trim().replace(",", ".");
  const vol = noteVol.value.trim();

  if (!dbRaw) {
    noteDb.focus();
    return;
  }

  const notes = loadNotes();
  notes.unshift({ hz, db: dbRaw, vol: vol || "-" });
  localStorage.setItem(STORAGE_KEY, JSON.stringify(notes));

  noteDb.value = "";
  noteVol.value = "";
  noteDb.blur();
  renderNotes();
});

setFrequency(35);
renderNotes();
