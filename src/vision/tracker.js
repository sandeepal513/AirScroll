import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';

/** Creates a local-only Hand Landmarker. Model and WASM are bundled in the extension. */
export async function createTracker() {
  const modelUrl = chrome.runtime.getURL('models/hand_landmarker.task');
  const ok = await fetch(modelUrl, { method: 'HEAD' }).then((r) => r.ok, () => false);
  if (!ok) {
    throw new Error('Hand model file is missing. Put hand_landmarker.task in the extension\'s models folder (run "npm run fetch-model" and rebuild), then reload the extension.');
  }
  const vision = await FilesetResolver.forVisionTasks(chrome.runtime.getURL('wasm'));
  return HandLandmarker.createFromOptions(vision, {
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
}
