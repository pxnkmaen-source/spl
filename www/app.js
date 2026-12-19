const STORAGE_KEY = "gz_spl_logs_v1";

const hzSlider = document.getElementById("hz-slider");
const hzVal = document.getElementById("hz-val");
const hdHz = document.getElementById("hd-hz");
const powerBtn = document.getElementById("power-btn");
const modeBadge = document.getElementById("mode-badge");

const openDrawer = document.getElementById("open-drawer");
const closeDrawer = document.getElementById("close-drawer");
const drawer = document.getElementById("drawer");
const backdrop = document.getElementById("drawer-backdrop");

const segBtns = document.querySelectorAll(".seg-btn");
const canvas = document.getElementById("woof-canvas");
const ctx = canvas.getContext("2d");

// Notiz-Elemente
const noteHz = document.getElementById("note-hz");
const noteDb = document.getElementById("note-db");
const noteVol = document.getElementById("note-vol");
const saveNoteBtn = document.getElementById("save-note-btn");
const logBody = document.getElementById("log-body");

let audioCtx = null;
let osc = null;
let gainNode = null;
let isRunning = false;
let activeMode = "sine"; // 'sine' oder 'beat'
let beatInterval = null;
let beatAmplitude = 1; // Für den 4/4 Kicks
let excursion = 0;

function toggleDrawer(open) {
  drawer.classList.toggle("open", open);
  backdrop.classList.toggle("open", open);
}

openDrawer.addEventListener("click", () => toggleDrawer(true));
closeDrawer.addEventListener("click", () => toggleDrawer(false));
backdrop.addEventListener("click", () => toggleDrawer(false));

// Modus-Wechsel
segBtns.forEach(btn => {
  btn.addEventListener("click", () => {
    segBtns.forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    activeMode = btn.dataset.mode;
    modeBadge.textContent = activeMode === "sine" ? "SPL SINE" : "4/4 BEAT";

    if (isRunning) {
      restartAudioLoop(); // Audio-Engine anpassen
    }
  });
});

function updateUi(freq) {
  hzVal.textContent = `${freq} Hz`;
  hdHz.textContent = `${freq} Hz`;
  
  if (osc && isRunning) {
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
  }
}

hzSlider.addEventListener("input", (e) => {
  updateUi(parseInt(e.target.value));
});

function drawWoofer() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const cx = canvas.width / 2;
  const cy = canvas.height / 2;
  
  const freq = parseInt(hzSlider.value);
  const baseRange = freq < 45 ? 75 : Math.max(10, 80 - (freq / 5));
  const currentEx = baseRange * excursion;

  // Sicken/Surround
  ctx.beginPath();
  ctx.arc(cx, cy, 120 + currentEx * 0.2, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(0, 242, 254, 0.2)";
  ctx.lineWidth = 16;
  ctx.stroke();

  // Membran (Cone)
  ctx.beginPath();
  ctx.arc(cx, cy, 80 + currentEx, 0, Math.PI * 2);
  const grad = ctx.createRadialGradient(cx, cy, 10, cx, cy, 100 + currentEx);
  grad.addColorStop(0, "#252833");
  grad.addColorStop(1, "#0a0b0f");
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = "#5a5e70";
  ctx.lineWidth = 4;
  ctx.stroke();

  // Dustcap
  ctx.beginPath();
  ctx.arc(cx, cy, 35 + currentEx * 0.1, 0, Math.PI * 2);
  ctx.fillStyle = "#14161d";
  ctx.fill();
}

function renderLoop() {
  requestAnimationFrame(renderLoop);
  drawWoofer();
}
renderLoop();

function stopAudio() {
  if (beatInterval) {
    clearInterval(beatInterval);
    beatInterval = null;
  }
  if (osc) {
    try { osc.stop(); osc.disconnect(); } catch {}
  }
  if (audioCtx) {
    audioCtx.close().catch(() => {});
  }
  isRunning = false;
  excursion = 0;
  powerBtn.textContent = "Start SPL";
  powerBtn.className = "btn power-off";
}

function startAudio() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  audioCtx = new AudioContextClass();
  osc = audioCtx.createOscillator();
  gainNode = audioCtx.createGain();

  osc.type = "sine";
  osc.frequency.setValueAtTime(parseInt(hzSlider.value), audioCtx.currentTime);

  gainNode.gain.setValueAtTime(0.5, audioCtx.currentTime);

  osc.connect(gainNode);
  gainNode.connect(audioCtx.destination);
  osc.start();

  isRunning = true;
  powerBtn.textContent = "Stop SPL";
  powerBtn.className = "btn power-on";

  if (activeMode === "beat") {
    // 140 BPM entspricht ca. 428ms Step
    beatAmplitude = 0;
    beatInterval = setInterval(() => {
      beatAmplitude = 1;
      setTimeout(() => beatAmplitude = 0, 100); // Kicker
    }, 428);
  } else {
    beatAmplitude = 0.8; // Dauerton
  }
}

function restartAudioLoop() {
  stopAudio();
  setTimeout(startAudio, 100);
}

// Physikalischer Auslenkungs-Simulator für die Animation
setInterval(() => {
  if (!isRunning) {
    excursion = 0;
    return;
  }
  // Simuliert die Membranbewegung abhängig vom Modus
  if (activeMode === "beat") {
    excursion = Math.min(1, excursion + (beatAmplitude === 1 ? 0.8 : -0.2));
  } else {
    // Statische Vibration bei Dauerton
    excursion = 0.5 + Math.sin(Date.now() * 0.05) * 0.3;
  }
}, 30);

powerBtn.addEventListener("click", () => {
  if (isRunning) {
    stopAudio();
  } else {
    startAudio();
  }
});

// === LOGBUCH FUNKTIONEN ===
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
      <td>${item.hz}Hz</td>
      <td><strong>${item.db}dB</strong></td>
      <td>${item.vol}</td>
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
  const hz = noteHz.value.trim();
  const db = noteDb.value.trim();
  const vol = noteVol.value.trim();

  if (!hz || !db) return;

  const notes = loadNotes();
  notes.unshift({ hz, db, vol: vol || "-" });
  localStorage.setItem(STORAGE_KEY, JSON.stringify(notes));

  noteHz.value = "";
  noteDb.value = "";
  noteVol.value = "";
  renderNotes();
});

renderNotes();
