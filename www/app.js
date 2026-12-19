const appEl = document.getElementById('app');
const freqValue = document.getElementById('freq-value');
const sliderCurrent = document.getElementById('slider-current');
const freqSlider = document.getElementById('freq-slider');
const stepDown = document.getElementById('step-down');
const stepUp = document.getElementById('step-up');
const startBtn = document.getElementById('start-btn');
const subWarning = document.getElementById('sub-warning');
const modeBadge = document.getElementById('mode-badge');
const modeButtons = document.querySelectorAll('.mode-btn');

let currentFreq = 44;
let currentMode = 'sine';
let isRunning = false;

let audioCtx = null;
let osc = null;
let gainNode = null;
let beatTimer = null;
let sweepTimer = null;

function computeTargetGain(freq) {
  if (!isRunning) return 0.0001;
  // Digitaler Sub-25Hz Auto-Trim (kein Eingriff am Amp-Gain)
  if (freq <= 25) return 0.18;
  return 0.45;
}

function syncUI() {
  freqValue.textContent = String(currentFreq);
  sliderCurrent.textContent = `${currentFreq} Hz`;
  freqSlider.value = String(currentFreq);

  const isSubDanger = currentFreq <= 25;
  subWarning.classList.toggle('active', isSubDanger);

  startBtn.classList.toggle('running', isRunning);
  startBtn.textContent = isRunning ? '■ STOP SPL' : '▶ START SPL';
  appEl.classList.toggle('playing', isRunning);

  const labels = {
    sine: '● SPL SINE',
    beat: '● 4/4 BEAT',
    sweep: '● SLOW SWEEP',
  };
  modeBadge.textContent = labels[currentMode] || '● SPL SINE';

  if (osc && audioCtx) {
    osc.frequency.setTargetAtTime(currentFreq, audioCtx.currentTime, 0.03);
  }
  if (gainNode && audioCtx) {
    gainNode.gain.setTargetAtTime(computeTargetGain(currentFreq), audioCtx.currentTime, 0.06);
  }
}

function stopTimers() {
  clearInterval(beatTimer);
  clearInterval(sweepTimer);
  beatTimer = null;
  sweepTimer = null;
}

function startAudio() {
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AudioContextClass();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume();
  }

  osc = audioCtx.createOscillator();
  gainNode = audioCtx.createGain();
  osc.type = 'sine';
  osc.frequency.value = currentFreq;

  gainNode.gain.setValueAtTime(0.0001, audioCtx.currentTime);
  osc.connect(gainNode);
  gainNode.connect(audioCtx.destination);
  osc.start();

  isRunning = true;
  syncUI();

  if (currentMode === 'beat') {
    let high = true;
    beatTimer = setInterval(() => {
      if (!gainNode || !audioCtx) return;
      const base = computeTargetGain(currentFreq);
      gainNode.gain.setTargetAtTime(high ? base : 0.03, audioCtx.currentTime, 0.02);
      high = !high;
    }, 300);
  } else if (currentMode === 'sweep') {
    let dir = 1;
    sweepTimer = setInterval(() => {
      currentFreq += dir;
      if (currentFreq >= 55) dir = -1;
      if (currentFreq <= 22) dir = 1;
      syncUI();
    }, 220);
  }
}

function stopAudio() {
  isRunning = false;
  stopTimers();
  if (gainNode && audioCtx) {
    gainNode.gain.setTargetAtTime(0.0001, audioCtx.currentTime, 0.04);
  }
  setTimeout(() => {
    if (!isRunning && osc) {
      try { osc.stop(); osc.disconnect(); } catch (_) {}
      osc = null;
    }
  }, 120);
  syncUI();
}

stepDown.addEventListener('click', () => {
  currentFreq = Math.max(5, currentFreq - 1);
  syncUI();
});

stepUp.addEventListener('click', () => {
  currentFreq = Math.min(60, currentFreq + 1);
  syncUI();
});

freqSlider.addEventListener('input', (e) => {
  currentFreq = Number(e.target.value);
  syncUI();
});

startBtn.addEventListener('click', () => {
  if (isRunning) stopAudio();
  else startAudio();
});

modeButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    modeButtons.forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    currentMode = btn.dataset.mode;
    if (isRunning) {
      stopAudio();
      startAudio();
    } else {
      syncUI();
    }
  });
});

syncUI();
