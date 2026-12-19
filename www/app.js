const STORAGE_KEY = "gz_spl_logs_v2";

const hzSlider = document.getElementById("hz-slider");
const hzIndicator = document.getElementById("hz-indicator");
const hdHz = document.getElementById("hd-hz");
const powerBtn = document.getElementById("power-btn");
const subBadge = document.getElementById("sub-badge");
const dangerBadge = document.getElementById("danger-badge");
const wooferWrapper = document.getElementById("woofer-wrapper");
const waveRings = document.querySelectorAll(".wave-ring");

const openDrawer = document.getElementById("open-drawer");
const closeDrawer = document.getElementById("close-drawer");
const drawer = document.getElementById("drawer");
const backdrop = document.getElementById("drawer-backdrop");

const segBtns = document.querySelectorAll(".seg-btn");

const noteHz = document.getElementById("note-hz");
const noteDb = document.getElementById("note-db");
const noteVol = document.getElementById("note-vol");
const saveNoteBtn = document.getElementById("save-note-btn");
const logBody = document.getElementById("log-body");

let audioCtx = null;
let osc = null;
let gainNode = null;
let isRunning = false;
let activeMode = "sine"; // "sine" oder "beat"
let animationFrameId = null;

// Beat-Modus Variablen
let beatTimer = null;
let currentVolume = 0;

function toggleDrawer(open) {
  drawer.classList.toggle("open", open);
  backdrop.classList.toggle("open", open);
}

openDrawer.addEventListener("click", () => toggleDrawer(true));
closeDrawer.addEventListener("click", () => toggleDrawer(false));
backdrop.addEventListener("click", () => toggleDrawer(false));

// Modus-Wechsel (Sine vs. Beat)
segBtns.forEach(btn => {
  btn.addEventListener("click", () => {
    segBtns.forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    activeMode = btn.dataset.mode;
    subBadge.textContent = activeMode === "sine" ? "SPL SINE" : "4/4 BEAT";

    if (isRunning) {
      restartAudio();
    }
  });
});

function updateUi(freq) {
  hzIndicator.textContent = `${freq} Hz`;
  hdHz.textContent = `${freq} Hz`;
  noteHz.value = freq;

  // Schutz-Indikator unter 25 Hz
  if (freq < 25) {
    dangerBadge.classList.remove("hidden");
  } else {
    dangerBadge.classList.add("hidden");
  }

  if (osc && isRunning) {
    osc.frequency.setTargetAtTime(freq, audioCtx.currentTime, 0.01);
  }
}

hzSlider.addEventListener("input", (e) => {
  updateUi(parseInt(e.target.value));
});

// Animations-Loop für den Hub (Excursion)
function animateHub() {
  if (!isRunning) {
    wooferWrapper.style.transform = "scale(1)";
    waveRings.forEach(r => r.style.opacity = 0);
    return;
  }

  const freq = parseInt(hzSlider.value);
  // Tiefere Frequenzen erzeugen physisch mehr Hub
  const maxExcursion = freq < 25 ? 1.25 : freq < 40 ? 1.15 : 1.06;

  let scale = 1;
  if (activeMode === "beat") {
    // Kopplung an die aktuelle Beat-Lautstärke
    scale = 1 + (maxExcursion - 1) * currentVolume;
  } else {
    // Kontinuierliche Schwingung bei Dauerton
    const t = Date.now() * 0.001 * freq * Math.PI;
    const wave = Math.sin(t);
    scale = 1 + (maxExcursion - 1) * (0.5 + 0.5 * wave);
  }

  wooferWrapper.style.transform = `scale(${scale})`;

  // Pulsierende Soundwellen
  waveRings.forEach((ring, idx) => {
    const intensity = (scale - 1) * 4;
    ring.style.opacity = Math.min(1, intensity * (idx === 0 ? 0.8 : 0.4));
    ring.style.transform = `translate(-50%, -50%) scale(${scale + idx * 0.1})`;
  });

  animationFrameId = requestAnimationFrame(animateHub);
}

function stopAudio() {
  if (beatTimer) {
    clearInterval(beatTimer);
    beatTimer = null;
  }
  if (osc) {
    try { osc.stop(); osc.disconnect(); } catch(e){}
    osc = null;
  }
  if (gainNode) {
    try { gainNode.disconnect(); } catch(e){}
    gainNode = null;
  }
  if (audioCtx) {
    audioCtx.close().catch(() => {});
    audioCtx = null;
  }
  if (animationFrameId) {
    cancelAnimationFrame(animationFrameId);
  }
  isRunning = false;
  currentVolume = 0;
  powerBtn.textContent = "START SPL";
  powerBtn.classList.remove("active");
  wooferWrapper.style.transform = "scale(1)";
  waveRings.forEach(r => r.style.opacity = 0);
}

function startAudio() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  audioCtx = new AudioContextClass();
  osc = audioCtx.createOscillator();
  gainNode = audioCtx.createGain();

  osc.type = "sine";
  const freq = parseInt(hzSlider.value);
  osc.frequency.setValueAtTime(freq, audioCtx.currentTime);

  osc.connect(gainNode);
  gainNode.connect(audioCtx.destination);
  osc.start();

  isRunning = true;
  powerBtn.textContent = "STOP SPL";
  powerBtn.classList.add("active");

  if (activeMode === "beat") {
    // 4/4 Beat Taktung (130 BPM = ~461ms pro Beat)
    const beatIntervalMs = 461;
    gainNode.gain.setValueAtTime(0, audioCtx.currentTime);
    currentVolume = 0;

    beatTimer = setInterval(() => {
      const now = audioCtx.currentTime;
      // Kick: schlagartiger Peak, dann schneller Abfall
      gainNode.gain.setValueAtTime(0, now);
      gainNode.gain.linearRampToValueAtTime(0.5, now + 0.02);
      gainNode.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

      // Animation-Feedback für Hub
      currentVolume = 1;
      setTimeout(() => { currentVolume = 0.05; }, 180);
    }, beatIntervalMs);
  } else {
    // Dauerton (SINE)
    gainNode.gain.setValueAtTime(0, audioCtx.currentTime);
    gainNode.gain.linearRampToValueAtTime(0.4, audioCtx.currentTime + 0.1);
  }

  animateHub();
}

function restartAudio() {
  stopAudio();
  setTimeout(startAudio, 80);
}

powerBtn.addEventListener("click", () => {
  if (isRunning) {
    stopAudio();
  } else {
    startAudio();
  }
});

// === NOTIZEN-LOGBUCH ===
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

// Initialisierung
updateUi(35);
renderNotes();
