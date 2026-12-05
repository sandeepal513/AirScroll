export const SESSION_KEY = 'airscrollSession';

export const DEFAULTS = Object.freeze({
  gain: 2400,
  deadZone: 0.002,
  alpha: 0.45,
  maxDelta: 80,
  invert: false,
  fps: 24,
  pointSpeed: 22,
  mode: 'gesture' // 'gesture' = open palm scrolls down, peace sign scrolls up; 'motion' = open palm + move hand
});

export const LIMITS = Object.freeze({
  gain: [500, 5000],
  deadZone: [0.001, 0.02],
  alpha: [0.1, 1],
  maxDelta: [10, 120],
  fps: [10, 30],
  pointSpeed: [5, 80]
});

/** Clamp every numeric setting to its allowed range; fall back to defaults for junk. */
export function sanitize(input = {}) {
  const out = {};
  for (const [key, [min, max]] of Object.entries(LIMITS)) {
    const n = Number(input?.[key]);
    out[key] = Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : DEFAULTS[key];
  }
  out.mode = input?.mode === 'motion' ? 'motion' : 'gesture';
  out.invert = typeof input?.invert === 'boolean' ? input.invert : DEFAULTS.invert;
  return out;
}

export async function loadPrefs() {
  return sanitize(await chrome.storage.local.get(DEFAULTS));
}

export async function savePrefs(prefs) {
  await chrome.storage.local.set(sanitize(prefs));
}
