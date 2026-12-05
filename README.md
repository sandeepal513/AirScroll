# AirScroll

Chrome (Manifest V3) extension that scrolls the active webpage using a hand tracked by your webcam.
Open palm scrolls down, two fingers scroll up, fist or no hand stops.
Everything runs locally: the hand model and WASM runtime are bundled, and no camera frames leave your computer.

See `BUILD.md` for the full specification.

## Build

```bash
npm install
npm run fetch-model   # downloads public/models/hand_landmarker.task (official MediaPipe model)
npm run build         # copies WASM, builds into dist/, runs sanity checks
npm test
```

If `fetch-model` is blocked, download the model manually from
<https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker/web_js> (float16 Hand Landmarker)
and save it as `public/models/hand_landmarker.task`, then run `npm run build` again.

## Install

1. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, choose `dist/`.
2. Click the AirScroll icon and press **Start**. The first time, a setup tab asks for camera permission: click **Allow**.
   The tab closes itself and AirScroll keeps running in the background with no camera window.
3. Go to any page (no reload needed) and use a gesture.

| Gesture | Action |
| --- | --- |
| Open palm (4 fingers; 3 incl. middle + ring is tolerated) | scroll down |
| Two fingers / peace sign (index + middle only) | scroll up |
| Fist, other shapes, or no hand | stop |

Scrolling continues while you hold the gesture. Speed, direction swap and an alternative "open palm + move hand" mode are in Settings.
Stop with the popup's **Stop** button or `Alt+Shift+S`.

## How it works

- The camera and hand model run in a Chrome **offscreen document** (reason `USER_MEDIA`), invisible and not throttled like a hidden tab.
  The camera light stays on while AirScroll is running.
- The service worker scrolls the active tab of the focused normal browser window. If you are in another app, nothing scrolls.
- If a page has no scroll script yet (it was open before install), the service worker injects `content.js` on demand
  (`scripting` + host permissions). `chrome://` pages, the Web Store and the PDF viewer can never be scrolled.
- Nested scroll areas: the element under the mouse (or viewport center) scrolls first, then the page. Text fields are skipped.
- Session state lives in `chrome.storage.session`; preferences in `chrome.storage.local`. The camera never auto-starts.

## Privacy

Webcam video is processed in the background offscreen page and never saved or transmitted. Landmarks are not stored.
The extension requests the `storage` permission and access to http/https pages (to scroll them without a reload).

## Troubleshooting

- "Receiving end does not exist" or nothing scrolls: reload the target tab; chrome:// pages and the Web Store cannot be scrolled.
- Status says Camera denied: click Start and allow the camera on the setup tab.
- Model fails to load: check `dist/models/hand_landmarker.task`, `dist/wasm/`, and the controller's DevTools console for CSP errors.
- Jitter: raise **Dead zone** in Settings or improve lighting.

Thresholds (finger angles 150°/120°, 3 debounce frames, dead zone) are initial tuning values, not validated accuracy claims.
Check the model and dependency licenses before distributing.
