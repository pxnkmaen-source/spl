const STORAGE_KEY = "gz_spl_logs_v3";

const hzSlider = document.getElementById("hz-slider");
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

// Skala-Ticks generieren (exakt wie im Mockup)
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
let activeMode = "sine"; // "sine" | "beat"
let beatTimer = null;
let currentVolume = 0;
let phase = 0;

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
    statusText.textContent = activeMode === "sine" ? "SPL SINE" : "4/4 BEAT";
    if (isRunning) {
      restartAudio();
    }
  });
});

function updateUi(freq) {
  hdHz.textContent = `${freq} Hz`;
  sliderCurrentHz.textContent = `${freq} Hz`;
  noteHz.value = freq;

  if (freq < 25) {
    dangerPill.classList.remove("hidden");
  } else {
    dangerPill.classList.add("hidden");
  }

  if (osc && isRunning && audioCtx) {
    osc.frequency.setTargetAtTime(freq, audioCtx.currentTime, 0.015);
  }
}

hzSlider.addEventListener("input", (e) => {
  updateUi(parseInt(e.target.value, 10));
});

// Zeichnet die konzentrischen Bögen + Waveform-Balken hinter dem Subwoofer
function drawFX(intensity, freq) {
  const w = fxCanvas.width;
  const h = fxCanvas.height;
  const cx = w / 2;
  const cy = h / 2;

  ctx.clearRect(0, 0, w, h);

  // 1. Konzentrische Schallwellen-Bögen (wie im Bild)
  const radii = [125, 146, 168];
  radii.forEach((r, idx) => {
    const dynR = r + intensity * (idx + 1) * 7;
    const alpha = isRunning ? (0.16 + intensity * 0.22 - idx * 0.04) : (0.12 - idx * 0.025);
    ctx.strokeStyle = `rgba(111, 227, 242, ${Math.max(0.03, alpha)})`;
    ctx.lineWidth = 1.6;

    // Bogen oben-links
    ctx.beginPath();
    ctx.arc(cx, cy, dynR, Math.PI * 1.18, Math.PI * 1.48);
    ctx.stroke();

    // Bogen oben-rechts
    ctx.beginPath();
    ctx.arc(cx, cy, dynR, Math.PI * 1.62, Math.PI * 1.88);
    ctx.stroke();

    // Bogen unten-links
    ctx.beginPath();
    ctx.arc(cx, cy, dynR, Math.PI * 0.62, Math.PI * 0.88);
    ctx.stroke();

    // Bogen unten-rechts
    ctx.beginPath();
    ctx.arc(cx, cy, dynR, Math.PI * 0.14, Math.PI * 0.42);
    ctx.stroke();
  });

  // 2. Vertikale Waveform-Balken links & rechts vom Korb
  const barCount = 54;
  const barSpacing = w / barCount;
  for (let i = 0; i < barCount; i++) {
    const x = i * barSpacing + barSpacing / 2;
    const distFromCenter = Math.abs(x - cx) / (w / 2);

    // Nur außen deutlich sichtbar, innen sanft ausblenden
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
      currentVolume *= 0.88; // sanftes Zurückfedern nach jedem Kick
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

  const freq = parseInt(hzSlider.value, 10);
  osc.type = "sine";
  osc.frequency.setValueAtTime(freq, audioCtx.currentTime);

  osc.connect(gainNode);
  gainNode.connect(audioCtx.destination);
  osc.start();

  isRunning = true;
  powerBtn.classList.add("active");
  powerIcon.textContent = "■";
  powerLabel.textContent = "STOP SPL";

  if (activeMode === "beat") {
    // Echter 4/4 Takt (130 BPM ≈ 461 ms pro Schlag)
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
      <td><button class="del-btn" onclick="deleteNote(${index})">×</button></td>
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

saveNoteBtn.addEventListener("click", () => {
  const hz = noteHz.value || hzSlider.value;
  const db = noteDb.value.trim();
  const vol = noteVol.value.trim();
  if (!db) return;

  const notes = loadNotes();
  notes.unshift({ hz, db, vol: vol || "-" });
  localStorage.setItem(STORAGE_KEY, JSON.stringify(notes));

  noteDb.value = "";
  noteVol.value = "";
  renderNotes();
});

updateUi(35);
renderNotes();
