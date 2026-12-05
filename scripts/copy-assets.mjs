// Copies the MediaPipe WASM runtime from node_modules into public/wasm so Vite ships it in dist/.
import { cpSync, existsSync, rmSync } from 'node:fs';
const src = 'node_modules/@mediapipe/tasks-vision/wasm';
const dest = 'public/wasm';
if (!existsSync(src)) {
  console.error('Missing ' + src + '. Run "npm install" first.');
  process.exit(1);
}
rmSync(dest, { recursive: true, force: true });
cpSync(src, dest, { recursive: true });
console.log('Copied MediaPipe WASM runtime to ' + dest);
