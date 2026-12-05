// Downloads the official MediaPipe Hand Landmarker model into public/models/.
import { mkdirSync, writeFileSync, existsSync, statSync } from 'node:fs';
const URL_ = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const OUT = 'public/models/hand_landmarker.task';
if (existsSync(OUT) && statSync(OUT).size > 1_000_000) {
  console.log('Model already present: ' + OUT);
  process.exit(0);
}
mkdirSync('public/models', { recursive: true });
const res = await fetch(URL_);
if (!res.ok) {
  console.error('Download failed: HTTP ' + res.status);
  process.exit(1);
}
writeFileSync(OUT, Buffer.from(await res.arrayBuffer()));
console.log('Saved ' + OUT + ' (' + statSync(OUT).size + ' bytes)');
