// Runs invisibly in a Chrome offscreen document: camera -> hand landmarks -> gesture -> scroll deltas.
// Offscreen documents only have chrome.runtime, so preferences come from the service worker.
import { MSG, STATUS } from './shared/messages.js';
import { DEFAULTS, sanitize } from './shared/defaults.js';
import { createTracker } from './vision/tracker.js';
import { classifyHand, palmCenter, createGate } from './vision/gestures.js';
import { createMotion } from './vision/motion.js';
import { createPointing } from './vision/pointing.js';

const video = document.getElementById('video');
let prefs = { ...DEFAULTS };
let stream = null, tracker = null, worker = null, sessionId = null;
let motion = null, pointing = null, gate = null;
let running = false, inflight = false, lastSentAt = 0, lastT = 0, lastDetectT = -1;
let currentKey = null, hint = '', hintAt = 0;

const send = (m) => chrome.runtime.sendMessage(m).catch(() => null);

function resetMotion() { motion?.reset(); pointing?.reset(); gate?.reset(); }
function buildEngines() {
  motion = createMotion(prefs);
  pointing = createPointing({ speed: prefs.pointSpeed, invert: prefs.invert });
  gate = createGate();
}
async function fetchPrefs() {
  const r = await send({ type: MSG.GET_PREFS });
  prefs = sanitize(r?.prefs);
  buildEngines();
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
  resetMotion(); sessionId = null; inflight = false; lastT = 0; lastDetectT = -1;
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
  'unsupported-window': 'Switch to a normal browser window.'
};

function sendDelta(px) {
  if (inflight) return; // backpressure: drop instead of queueing stale motion
  inflight = true; lastSentAt = performance.now();
  chrome.runtime.sendMessage({ type: MSG.SCROLL_DELTA, delta: px, ts: Date.now(), sessionId })
    .then((r) => { hint = r?.routed ? '' : HINTS[r?.reason] || ''; hintAt = performance.now(); })
    .catch(() => {})
    .finally(() => { inflight = false; });
}

function process(t) {
  const detectT = Math.floor(t);
  if (detectT <= lastDetectT) return; // MediaPipe requires strictly increasing timestamps
  lastDetectT = detectT;

  if (lastT && t - lastT > 250) resetMotion(); // long gap: drop stale state
  lastT = t;
  if (hint && t - hintAt > 2500) hint = '';

  const lm = tracker.detectForVideo(video, detectT).landmarks?.[0];
  if (!lm) { gate.update('none'); resetMotion(); setStatus(STATUS.NO_HAND, ''); return; }

  const aspect = (video.videoWidth / video.videoHeight) || 4 / 3;
  const { pose } = classifyHand(lm, { aspect });
  let px = 0, armed = false;

  if (prefs.mode === 'motion') {
    // Open palm enables scrolling; moving the palm up/down scrolls.
    armed = gate.update(pose);
    if (armed) px = motion.update(palmCenter(lm).y, t); else { motion.reset(); }
  } else {
    // Hold a gesture: open palm scrolls down, two fingers (peace) scroll up. Fist/other stops.
    const dir = pose === 'open' ? 'down' : pose === 'peace' ? 'up' : null;
    armed = dir !== null;
    px = pointing.update(dir, t);
  }

  if (px !== 0) sendDelta(px);
  if (pose === 'fist' || pose === 'neutral') setStatus(STATUS.PAUSED, '');
  else setStatus(performance.now() - lastSentAt < 200 && px !== 0 ? STATUS.SCROLLING : armed ? STATUS.READY : STATUS.PAUSED, armed ? hint : '');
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
});
addEventListener('pagehide', stopLocal);

boot();
