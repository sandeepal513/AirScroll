/**
 * Turns successive palm y positions (normalized, y grows downward) into integer scroll pixels.
 * y decreasing (hand moving up) -> negative delta -> scroll up. `invert` flips this.
 * Pass the frame timestamp (ms) as the second argument to reset automatically after long gaps.
 */
export function createMotion({ gain = 2400, deadZone = 0.002, maxDelta = 80, alpha = 0.45, invert = false, maxGapMs = 250 } = {}) {
  let prev = null, prevT = null, smooth = 0, residual = 0;

  function reset() { prev = null; prevT = null; smooth = 0; residual = 0; }

  function update(y, now) {
    if (!Number.isFinite(y)) { reset(); return 0; }
    if (Number.isFinite(now)) {
      if (prevT !== null && now - prevT > maxGapMs) reset();
      prevT = now;
    }
    if (prev === null) { prev = y; return 0; }
    const dy = y - prev; prev = y;
    if (Math.abs(dy) > 0.15) { smooth = 0; residual = 0; return 0; }      // tracking jump / outlier
    if (Math.abs(dy) < deadZone) { smooth = 0; residual = 0; return 0; }  // jitter or stationary hand
    smooth = alpha * dy + (1 - alpha) * smooth;
    const delta = Math.max(-maxDelta, Math.min(maxDelta, smooth * gain * (invert ? -1 : 1)));
    const total = delta + residual;
    const pixels = Math.trunc(total);
    residual = total - pixels;
    return pixels + 0; // normalizes -0 to 0
  }

  return { reset, update };
}
