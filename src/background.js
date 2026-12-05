import { MSG, STATUS, LIVE_STATUSES } from './shared/messages.js';
import { SESSION_KEY, loadPrefs } from './shared/defaults.js';

const EXT_BASE = chrome.runtime.getURL('');
const OFFSCREEN_URL = chrome.runtime.getURL('offscreen.html');
const MAX_DELTA = 120;
const MAX_AGE_MS = 250;
const FRESH = { enabled: false, sessionId: null, status: STATUS.OFF, detail: '' };
const FAILED = new Set([STATUS.ERROR, STATUS.CAMERA_DENIED]);

const BADGE_STYLE = {
  [STATUS.OFF]: ['', '#6b7a8b'],
  [STATUS.INITIALIZING]: ['...', '#a96a0f'],
  [STATUS.NO_HAND]: ['ON', '#1e8e5a'],
  [STATUS.READY]: ['ON', '#1e8e5a'],
  [STATUS.SCROLLING]: ['SCRL', '#2f54eb'],
  [STATUS.PAUSED]: ['PAUS', '#a96a0f'],
  [STATUS.ERROR]: ['ERR', '#c0392b'],
  [STATUS.CAMERA_DENIED]: ['ERR', '#c0392b']
};

let ready = null;
let state = null;
let prefsCache = null;
let previewActive = false;
let chain = Promise.resolve();
let lastTargetTabId = null;
const blockedTabs = new Map(); // tabId -> time until which we do not retry injection

function updateBadge(status) {
  const [text, color] = BADGE_STYLE[status] || BADGE_STYLE[STATUS.OFF];
  chrome.action?.setBadgeText?.({ text }).catch(() => {});
  if (text) chrome.action?.setBadgeBackgroundColor?.({ color }).catch(() => {});
}

async function getPrefs() {
  return (prefsCache ??= await loadPrefs());
}

function load() {
  return (ready ??= (async () => {
    const stored = await chrome.storage.session.get(SESSION_KEY);
    state = { ...FRESH, ...(stored[SESSION_KEY] || {}) };
    updateBadge(state.status);
    return state;
  })());
}
const save = () => {
  updateBadge(state.status);
  return chrome.storage.session.set({ [SESSION_KEY]: state });
};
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

const stopSession = (detail = '') => withLock(async () => {
  await load();
  resetState(STATUS.OFF, detail);
  await save();
  await closeOffscreen();
});

const startSession = () => withLock(async () => {
  const s = await load();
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

// ---- scroll routing ----
async function findTarget() {
  const win = await chrome.windows.getLastFocused({ populate: true }).catch(() => null);
  if (!win || !win.focused || win.state === 'minimized') return { reason: 'no-focus' };
  const tab = win.tabs?.find((t) => t.active);
  if (!tab?.id) return { reason: 'no-tab' };
  if (win.type !== 'normal') return { reason: 'unsupported-window' };
  return { tab };
}

function isHostDisabled(url, disabledHosts) {
  if (!url || !disabledHosts?.length) return false;
  try {
    const host = new URL(url).hostname.toLowerCase();
    return disabledHosts.some((d) => host === d || host.endsWith('.' + d));
  } catch {
    return false;
  }
}

// Deliver to the page's content script; if it isn't there yet (page opened before install), inject it and retry.
async function deliver(tabId, payload) {
  const msg = { type: MSG.SCROLL_DELTA, ...payload };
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

async function routeScroll(dx, dy) {
  const { tab, reason } = await findTarget();
  if (!tab) return { ok: true, routed: false, reason };
  const prefs = await getPrefs();
  if (isHostDisabled(tab.url, prefs.disabledHosts)) {
    return { ok: true, routed: false, reason: 'site-disabled' };
  }
  if (tab.id !== lastTargetTabId) {
    // Focus moved: drop this delta and make the vision page discard its baseline.
    lastTargetTabId = tab.id;
    notifyVision({ type: MSG.RESET_MOTION });
    return { ok: true, routed: false, reason: 'target-changed' };
  }
  const clamp = (v) => Math.max(-MAX_DELTA, Math.min(MAX_DELTA, Number.isFinite(v) ? v : 0));
  const ok = await deliver(tab.id, {
    delta: clamp(dy),
    deltaX: clamp(dx),
    showHud: prefs.showHud,
    status: state.status
  });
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
      return routeScroll(msg.deltaX ?? 0, msg.delta);

    case MSG.ENABLE:
      if (!isExtensionPage(sender) || isVision(sender)) return { ok: false, error: 'rejected' };
      return startSession();

    case MSG.START: // sent by the offscreen page once camera and model are ready
      if (!isVision(sender)) return { ok: false, error: 'rejected' };
      return withLock(async () => {
        if (s.status !== STATUS.INITIALIZING) return { ok: false, error: 'not-requested' };
        s.enabled = true; s.sessionId = crypto.randomUUID(); s.status = STATUS.NO_HAND; s.detail = '';
        lastTargetTabId = null;
        await save();
        return { ok: true, sessionId: s.sessionId, previewActive };
      });

    case MSG.STOP:
      if (!isExtensionPage(sender)) return { ok: false, error: 'rejected' };
      if (isVision(sender) && msg.reason !== 'idle') return { ok: false, error: 'rejected' };
      await stopSession(msg.reason === 'idle' ? 'Paused automatically after inactivity.' : '');
      return { ok: true };

    case MSG.GET_STATUS: {
      if (!isExtensionPage(sender)) return { ok: false, error: 'rejected' };
      if ((s.enabled || s.status === STATUS.INITIALIZING) && !(await hasOffscreen())) { // tracker page vanished
        resetState(); await save();
      }
      return { ok: true, enabled: s.enabled, status: s.status, detail: s.detail };
    }
    case MSG.GET_PREFS:
      if (!isExtensionPage(sender)) return { ok: false, error: 'rejected' };
      return { ok: true, prefs: await getPrefs() };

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

    case MSG.PREVIEW_STATE:
      if (!isExtensionPage(sender) || isVision(sender)) return { ok: false, error: 'rejected' };
      previewActive = Boolean(msg.active);
      notifyVision({ type: MSG.PREVIEW_STATE, active: previewActive });
      return { ok: true };

    case MSG.PREVIEW_FRAME:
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

chrome.storage.onChanged.addListener((_c, area) => {
  if (area === 'local') {
    prefsCache = null;
    loadPrefs().then((p) => { prefsCache = p; });
    notifyVision({ type: MSG.PREFS });
  }
});

chrome.commands.onCommand.addListener(async (c) => {
  if (c === 'stop-scrolling') {
    await stopSession();
  } else if (c === 'toggle-scrolling') {
    const s = await load();
    if (s.enabled || s.status === STATUS.INITIALIZING) await stopSession();
    else await startSession();
  }
});

// On install/update, attach the scroll script to tabs that are already open so no reload is needed.
chrome.runtime.onInstalled.addListener(async () => {
  const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] }).catch(() => []);
  for (const t of tabs) {
    chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }).catch(() => {});
  }
});
