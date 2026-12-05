export const SESSION_KEY = 'airscrollSession';

export const DEFAULTS = Object.freeze({
  gain: 2400,
  deadZone: 0.002,
  alpha: 0.45,
  maxDelta: 80,
  invert: false,
  fps: 24,
  pointSpeed: 22,
  mode: 'gesture', // 'gesture' = open palm scrolls down, peace sign scrolls up; 'motion' = open palm + move hand
  horizontal: false,
  momentum: true,
  idleMinutes: 5,
  showHud: false,
  disabledHosts: []
});

export const LIMITS = Object.freeze({
  gain: [500, 5000],
  deadZone: [0.001, 0.02],
  alpha: [0.1, 1],
  maxDelta: [10, 120],
  fps: [10, 30],
  pointSpeed: [5, 80],
  idleMinutes: [0, 30]
});

export const PRESETS = Object.freeze({
  reading: Object.freeze({ pointSpeed: 12, gain: 1600, deadZone: 0.003, alpha: 0.35, maxDelta: 45, momentum: true }),
  balanced: Object.freeze({ pointSpeed: 22, gain: 2400, deadZone: 0.002, alpha: 0.45, maxDelta: 80, momentum: true }),
  skim: Object.freeze({ pointSpeed: 42, gain: 3600, deadZone: 0.002, alpha: 0.6, maxDelta: 110, momentum: true })
});

export function normalizeHosts(input) {
  if (!Array.isArray(input)) return [];
  const seen = new Set();
  for (const raw of input) {
    if (typeof raw !== 'string') continue;
    const host = raw.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0].split(':')[0];
    if (host && !/\s/.test(host)) seen.add(host);
    if (seen.size >= 100) break;
  }
  return [...seen];
}

/** Clamp every numeric setting to its allowed range; fall back to defaults for junk. */
export function sanitize(input = {}) {
  const out = {};
  for (const [key, [min, max]] of Object.entries(LIMITS)) {
    const n = Number(input?.[key]);
    out[key] = Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : DEFAULTS[key];
  }
  out.mode = input?.mode === 'motion' ? 'motion' : 'gesture';
  out.invert = typeof input?.invert === 'boolean' ? input.invert : DEFAULTS.invert;
  out.horizontal = typeof input?.horizontal === 'boolean' ? input.horizontal : DEFAULTS.horizontal;
  out.momentum = typeof input?.momentum === 'boolean' ? input.momentum : DEFAULTS.momentum;
  out.showHud = typeof input?.showHud === 'boolean' ? input.showHud : DEFAULTS.showHud;
  out.disabledHosts = Array.isArray(input?.disabledHosts) ? normalizeHosts(input.disabledHosts) : [...DEFAULTS.disabledHosts];
  return out;
}

export async function loadPrefs() {
  return sanitize(await chrome.storage.local.get(DEFAULTS));
}

export async function savePrefs(prefs) {
  await chrome.storage.local.set(sanitize(prefs));
}
