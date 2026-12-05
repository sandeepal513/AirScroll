import { MSG, STATUS, LIVE_STATUSES } from './shared/messages.js';
import { SESSION_KEY, loadPrefs } from './shared/defaults.js';

const EXT_BASE = chrome.runtime.getURL('');
const OFFSCREEN_URL = chrome.runtime.getURL('offscreen.html');
const MAX_DELTA = 120;
const MAX_AGE_MS = 250;
const FRESH = { enabled: false, sessionId: null, status: STATUS.OFF, detail: '' };
const FAILED = new Set([STATUS.ERROR, STATUS.CAMERA_DENIED]);

let ready = null;
let state = null;
let chain = Promise.resolve();
let lastTargetTabId = null;
const blockedTabs = new Map(); // tabId -> time until which we do not retry injection

function load() {
  return (ready ??= (async () => {
    const stored = await chrome.storage.session.get(SESSION_KEY);
    state = { ...FRESH, ...(stored[SESSION_KEY] || {}) };
    return state;
  })());
}
const save = () => chrome.storage.session.set({ [SESSION_KEY]: state });
function withLock(fn) { const run = chain.then(fn); chain = run.catch(() => {}); return run; }

const isExtensionPage = (s) => s.id === chrome.runtime.id && typeof s.url === 'string' && s.url.startsWith(EXT_BASE);
const isVision = (s) => isExtensionPage(s) && s.url.startsWith(OFFSCREEN_URL);

function notifyVision(msg) { chrome.runtime.sendMessage({ ...msg, ts: Date.now() }).catch(() => {}); }

// ---- offscreen document (invisible camera + tracking page) ----
const hasOffscreen = async () => (await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })).length > 0;
const closeOffscreen = async () => { if (await hasOffscreen()) await chrome.offscreen.closeDocument().catch(() => {}); };

async function openOffscreen() {
  await closeOffscreen(); // always start from a clean page
  await chrome.offscreen.createDocument({
    url: 'offscreen.html',
    reasons: ['USER_MEDIA'],
    justification: 'Track hand gestures from the webcam in the background to scroll pages.'
  });
}

function resetState(status = STATUS.OFF, detail = '') {
  state.enabled = false; state.sessionId = null; state.status = status; state.detail = detail;
  lastTargetTabId = null;
}

const stopSession = () => withLock(async () => {
  const s = await load();
  resetState();
  await save();
  await closeOffscreen();
});

// ---- scroll routing ----
async function findTarget() {
  const win = await chrome.windows.getLastFocused({ populate: true }).catch(() => null);
  if (!win || !win.focused || win.state === 'minimized') return { reason: 'no-focus' };
  const tab = win.tabs?.find((t) => t.active);
  if (!tab?.id) return { reason: 'no-tab' };
  if (win.type !== 'normal') return { reason: 'unsupported-window' };
  return { tab };
}

// Deliver to the page's content script; if it isn't there yet (page opened before install), inject it and retry.
async function deliver(tabId, delta) {
  const msg = { type: MSG.SCROLL_DELTA, delta };
  try { await chrome.tabs.sendMessage(tabId, msg); return true; } catch { /* not injected yet */ }
  if ((blockedTabs.get(tabId) || 0) > Date.now()) return false;
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
    await chrome.tabs.sendMessage(tabId, msg);
    return true;
  } catch {
    blockedTabs.set(tabId, Date.now() + 3000); // restricted page (chrome://, Web Store, PDF viewer...)
    return false;
  }
}

async function routeScroll(delta) {
  const { tab, reason } = await findTarget();
  if (!tab) return { ok: true, routed: false, reason };
  if (tab.id !== lastTargetTabId) {
    // Focus moved: drop this delta and make the vision page discard its baseline.
    lastTargetTabId = tab.id;
    notifyVision({ type: MSG.RESET_MOTION });
    return { ok: true, routed: false, reason: 'target-changed' };
  }
  const ok = await deliver(tab.id, Math.max(-MAX_DELTA, Math.min(MAX_DELTA, delta)));
  return ok ? { ok: true, routed: true } : { ok: true, routed: false, reason: 'unsupported-page' };
}

// ---- messages ----
async function handle(msg, sender) {
  if (!msg || typeof msg.type !== 'string' || sender.id !== chrome.runtime.id) return { ok: false, error: 'rejected' };
  const s = await load();

  switch (msg.type) {
    case MSG.SCROLL_DELTA:
      if (!isVision(sender) || !s.enabled || msg.sessionId !== s.sessionId) return { ok: false, reason: 'stale' };
      if (!Number.isFinite(msg.delta) || !Number.isFinite(msg.ts) || Date.now() - msg.ts > MAX_AGE_MS) return { ok: false, reason: 'invalid' };
      return routeScroll(msg.delta);

    case MSG.ENABLE:
      if (!isExtensionPage(sender) || isVision(sender)) return { ok: false, error: 'rejected' };
      return withLock(async () => {
        if (s.status === STATUS.INITIALIZING || s.enabled) return { ok: true };
        resetState(STATUS.INITIALIZING);
        await save();
        try { await openOffscreen(); } catch (e) {
          resetState(STATUS.ERROR, 'Could not start the background tracker: ' + (e?.message || e));
          await save();
          return { ok: false };
        }
        return { ok: true };
      });

    case MSG.START: // sent by the offscreen page once camera and model are ready
      if (!isVision(sender)) return { ok: false, error: 'rejected' };
      return withLock(async () => {
        if (s.status !== STATUS.INITIALIZING) return { ok: false, error: 'not-requested' };
        s.enabled = true; s.sessionId = crypto.randomUUID(); s.status = STATUS.NO_HAND; s.detail = '';
        lastTargetTabId = null;
        await save();
        return { ok: true, sessionId: s.sessionId };
      });

    case MSG.STOP:
      if (!isExtensionPage(sender) || isVision(sender)) return { ok: false, error: 'rejected' };
      await stopSession();
      return { ok: true };

    case MSG.GET_STATUS: {
      if (!isExtensionPage(sender)) return { ok: false, error: 'rejected' };
      if ((s.enabled || s.status === STATUS.INITIALIZING) && !(await hasOffscreen())) { // tracker page vanished
        resetState(); await save();
      }
      return { ok: true, enabled: s.enabled, status: s.status, detail: s.detail };
    }
    case MSG.GET_PREFS:
      if (!isVision(sender)) return { ok: false, error: 'rejected' };
      return { ok: true, prefs: await loadPrefs() };

    case MSG.STATUS:
      if (!isVision(sender) || !KNOWN.has(msg.status)) return { ok: false, error: 'rejected' };
      if (FAILED.has(msg.status)) {
        return withLock(async () => {
          resetState(msg.status, String(msg.detail || '').slice(0, 300));
          await save();
          await closeOffscreen();
          return { ok: true };
        });
      }
      if (!LIVE_STATUSES.has(msg.status) || !s.enabled || msg.sessionId !== s.sessionId) return { ok: false, reason: 'stale' };
      s.status = msg.status; s.detail = String(msg.detail || '').slice(0, 300);
      await save();
      return { ok: true };

    default:
      return { ok: false, error: 'unknown-message' };
  }
}
const KNOWN = new Set(Object.values(STATUS));

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  handle(msg, sender).then(sendResponse, (e) => sendResponse({ ok: false, error: String(e?.message || e) }));
  return true;
});

// Focus/tab change: forget the old target so stale motion never leaks onto a new page.
function invalidateTarget() {
  lastTargetTabId = null;
  load().then((s) => { if (s.enabled) notifyVision({ type: MSG.RESET_MOTION }); });
}
chrome.tabs.onActivated.addListener(invalidateTarget);
chrome.windows.onFocusChanged.addListener(invalidateTarget);
chrome.tabs.onRemoved.addListener((tabId) => blockedTabs.delete(tabId));
chrome.tabs.onUpdated.addListener((tabId, info) => { if (info.status === 'loading') blockedTabs.delete(tabId); });

chrome.storage.onChanged.addListener((_c, area) => { if (area === 'local') notifyVision({ type: MSG.PREFS }); });
chrome.commands.onCommand.addListener((c) => { if (c === 'stop-scrolling') stopSession(); });

// On install/update, attach the scroll script to tabs that are already open so no reload is needed.
chrome.runtime.onInstalled.addListener(async () => {
  const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] }).catch(() => []);
  for (const t of tabs) {
    chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }).catch(() => {});
  }
});
