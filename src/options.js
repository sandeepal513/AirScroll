import { DEFAULTS, LIMITS, loadPrefs, savePrefs, sanitize } from './shared/defaults.js';

const saved = document.getElementById('saved');
const inputs = [...document.querySelectorAll('[data-pref]')];
let timer;

function fmt(key, v) { return key === 'deadZone' || key === 'alpha' ? Number(v).toFixed(key === 'deadZone' ? 3 : 2) : String(Math.round(v)); }

function show(prefs) {
  for (const el of inputs) {
    const key = el.dataset.pref;
    if (el.type === 'checkbox') { el.checked = prefs[key]; continue; }
    if (el.tagName === 'SELECT') { el.value = prefs[key]; continue; }
    const [min, max] = LIMITS[key];
    el.min = min; el.max = max; el.value = prefs[key];
    document.getElementById(key + '-v').textContent = fmt(key, prefs[key]);
  }
}
function read() {
  const out = {};
  for (const el of inputs) out[el.dataset.pref] = el.type === 'checkbox' ? el.checked : el.tagName === 'SELECT' ? el.value : Number(el.value);
  return sanitize(out);
}
async function persist() {
  const prefs = read(); show(prefs);
  await savePrefs(prefs);
  saved.textContent = 'Saved';
  clearTimeout(timer); timer = setTimeout(() => { saved.textContent = ''; }, 1200);
}

for (const el of inputs) el.addEventListener('input', persist);
document.getElementById('reset').addEventListener('click', async () => { show(DEFAULTS); await savePrefs(DEFAULTS); saved.textContent = 'Reset'; });
loadPrefs().then(show);
