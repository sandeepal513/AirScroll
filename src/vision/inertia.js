/**
 * Smooth momentum decay after a scrolling gesture ends.
 * Making a fist (`brake: true`) halts residual motion immediately.
 */
export function createInertia({ decay = 0.82, minVel = 0.5 } = {}) {
  let vel = 0;
  let residual = 0;

  function reset() {
    vel = 0;
    residual = 0;
  }

  function update(px, { brake = false } = {}) {
    if (brake) {
      reset();
      return 0;
    }
    if (px !== 0) {
      vel = px;
      residual = 0;
      return px;
    }
    if (vel === 0) return 0;
    vel *= decay;
    if (Math.abs(vel) < minVel) {
      reset();
      return 0;
    }
    const total = vel + residual;
    const step = Math.trunc(total);
    residual = total - step;
    return step + 0;
  }

  return { reset, update };
}
