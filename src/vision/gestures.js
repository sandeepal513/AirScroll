// MediaPipe hand landmarks: wrist 0; thumb 1-4; index 5-8; middle 9-12; ring 13-16; pinky 17-20.
// Each finger is [MCP, PIP, DIP, TIP]. Normalized y grows downward.
export const FINGERS = [[5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];
const PALM_POINTS = [0, 5, 9, 13, 17];

export const THRESHOLDS = Object.freeze({ straight: 150, curled: 120 }); // degrees, initial tuning values

function valid(lm) {
  return Array.isArray(lm) && lm.length >= 21 && lm.every((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));
}

/** Mean of wrist and the four MCP knuckles. */
export function palmCenter(lm) {
  let x = 0, y = 0;
  for (const i of PALM_POINTS) { x += lm[i].x; y += lm[i].y; }
  return { x: x / PALM_POINTS.length, y: y / PALM_POINTS.length };
}

// x is scaled by the video aspect ratio so angles/distances are not distorted by the 4:3 frame.
function pt(p, aspect) { return { x: p.x * aspect, y: p.y }; }
function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

/** Angle at b (degrees) formed by a-b-c. */
export function angleAt(a, b, c) {
  const v1 = { x: a.x - b.x, y: a.y - b.y };
  const v2 = { x: c.x - b.x, y: c.y - b.y };
  const m = Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y);
  if (m === 0) return 180;
  const cos = Math.max(-1, Math.min(1, (v1.x * v2.x + v1.y * v2.y) / m));
  return (Math.acos(cos) * 180) / Math.PI;
}

export function fingerState(lm, [mcp, pip, dip, tip], { aspect = 4 / 3, straight = THRESHOLDS.straight, curled = THRESHOLDS.curled } = {}) {
  const w = pt(lm[0], aspect), M = pt(lm[mcp], aspect), P = pt(lm[pip], aspect), D = pt(lm[dip], aspect), T = pt(lm[tip], aspect);
  const a1 = angleAt(M, P, D);
  const a2 = angleAt(P, D, T);
  const tipFar = dist(w, T);
  const pipFar = dist(w, P);
  if (a1 > straight && a2 > straight && tipFar > pipFar) return 'extended';
  if (a1 < curled || tipFar < pipFar) return 'curled';
  return 'ambiguous';
}

/**
 * Classify one hand. Returns { pose, extended, curled } with pose one of:
 *   'open'    middle + ring extended and 3-4 fingers extended (open palm)
 *   'peace'   index + middle extended, ring + pinky not (two fingers / peace sign)
 *   'fist'    0-1 fingers extended
 *   'neutral' anything else
 *   'none'    missing or malformed landmarks
 */
export function classifyHand(lm, opts = {}) {
  if (!valid(lm)) return { pose: 'none', extended: 0, curled: 0 };
  const states = FINGERS.map((f) => fingerState(lm, f, opts));
  const extended = states.filter((x) => x === 'extended').length;
  const curled = states.filter((x) => x === 'curled').length;
  const [i, m, r, p] = states.map((x) => x === 'extended');
  let pose;
  if (m && r && extended >= 3) pose = 'open';
  else if (i && m && !r && !p) pose = 'peace';
  else if (extended <= 1) pose = 'fist';
  else pose = 'neutral';
  return { pose, extended, curled };
}

/**
 * Debounce: scrolling is enabled only after `framesRequired` consecutive open-palm frames,
 * and is disabled immediately by any other pose (fist, neutral, missing hand).
 */
export function createGate({ framesRequired = 3 } = {}) {
  let count = 0;
  return {
    reset() { count = 0; },
    update(pose) {
      count = pose === 'open' ? Math.min(count + 1, framesRequired) : 0;
      return count >= framesRequired;
    }
  };
}

/**
 * Which way the hand points: from the wrist to the middle-finger knuckle.
 * Returns { dir: 'up' | 'down' | 'side' | 'none', angle } where angle is 0 for straight up and +-180 for straight down.
 */
export function handDirection(lm, { aspect = 4 / 3, tolerance = 55 } = {}) {
  if (!valid(lm)) return { dir: 'none', angle: NaN };
  const dx = (lm[9].x - lm[0].x) * aspect, dy = lm[9].y - lm[0].y;
  if (Math.hypot(dx, dy) < 1e-6) return { dir: 'none', angle: NaN };
  const angle = (Math.atan2(dx, -dy) * 180) / Math.PI;
  const abs = Math.abs(angle);
  const dir = abs <= tolerance ? 'up' : abs >= 180 - tolerance ? 'down' : 'side';
  return { dir, angle };
}
