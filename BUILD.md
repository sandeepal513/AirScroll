# AirScroll — Chrome Hand Gesture Scrolling Extension

## 1. Project objective
Build a Manifest V3 Chrome extension that uses a webcam to detect one hand and scroll the active browser page vertically. Upward hand motion scrolls up; downward motion scrolls down. A stationary hand, closed fist, missing hand, disabled extension or lost camera stops scrolling. No server, API key, cloud inference or paid service is required.

## 2. Requirements and design decisions
- Desktop Chrome, Windows/macOS/Linux, working webcam, Node.js 22 LTS or newer compatible LTS, npm, VS Code and Git.
- JavaScript ES modules, HTML, CSS, Vite, MediaPipe Tasks Vision Hand Landmarker, Chrome Manifest V3.
- Use a visible, dedicated extension camera/controller tab for the first version. Unlike a popup, this survives popup closure. Camera permissions are requested from a user click in this tab. Keep the controller visible in a separate window if background throttling affects tracking. A later offscreen-document implementation is optional and must be tested separately.
- Scroll only the active ordinary web tab in the last focused browser window. Never scroll the controller, extension pages, chrome:// pages or Chrome Web Store. When focus changes, discard stale motion. If the controller is focused, do not scroll another tab silently.
- Camera frames stay local. Bundle model, WASM and JavaScript; no CDN scripts at runtime.

## 3. File organization
```text
airscroll/
├── package.json
├── package-lock.json
├── vite.config.js
├── .gitignore
├── README.md
├── BUILD.md
├── public/
│   ├── manifest.json
│   ├── icons/                 # 16, 32, 48, 128 px PNG icons
│   ├── models/hand_landmarker.task
│   └── wasm/                 # MediaPipe WASM runtime files
├── popup.html
├── controller.html
├── options.html
├── src/
│   ├── background.js         # service worker, routing and session state
│   ├── content.js            # scrolling and nested scroll containers
│   ├── popup.js              # start/stop and status
│   ├── controller.js         # camera UI and inference loop
│   ├── options.js            # preference editing
│   ├── vision/
│   │   ├── camera.js         # stream lifecycle
│   │   ├── tracker.js        # MediaPipe initialization
│   │   ├── gestures.js       # palm/fist classification
│   │   └── motion.js         # filtering and scroll delta
│   ├── shared/
│   │   ├── defaults.js
│   │   └── messages.js
│   └── styles/main.css
├── scripts/copy-assets.mjs
├── tests/motion.test.js
├── tests/gestures.test.js
└── dist/                     # generated, load this in Chrome
```

## 4. Initialize the project
```bash
mkdir airscroll
cd airscroll
npm init -y
npm install @mediapipe/tasks-vision
npm install -D vite vitest
```
Set `"type": "module"` in package.json and scripts `"build": "vite build"`, `"test": "vitest run"`. Commit package-lock.json. Add node_modules/ and dist/ to .gitignore. Create the directories above. Download the official Hand Landmarker model from the MediaPipe documentation and save as public/models/hand_landmarker.task. Copy the complete `node_modules/@mediapipe/tasks-vision/wasm/` directory into public/wasm/ using a Node fs.cpSync script. Check model and dependency licenses before distribution.

Official reference: https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker/web_js

## 5. Manifest
Create public/manifest.json:
```json
{
  "manifest_version": 3,
  "name": "AirScroll",
  "version": "0.1.0",
  "description": "Scroll webpages with local webcam hand gestures.",
  "permissions": ["storage"],
  "background": {"service_worker": "background.js", "type": "module"},
  "action": {"default_popup": "popup.html"},
  "options_page": "options.html",
  "content_scripts": [{"matches": ["http://*/*", "https://*/*"], "js": ["content.js"], "run_at": "document_idle"}],
  "content_security_policy": {"extension_pages": "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'"}
}
```
Static content scripts request broad website access; explain this to users. No special manifest camera permission is required for getUserMedia in an extension page; Chrome/OS camera consent still applies. Do not request tabs permission unless a later feature needs privileged tab metadata. Add icons after generating actual files. For a narrower-permission version, use activeTab + scripting and explicit activation per tab instead of static content scripts.

## 6. Build configuration
Create vite.config.js:
```js
import { defineConfig } from 'vite';
import { resolve } from 'node:path';
export default defineConfig({
  base: './',
  build: {
    target: 'chrome120',
    rollupOptions: {
      input: {
        popup: resolve('popup.html'),
        controller: resolve('controller.html'),
        options: resolve('options.html'),
        background: resolve('src/background.js'),
        content: resolve('src/content.js')
      },
      output: {
        entryFileNames: '[name].js',
        chunkFileNames: 'assets/[name]-[hash].js'
      }
    }
  }
});
```
Keep content.js self-contained, with no imports/exports, because manifest content scripts are classic scripts. Inspect dist/content.js for module imports; if bundling introduces them, build it separately as an IIFE. Use external module script tags in HTML, not inline scripts. Vite copies public assets to dist. Check WASM loader compatibility with the pinned package version and Chrome CSP; do not relax CSP to allow remote code.

## 7. Camera and hand tracking
Controller HTML needs a video element (autoplay, muted, playsinline), Start and Stop buttons, status text and optional landmark canvas. Popup needs Open controller, Stop and Settings buttons. Options page needs sliders, toggles and reset.

Camera module:
```js
export async function startCamera(video) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false, video: {width: {ideal: 640}, height: {ideal: 480}, facingMode: 'user'}
  });
  video.srcObject = stream;
  try { await video.play(); return stream; }
  catch (e) { stream.getTracks().forEach(t => t.stop()); throw e; }
}
export function stopCamera(video) {
  video.srcObject?.getTracks().forEach(t => t.stop());
  video.srcObject = null;
}
```
Tracker module:
```js
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
export async function createTracker() {
  const vision = await FilesetResolver.forVisionTasks(chrome.runtime.getURL('wasm'));
  return HandLandmarker.createFromOptions(vision, {
    baseOptions: {modelAssetPath: chrome.runtime.getURL('models/hand_landmarker.task'), delegate: 'CPU'},
    runningMode: 'VIDEO', numHands: 1,
    minHandDetectionConfidence: 0.65,
    minHandPresenceConfidence: 0.65,
    minTrackingConfidence: 0.65
  });
}
```
CPU is the compatibility-first default; optionally benchmark GPU with CPU fallback. Use requestVideoFrameCallback (or requestAnimationFrame with a video.currentTime guard). Call tracker.detectForVideo(video, performance.now()) only on new frames, cap inference at 20–30 FPS. The call is synchronous; move inference to a worker in a later performance phase if needed. Cancel the loop and close the tracker on stop. Handle camera denial, unavailable camera, ended tracks and model initialization errors. Prevent duplicate start calls and stop partially initialized resources on failure.

## 8. Hand gesture algorithm
MediaPipe returns 21 normalized landmarks. Wrist=0; MCP knuckles=5,9,13,17; fingertips=8,12,16,20. Normalized y grows downward. Compute palm center as mean of wrist and four MCP landmarks. Mirror the preview using CSS if desired; vertical y is unchanged.

Classify four non-thumb fingers using joint angles (MCP–PIP–DIP and PIP–DIP–tip) and distance from wrist, not just tip y, so rotated hands work better. Start with straight angle >150 degrees, curled angle <120 degrees; calibrate from tests. Three or four extended fingers = open palm, zero or one = fist, otherwise neutral. Require three consecutive consistent frames before enabling; disable immediately for missing hand, fist or ambiguous pose. Reset motion baseline whenever re-enabled. Thresholds are initial tuning values, not validated accuracy claims.

Motion engine (src/vision/motion.js):
```js
export function createMotion({gain=2400, deadZone=0.002, maxDelta=80, alpha=0.45, invert=false}={}) {
  let prev = null, smooth = 0, residual = 0;
  return {
    reset() { prev = null; smooth = 0; residual = 0; },
    update(y) {
      if (!Number.isFinite(y)) { this.reset(); return 0; }
      if (prev === null) { prev = y; return 0; }
      const dy = y-prev; prev = y;
      if (Math.abs(dy) > 0.15) { smooth=0; residual=0; return 0; }
      if (Math.abs(dy) < deadZone) { smooth=0; residual=0; return 0; }
      smooth = alpha*dy+(1-alpha)*smooth;
      const delta = Math.max(-maxDelta, Math.min(maxDelta, smooth*gain*(invert?-1:1)));
      const total = delta+residual;
      const pixels = Math.trunc(total); residual = total-pixels;
      return pixels;
    }
  };
}
```
Example: y moves from 0.50 to 0.45 → negative delta → scroll up. Positive delta scrolls down. Motion-based scrolling stops when hand stops; it does not continuously scroll merely because the hand is held high. To scroll repeatedly, close fist, reposition, open palm and move again. Reset after a long frame gap (>250 ms) or tab change. Do not queue old deltas. Tune dead zone, gain and smoothing with real users.

## 9. Messaging and background service worker
Use messages OPEN_CONTROLLER, REGISTER_CONTROLLER, START, STOP, GET_STATUS, SCROLL_DELTA, RESET_MOTION, STATUS. Popup sends OPEN_CONTROLLER; background opens or focuses one controller tab via chrome.tabs.create/update. Controller registers itself; use sender.tab.id and validate sender.url against the controller extension URL. Maintain session state in chrome.storage.session so service-worker suspension does not lose the controller ID or enabled state. Store preferences separately in chrome.storage.local. Serialize start/stop transitions and invalidate old session IDs on stop. Reject malformed or stale messages and non-finite deltas. Never accept scroll commands from content scripts.

Routing core (integrate into background.js after session validation):
```js
async function routeScroll(delta) {
  if (!Number.isFinite(delta)) return;
  const [tab] = await chrome.tabs.query({active:true,lastFocusedWindow:true});
  if (!tab?.id) return;
  try {
    await chrome.tabs.sendMessage(tab.id, {
      type:'SCROLL_DELTA', delta:Math.max(-120,Math.min(120,delta))
    });
  } catch { /* no receiver on restricted pages or not-yet-reloaded tabs */ }
}
```
Before routing, verify session enabled, controller identity, focused normal browser window, target not controller, and freshness. Track target tab ID; on change drop first delta and request controller motion reset. Use tabs.onActivated, windows.onFocusChanged, tabs.onRemoved and runtime.onConnect/disconnect as appropriate. Controller sends deltas only while actively tracking and enabled, with at most one outstanding message; drop frames under backpressure. Stop command tells controller to cancel loop, release camera and reset state. If controller closes, disable session. Popup reads status from worker, not a local boolean. A controller heartbeat may be used for stale status, but never use a heartbeat to continue scrolling without fresh hand motion.

## 10. Content script
```js
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (sender.id !== chrome.runtime.id || msg.type !== 'SCROLL_DELTA') return;
  if (!Number.isFinite(msg.delta)) return;
  window.scrollBy({top:Math.max(-120,Math.min(120,msg.delta)), left:0, behavior:'instant'});
});
```
Use immediate incremental scrolling to avoid a backlog of smooth-scroll animations. Phase 2: track last mouse position; find element under it using elementFromPoint; walk ancestors for overflow-y auto/scroll and available scroll range; scroll nearest eligible container, falling back to document.scrollingElement. Do not scroll editable controls by default. Cross-origin iframe scrolling is not in MVP. Avoid synthetic wheel events: they do not reliably trigger native scrolling.

## 11. Settings and interface
Defaults: enabled=false; sensitivity/gain=2400; deadZone=0.002; smoothing alpha=0.45; maxDelta=80; invert=false; FPS=24. Use chrome.storage.local.get(defaults), set on changes, storage.onChanged to apply live. Clamp numeric settings and reset motion after changes. Provide sensitivity 500–5000, dead zone 0.001–0.02, smoothing 0.1–1, max delta 10–120, FPS 10–30. UI status: Off, Initializing, Camera denied, No hand, Ready, Scrolling, Paused, Error. Show camera preview and explicit stop control; optionally add a keyboard command to stop via manifest commands. No camera auto-start on browser launch. Never save frames or landmarks.

## 12. Implementation stages
1. Scaffold files, manifest and Vite; verify popup and options load.
2. Implement content script and a temporary popup button that sends ±100 pixels; test basic scrolling before AI integration. Remove debug bypass before release.
3. Implement camera controller, permission handling and stop lifecycle.
4. Load local model/WASM, display landmark overlay, confirm detection works offline.
5. Implement gesture classification and motion engine with unit tests.
6. Implement background session, messaging, tab focus handling and fail-safe stops.
7. Connect inference loop to gesture engine and background; tune responsiveness.
8. Implement settings, status and nested scrolling if needed.
9. Test privacy, restricted pages, performance, packaging and documentation.

## 13. Testing
Run npm test. Motion unit tests: first frame=0; y decrease gives negative; y increase gives positive; stationary gives zero; reset prevents jump; outlier and invalid values give zero; inversion reverses direction; max delta bounded. Gesture tests: open palm, fist, partial hand, rotated hand, missing landmarks, debounce. Integration tests: camera denied; stop releases tracks; close controller; switch tabs; reload page; service worker suspension; multiple windows; unsupported URLs; no hand; fist; repeated start; unplug camera; offline model loading. Test with different lighting, distances, skin tones and both hands. Measure inference FPS and latency using performance.now(); target 15–30 FPS and responsive scrolling under 150 ms on test hardware, not guaranteed. Confirm no network requests carrying camera data in DevTools. Ensure no movement after stop and no scroll backlog. Verify no remote executable code in dist.

## 14. Install and debug
```bash
npm run build
npm test
```
Open chrome://extensions, enable Developer mode, click Load unpacked, select dist. Reload existing websites so content scripts are injected. Pin AirScroll. Open controller from popup, click Start, allow camera, switch to a normal webpage, open palm and move hand vertically. If background throttling occurs, keep controller visible in a separate window beside the webpage. After source changes rebuild, reload extension and refresh target tab. Inspect service worker from chrome://extensions; inspect controller and target page separately. On Windows check Settings > Privacy & security > Camera and allow desktop apps. If model fails, check dist/models and dist/wasm, CSP errors and package version. If receiving end does not exist, refresh target tab and check restricted URL. If jitter occurs, increase dead zone or improve lighting.

## 15. Release and privacy
Create real icons, screenshots, README, privacy policy and a ZIP containing the contents of dist (manifest at ZIP root). Review Chrome Web Store developer registration requirements and fees before publishing; local development is free. Disclose webcam use, broad website access, local-only processing, settings storage, and no collection or transmission of camera frames. Include dependency license notices. Review official policies and test the packaged build. Do not include node_modules, secrets or source maps containing sensitive data.

## 16. Definition of done
- Installs without manifest/CSP errors; local assets load offline.
- Open palm and upward/downward movement scroll the focused supported webpage correctly.
- Stationary hand, fist, missing hand, tab change and stop do not cause unwanted scrolling.
- Stop/close releases webcam and invalidates session.
- Settings persist; restricted pages fail safely; no server required.
- Tests pass and manual verification is documented.

## 17. Future improvements
Horizontal scrolling, pinch to zoom, configurable gestures, calibration wizard, scrollable element detection, optional offscreen processing (verify Chrome offscreen USER_MEDIA permission and lifecycle), worker-based inference, accessibility shortcuts and per-site activation.

## 18. References
- https://developer.chrome.com/docs/extensions/develop/concepts/service-workers
- https://developer.chrome.com/docs/extensions/develop/concepts/messaging
- https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts
- https://developer.chrome.com/docs/extensions/reference/api/offscreen
- https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia
- https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker/web_js
- https://vite.dev/guide/

This is a development specification with starter snippets, not a complete implemented or tested extension. Integrate the modules, implement the described gesture classifier/session/UI logic, and verify against installed dependency versions before release.
