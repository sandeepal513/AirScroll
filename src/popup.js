import { MSG, STATUS_LABELS } from './shared/messages.js';
import { SESSION_KEY } from './shared/defaults.js';

const pill = document.getElementById('status');
const help = document.getElementById('help');
const toggle = document.getElementById('toggle');
const ON = new Set(['initializing', 'ready', 'scrolling', 'no-hand', 'paused']);
let status = 'off';

function render(s) {
  status = s?.status || 'off';
  pill.textContent = STATUS_LABELS[status] || status;
  pill.dataset.status = status;
  toggle.textContent = ON.has(status) ? 'Stop' : 'Start';
  if (s?.detail) help.textContent = s.detail;
  else if (status === 'initializing') help.textContent = 'Starting the camera and loading the hand model…';
  else if (status === 'off') help.textContent = 'Runs in the background. No camera window needed.';
  else help.textContent = 'Running in the background. Switch to any page and use a gesture.';
}

async function refresh() {
  try { const r = await chrome.runtime.sendMessage({ type: MSG.GET_STATUS }); if (r?.ok) render(r); } catch { render(null); }
}

toggle.addEventListener('click', async () => {
  if (ON.has(status)) { await chrome.runtime.sendMessage({ type: MSG.STOP }); return refresh(); }
  const perm = await navigator.permissions.query({ name: 'camera' }).catch(() => null);
  if (status === 'camera-denied' || (perm && perm.state !== 'granted')) {
    await chrome.tabs.create({ url: chrome.runtime.getURL('setup.html') }); // one-time camera permission
    return window.close();
  }
  await chrome.runtime.sendMessage({ type: MSG.ENABLE });
  refresh();
});
document.getElementById('settings').addEventListener('click', () => { chrome.runtime.openOptionsPage(); window.close(); });
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'session' && changes[SESSION_KEY]) render(changes[SESSION_KEY].newValue);
});
refresh();
