import { MSG, STATUS, STATUS_LABELS } from './shared/messages.js';
import { DEFAULTS, SESSION_KEY, loadPrefs } from './shared/defaults.js';
import { createTracker } from './vision/tracker.js';
import { createScrollPipeline } from './vision/pipeline.js';

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17]
];

const pill = document.getElementById('status');
const camToggle = document.getElementById('camToggle');
const scrollToggle = document.getElementById('scrollToggle');
const video = document.getElementById('video');
const canvas = document.getElementById('overlay');
const ctx = canvas.getContext('2d');
const gauge = document.getElementById('gauge');
const mark = document.getElementById('mark');
const readout = document.getElementById('readout');
const deltaEl = document.getElementById('delta');
const hintEl = document.getElementById('hint');

const ON = new Set([STATUS.INITIALIZING, STATUS.READY, STATUS.SCROLLING, STATUS.NO_HAND, STATUS.PAUSED]);

let bgStatus = STATUS.OFF;
let prefs = { ...DEFAULTS };
const pipeline = createScrollPipeline(prefs);
let previewVisible = false;
let stream = null;
let localTracker = null;
let rafId = null;
let lastDetectT = -1;
let lastRemoteFrameAt = 0;

function renderStatus(s) {
  bgStatus = s?.status || STATUS.OFF;
  pill.textContent = STATUS_LABELS[bgStatus] || bgStatus;
  pill.dataset.status = bgStatus;
  scrollToggle.textContent = ON.has(bgStatus) ? 'Stop scrolling' : 'Start scrolling';
  if (previewVisible && stream && !ON.has(bgStatus) && !localTracker) {
    startLocalTracker();
  }
}

function drawLandmarks(lm, pose) {
  const w = video.videoWidth || 640;
  const h = video.videoHeight || 480;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  ctx.clearRect(0, 0, w, h);
  if (!lm || lm.length < 21) return;

  const color = pose === 'open' ? '#4cc38a' : pose === 'peace' ? '#7c97ff' : pose === 'fist' ? '#ff7b6b' : '#e0a643';
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  for (const [a, b] of HAND_CONNECTIONS) {
    ctx.moveTo(lm[a].x * w, lm[a].y * h);
    ctx.lineTo(lm[b].x * w, lm[b].y * h);
  }
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  for (const p of lm) {
    ctx.beginPath();
    ctx.arc(p.x * w, p.y * h, 4, 0, Math.PI * 2);
    ctx.fill();
  }
}

function updateReadout({ pose, dir, dx, dy }) {
  readout.textContent = `Pose: ${pose} · Direction: ${dir}`;
  deltaEl.textContent = `dx ${dx} · dy ${dy} px`;
  const active = dx !== 0 || dy !== 0;
  gauge.dataset.live = String(active);
  const norm = Math.max(-1, Math.min(1, dy / Math.max(1, prefs.maxDelta)));
  mark.style.top = `${50 + norm * 42}%`;
}

function clearVisuals(msg = 'Camera preview is hidden. Click “Allow & show camera” to view.') {
  ctx.clearRect(0, 0, canvas.width || 640, canvas.height || 480);
  gauge.dataset.live = 'false';
  mark.style.top = '50%';
  readout.textContent = msg;
  deltaEl.textContent = 'dx 0 · dy 0 px';
}

let localTrackerPromise = null;

async function startLocalTracker() {
  if (localTracker || localTrackerPromise) return;
  localTrackerPromise = createTracker()
    .then((t) => {
      if (!previewVisible || ON.has(bgStatus)) { try { t.close(); } catch {} return; }
      localTracker = t;
    })
    .catch((err) => { hintEl.textContent = 'Preview tracker error: ' + (err?.message || err); })
    .finally(() => { localTrackerPromise = null; });
  await localTrackerPromise;
}

function stopLocalTracker() {
  try { localTracker?.close(); } catch { /* already closed */ }
  localTracker = null;
  lastDetectT = -1;
}

function hideCamera() {
  previewVisible = false;
  if (rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }
  camToggle.textContent = 'Allow & show camera';
  stopLocalTracker();
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  video.srcObject = null;
  hintEl.textContent = '';
  chrome.runtime.sendMessage({ type: MSG.PREVIEW_STATE, active: false }).catch(() => {});
  clearVisuals();
}

function loopLocal(now) {
  if (!previewVisible) return;
  rafId = requestAnimationFrame(loopLocal);

  // If background offscreen tracker is sending live frames, prefer those instead of running duplicate inference.
  if (ON.has(bgStatus) && performance.now() - lastRemoteFrameAt < 1000) {
    return;
  }

  if (!localTracker || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) return;
  const detectT = Math.floor(now);
  if (detectT <= lastDetectT) return;
  lastDetectT = detectT;

  const lm = localTracker.detectForVideo(video, detectT).landmarks?.[0];
  const aspect = (video.videoWidth / video.videoHeight) || 4 / 3;
  const step = pipeline.step(lm, aspect, now);
  drawLandmarks(lm, step.pose);
  updateReadout(step);
}

async function showCamera() {
  camToggle.disabled = true;
  hintEl.textContent = '';
  readout.textContent = 'Starting camera preview…';
  previewVisible = true;
  chrome.runtime.sendMessage({ type: MSG.PREVIEW_STATE, active: true }).catch(() => {});

  try {
    prefs = await loadPrefs();
    pipeline.updatePrefs(prefs);
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' }
    });
    if (!previewVisible) {
      stream.getTracks().forEach((t) => t.stop());
      stream = null;
      return;
    }
    video.srcObject = stream;
    await video.play();
    stream.getVideoTracks()[0]?.addEventListener('ended', () => {
      if (previewVisible) {
        hideCamera();
        hintEl.textContent = 'Camera preview disconnected.';
      }
    }, { once: true });

    if (!ON.has(bgStatus)) {
      await startLocalTracker();
      if (!previewVisible) { stopLocalTracker(); return; }
    }

    camToggle.textContent = 'Hide camera';
    readout.textContent = 'Waiting for hand…';
    rafId = requestAnimationFrame(loopLocal);
  } catch (err) {
    if (err?.name === 'NotReadableError' && ON.has(bgStatus)) {
      camToggle.textContent = 'Hide camera';
      hintEl.textContent = 'Camera video is busy in background tracker — showing live hand landmarks.';
      readout.textContent = 'Showing live landmarks from background tracker…';
    } else {
      hideCamera();
      hintEl.textContent = err?.name === 'NotAllowedError'
        ? 'Camera permission was not allowed. Click “Allow & show camera” and choose Allow.'
        : 'Could not start camera preview: ' + (err?.message || err);
    }
  } finally {
    camToggle.disabled = false;
  }
}

camToggle.addEventListener('click', () => {
  if (previewVisible) hideCamera();
  else showCamera();
});

scrollToggle.addEventListener('click', async () => {
  if (ON.has(bgStatus)) {
    await chrome.runtime.sendMessage({ type: MSG.STOP }).catch(() => {});
  } else {
    const perm = await navigator.permissions.query({ name: 'camera' }).catch(() => null);
    if (bgStatus === STATUS.CAMERA_DENIED || (perm && perm.state !== 'granted')) {
      await chrome.tabs.create({ url: chrome.runtime.getURL('setup.html') });
      return;
    }
    await chrome.runtime.sendMessage({ type: MSG.ENABLE }).catch(() => {});
  }
  const r = await chrome.runtime.sendMessage({ type: MSG.GET_STATUS }).catch(() => null);
  if (r?.ok) renderStatus(r);
});

document.getElementById('settings').addEventListener('click', () => chrome.runtime.openOptionsPage());

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (sender.id !== chrome.runtime.id || sender.tab) return;
  if (msg?.type === MSG.PREVIEW_FRAME && previewVisible) {
    lastRemoteFrameAt = performance.now();
    stopLocalTracker(); // background tracker is providing frames; avoid double inference
    drawLandmarks(msg.lm, msg.pose);
    updateReadout({ pose: msg.pose, dir: msg.dir, dx: msg.dx, dy: msg.dy });
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'session' && changes[SESSION_KEY]) {
    renderStatus(changes[SESSION_KEY].newValue);
  } else if (area === 'local') {
    loadPrefs().then((p) => { prefs = p; pipeline.updatePrefs(p); });
  }
});

addEventListener('pagehide', hideCamera);

chrome.runtime.sendMessage({ type: MSG.GET_STATUS }).then((r) => {
  if (r?.ok) renderStatus(r);
}).catch(() => {});
loadPrefs().then((p) => { prefs = p; pipeline.updatePrefs(p); });
