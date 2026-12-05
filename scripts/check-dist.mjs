// Post-build sanity checks for the unpacked extension in dist/.
import { readFileSync, existsSync } from 'node:fs';
import { Script } from 'node:vm';
let failed = false;
const fail = (m) => { console.error('FAIL: ' + m); failed = true; };

for (const f of ['manifest.json', 'background.js', 'content.js', 'popup.html', 'setup.html', 'offscreen.html', 'options.html', 'preview.html',
                 'wasm/vision_wasm_internal.js', 'wasm/vision_wasm_internal.wasm']) {
  if (!existsSync('dist/' + f)) fail('dist/' + f + ' is missing');
}
// content.js must be a classic script (no import/export). Parsing it as a Script throws if it is a module.
if (existsSync('dist/content.js')) {
  try { new Script(readFileSync('dist/content.js', 'utf8')); }
  catch (e) { fail('dist/content.js is not a classic script: ' + e.message); }
}
// No remote scripts in extension pages.
for (const f of ['popup.html', 'setup.html', 'offscreen.html', 'options.html', 'preview.html']) {
  if (existsSync('dist/' + f) && /<script[^>]+src=["']https?:/i.test(readFileSync('dist/' + f, 'utf8'))) fail(f + ' loads a remote script');
}
if (!existsSync('dist/models/hand_landmarker.task')) {
  console.warn('\nWARNING: dist/models/hand_landmarker.task is missing. Run "npm run fetch-model" and rebuild,\n' +
               'or download the model manually (see README.md). Tracking will not start without it.\n');
}
if (failed) process.exit(1);
console.log('dist/ checks passed.');
