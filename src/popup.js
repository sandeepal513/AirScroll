import { MSG, STATUS_LABELS } from './shared/messages.js';
import { SESSION_KEY, loadPrefs, savePrefs } from './shared/defaults.js';
import { openExtensionTab } from './shared/tabs.js';

const pill = document.getElementById('status');
const help = document.getElementById('help');
const toggle = document.getElementById('toggle');
const siteToggle = document.getElementById('siteToggle');
const ON = new Set(['initializing', 'ready', 'scrolling', 'no-hand', 'paused']);
let status = 'off';
let activeHost = null;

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

async function refreshSiteToggle() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
  try {
    const u = tab?.url ? new URL(tab.url) : null;
    if (!u || (u.protocol !== 'http:' && u.protocol !== 'https:')) {
      siteToggle.hidden = true;
      return;
    }
    activeHost = u.hostname.toLowerCase();
    const prefs = await loadPrefs();
    const disabled = prefs.disabledHosts.includes(activeHost);
    siteToggle.textContent = disabled ? `Enable on ${activeHost}` : `Pause on ${activeHost}`;
    siteToggle.hidden = false;
  } catch {
    siteToggle.hidden = true;
  }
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

document.getElementById('preview').addEventListener('click', async () => {
  await openExtensionTab('preview.html');
  window.close();
});

document.getElementById('settings').addEventListener('click', () => { chrome.runtime.openOptionsPage(); window.close(); });

siteToggle.addEventListener('click', async () => {
  if (!activeHost) return;
  const prefs = await loadPrefs();
  const set = new Set(prefs.disabledHosts);
  if (set.has(activeHost)) set.delete(activeHost);
  else set.add(activeHost);
  await savePrefs({ ...prefs, disabledHosts: [...set] });
  refreshSiteToggle();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'session' && changes[SESSION_KEY]) render(changes[SESSION_KEY].newValue);
});
refresh();
refreshSiteToggle();
