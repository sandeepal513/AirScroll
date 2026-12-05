import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';

const BENIGN_LOG_PATTERNS = [
  /^INFO:\s/,
  /^W\d{4}\s.*(?:gl_context\.cc|inference_feedback_manager\.cc|landmark_projection_calculator\.cc)/
];

/** Returns true for known informational/warning logs emitted by MediaPipe's WASM runtime. */
export function isBenignMediaPipeLog(message) {
  return typeof message === 'string' && BENIGN_LOG_PATTERNS.some((re) => re.test(message));
}

function installDbgFilter() {
  const hadDbg = 'dbg' in globalThis;
  const prevDbg = globalThis.dbg;
  const filteredDbg = (text) => {
    if (isBenignMediaPipeLog(text)) return;
    if (typeof prevDbg === 'function') prevDbg(text);
    else console.warn(text);
  };
  globalThis.dbg = filteredDbg;
  return () => {
    if (globalThis.dbg !== filteredDbg) return;
    if (hadDbg) globalThis.dbg = prevDbg;
    else delete globalThis.dbg;
  };
}

/** Creates a local-only Hand Landmarker. Model and WASM are bundled in the extension. */
export async function createTracker() {
  const modelUrl = chrome.runtime.getURL('models/hand_landmarker.task');
  const ok = await fetch(modelUrl, { method: 'HEAD' }).then((r) => r.ok, () => false);
  if (!ok) {
    throw new Error('Hand model file is missing. Put hand_landmarker.task in the extension\'s models folder (run "npm run fetch-model" and rebuild), then reload the extension.');
  }
  const vision = await FilesetResolver.forVisionTasks(chrome.runtime.getURL('wasm'));
  const origError = console.error;
  const restoreDbg = installDbgFilter();
  // Emscripten binds `err = console.error.bind(console)` during ModuleFactory init, so TFLite INFO stderr logs would otherwise appear as Chrome extension errors.
  console.error = (...args) => {
    if (isBenignMediaPipeLog(args[0])) {
      console.info(...args);
      return;
    }
    origError.apply(console, args);
  };
  try {
    const tracker = await HandLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: modelUrl,
        delegate: 'CPU'
      },
      runningMode: 'VIDEO',
      numHands: 1,
      minHandDetectionConfidence: 0.65,
      minHandPresenceConfidence: 0.65,
      minTrackingConfidence: 0.65
    });
    const origClose = tracker.close.bind(tracker);
    tracker.close = () => {
      try { return origClose(); } finally { restoreDbg(); }
    };
    return tracker;
  } catch (err) {
    restoreDbg();
    throw err;
  } finally {
    console.error = origError;
  }
}
