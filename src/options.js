import { DEFAULTS, LIMITS, PRESETS, loadPrefs, savePrefs, sanitize } from './shared/defaults.js';
import { openExtensionTab } from './shared/tabs.js';

const saved = document.getElementById('saved');
const inputs = [...document.querySelectorAll('[data-pref]')];
let timer;

function flash(text) {
  saved.textContent = text;
  clearTimeout(timer);
  timer = setTimeout(() => { saved.textContent = ''; }, 1200);
}

function fmt(key, v) {
  if (key === 'deadZone' || key === 'alpha') return Number(v).toFixed(key === 'deadZone' ? 3 : 2);
  if (key === 'idleMinutes') return Number(v) === 0 ? 'Off' : `${Math.round(v)} min`;
  return String(Math.round(v));
}

function show(prefs) {
  for (const el of inputs) {
    const key = el.dataset.pref;
    if (el.type === 'checkbox') { el.checked = prefs[key]; continue; }
    if (el.tagName === 'SELECT') { el.value = prefs[key]; continue; }
    if (el.tagName === 'TEXTAREA') {
      const next = (prefs[key] || []).join('\n');
      if (document.activeElement !== el) el.value = next;
      continue;
    }
    const [min, max] = LIMITS[key];
    el.min = min; el.max = max; el.value = prefs[key];
    document.getElementById(key + '-v').textContent = fmt(key, prefs[key]);
  }
}

function read() {
  const out = {};
  for (const el of inputs) {
    const key = el.dataset.pref;
    if (el.type === 'checkbox') out[key] = el.checked;
    else if (el.tagName === 'SELECT') out[key] = el.value;
    else if (el.tagName === 'TEXTAREA') out[key] = el.value.split(/[\n,]+/);
    else out[key] = Number(el.value);
  }
  return sanitize(out);
}

async function persist() {
  const prefs = read();
  show(prefs);
  await savePrefs(prefs);
  flash('Saved');
}

for (const el of inputs) {
  el.addEventListener(el.tagName === 'TEXTAREA' ? 'change' : 'input', persist);
}

for (const btn of document.querySelectorAll('[data-preset]')) {
  btn.addEventListener('click', async () => {
    const preset = PRESETS[btn.dataset.preset];
    if (!preset) return;
    const prefs = sanitize({ ...read(), ...preset });
    show(prefs);
    await savePrefs(prefs);
    flash('Preset applied');
  });
}

document.getElementById('openPreview').addEventListener('click', () => openExtensionTab('preview.html'));

document.getElementById('reset').addEventListener('click', async () => {
  const el = document.getElementById('disabledHosts');
  if (el) el.value = '';
  show(DEFAULTS);
  await savePrefs(DEFAULTS);
  flash('Reset');
});

loadPrefs().then(show);
