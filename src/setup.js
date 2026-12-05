import { MSG } from './shared/messages.js';

const result = document.getElementById('result');
const help = document.getElementById('help');
const btn = document.getElementById('allow');

async function allow() {
  btn.disabled = true; result.textContent = 'Waiting for permission…'; help.textContent = '';
  try {
    const s = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    s.getTracks().forEach((t) => t.stop()); // permission is remembered; the background page opens the camera itself
    result.textContent = 'Camera allowed. Starting AirScroll in the background…';
    await chrome.runtime.sendMessage({ type: MSG.ENABLE });
    setTimeout(async () => { const t = await chrome.tabs.getCurrent(); if (t?.id != null) chrome.tabs.remove(t.id); }, 1200);
  } catch (err) {
    btn.disabled = false;
    result.textContent = 'Camera not allowed.';
    help.textContent = err?.name === 'NotFoundError'
      ? 'No camera was found. Connect a webcam and try again.'
      : 'Click the camera icon at the right of the address bar and choose Allow, or turn the camera on for this extension in Chrome settings > Privacy and security > Site settings > Camera. Then click Allow camera again.';
  }
}
btn.addEventListener('click', allow);
allow();
