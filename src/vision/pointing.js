/**
 * Continuous scrolling while the hand points up (scroll up) or down (scroll down).
 * Needs `frames` consistent frames before it starts; any other direction stops it immediately.
 * `speed` is pixels per 1/24 s, scaled by real elapsed time so it does not depend on camera FPS.
 */
export function createPointing({ speed = 22, invert = false, frames = 3, maxGapMs = 250 } = {}) {
  let cur = null, count = 0, prevT = null, residual = 0;

  function reset() { cur = null; count = 0; prevT = null; residual = 0; }

  function update(dir, now) {
    if ((dir !== 'up' && dir !== 'down') || !Number.isFinite(now)) { reset(); return 0; }
    if (prevT !== null && now - prevT > maxGapMs) reset();
    const dt = prevT === null ? 0 : now - prevT;
    prevT = now;
    if (dir !== cur) { cur = dir; count = 1; residual = 0; return 0; }
    count++;
    if (count < frames) return 0;
    const sign = (dir === 'up' ? -1 : 1) * (invert ? -1 : 1);
    const total = sign * speed * (dt / (1000 / 24)) + residual;
    const pixels = Math.trunc(total);
    residual = total - pixels;
    return pixels + 0;
  }

  return { reset, update };
}
