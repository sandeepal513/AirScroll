// Runs invisibly in a Chrome offscreen document: camera -> hand landmarks -> gesture -> scroll deltas.
// Offscreen documents only have chrome.runtime, so preferences come from the service worker.
import { MSG, STATUS } from './shared/messages.js';
import { DEFAULTS, sanitize } from './shared/defaults.js';
import { createTracker } from './vision/tracker.js';
import { createScrollPipeline } from './vision/pipeline.js';

const video = document.getElementById('video');
let prefs = { ...DEFAULTS };
let stream = null, tracker = null, worker = null, sessionId = null;
const pipeline = createScrollPipeline(prefs);
let running = false, inflight = false, previewActive = false;
let lastSentAt = 0, lastT = 0, lastDetectT = -1, noHandSince = null;
let currentKey = null, hint = '', hintAt = 0;

const send = (m) => chrome.runtime.sendMessage(m).catch(() => null);

function resetMotion() { pipeline.reset(); }
async function fetchPrefs() {
  const r = await send({ type: MSG.GET_PREFS });
  prefs = sanitize(r?.prefs);
  pipeline.updatePrefs(prefs);
}

function setStatus(status, detail = hint) {
  const key = status + '|' + detail;
  if (key === currentKey) return;
  currentKey = key;
  send({ type: MSG.STATUS, status, detail, sessionId });
}

function explain(err) {
  const name = err?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') return { status: STATUS.CAMERA_DENIED, detail: 'Camera access has not been allowed. Click Start in the AirScroll popup and allow the camera.' };
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return { status: STATUS.ERROR, detail: 'No camera found. Connect a webcam and click Start.' };
  if (name === 'NotReadableError') return { status: STATUS.ERROR, detail: 'The camera is in use by another app. Close it and click Start.' };
  return { status: STATUS.ERROR, detail: 'Could not start: ' + (err?.message || err) };
}

function stopLocal() {
  running = false;
  worker?.terminate(); worker = null;
  try { tracker?.close(); } catch { /* already closed */ }
  tracker = null;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null; video.srcObject = null;
  resetMotion(); sessionId = null; inflight = false;
  lastT = 0; lastDetectT = -1; noHandSince = null;
}

function fatal(err) {
  const { status, detail } = explain(err);
  stopLocal();
  send({ type: MSG.STATUS, status, detail }); // the service worker closes this document
}

function startIntervalFallback() {
  worker?.terminate();
  const id = setInterval(onTick, Math.round(1000 / prefs.fps));
  worker = { terminate: () => clearInterval(id), postMessage() {} };
}

function startTicker() {
  worker?.terminate();
  try {
    worker = new Worker(new URL('./tick-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = onTick;
    worker.onerror = () => { if (running) startIntervalFallback(); };
    worker.postMessage({ type: 'start', ms: Math.round(1000 / prefs.fps) });
  } catch {
    startIntervalFallback();
  }
}

function onTick() {
  if (!running || !tracker || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) return;
  try { process(performance.now()); } catch (err) { fatal(err); }
}

const HINTS = {
  'no-focus': 'Click the browser window you want to scroll.',
  'unsupported-page': 'This page can’t be scrolled (browser pages like chrome:// are blocked).',
  'unsupported-window': 'Switch to a normal browser window.',
  'site-disabled': 'AirScroll is paused on this site.'
};

function sendDelta(dx, dy) {
  if (inflight) return; // backpressure: drop instead of queueing stale motion
  inflight = true; lastSentAt = performance.now();
  chrome.runtime.sendMessage({ type: MSG.SCROLL_DELTA, delta: dy, deltaX: dx, ts: Date.now(), sessionId })
    .then((r) => { hint = r?.routed ? '' : HINTS[r?.reason] || ''; hintAt = performance.now(); })
    .catch(() => {})
    .finally(() => { inflight = false; });
}

function publishPreview(payload) {
  if (!previewActive) return;
  send({ type: MSG.PREVIEW_FRAME, ...payload });
}

function process(t) {
  const detectT = Math.floor(t);
  if (detectT <= lastDetectT) return; // MediaPipe requires strictly increasing timestamps
  lastDetectT = detectT;

  if (lastT && t - lastT > 250) resetMotion(); // long gap: drop stale state
  lastT = t;
  if (hint && t - hintAt > 2500) hint = '';

  const lm = tracker.detectForVideo(video, detectT).landmarks?.[0];
  const aspect = (video.videoWidth / video.videoHeight) || 4 / 3;
  const { pose, dir, dx, dy, armed, handPresent } = pipeline.step(lm, aspect, t);

  if (dx !== 0 || dy !== 0) sendDelta(dx, dy);

  if (!handPresent) {
    if (noHandSince === null) noHandSince = t;
    const idleMs = prefs.idleMinutes * 60_000;
    if (idleMs > 0 && t - noHandSince >= idleMs) {
      stopLocal();
      send({ type: MSG.STOP, reason: 'idle' });
      return;
    }
    setStatus(STATUS.NO_HAND, '');
    publishPreview({ lm: null, pose, dir, dx, dy, status: STATUS.NO_HAND, aspect });
    return;
  }

  noHandSince = null;
  let nextStatus;
  let nextDetail = '';
  if (pose === 'fist' || pose === 'neutral') {
    nextStatus = STATUS.PAUSED;
  } else {
    nextStatus = performance.now() - lastSentAt < 200 && (dx !== 0 || dy !== 0)
      ? STATUS.SCROLLING
      : armed ? STATUS.READY : STATUS.PAUSED;
    nextDetail = armed ? hint : '';
  }
  setStatus(nextStatus, nextDetail);
  publishPreview({ lm, pose, dir, dx, dy, status: nextStatus, aspect });
}

async function boot() {
  try {
    await fetchPrefs();
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' } });
    video.srcObject = stream;
    await video.play();
    let trackEnded = false;
    const track = stream.getVideoTracks()[0];
    track?.addEventListener('ended', () => {
      trackEnded = true;
      if (running) fatal(new Error('Camera disconnected.'));
    }, { once: true });
    tracker = await createTracker();
    if (trackEnded || track?.readyState === 'ended') throw new Error('Camera disconnected.');
    const res = await send({ type: MSG.START });
    if (!res?.ok) { stopLocal(); return; } // stopped while starting
    sessionId = res.sessionId;
    previewActive = Boolean(res.previewActive);
    running = true;
    startTicker();
  } catch (err) {
    fatal(err);
  }
}

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (sender.id !== chrome.runtime.id || sender.tab) return;
  if (msg?.type === MSG.STOP) stopLocal();
  else if (msg?.type === MSG.RESET_MOTION) resetMotion();
  else if (msg?.type === MSG.PREFS) fetchPrefs().then(() => { if (running) startTicker(); });
  else if (msg?.type === MSG.PREVIEW_STATE) previewActive = Boolean(msg.active);
});
addEventListener('pagehide', stopLocal);

boot();
