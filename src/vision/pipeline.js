import { DEFAULTS, sanitize } from '../shared/defaults.js';
import { classifyHand, palmCenter, createGate, handDirection } from './gestures.js';
import { createMotion } from './motion.js';
import { createPointing } from './pointing.js';
import { createInertia } from './inertia.js';

/**
 * Shared frame-processing pipeline used by both the offscreen tracker and the camera preview.
 */
export function createScrollPipeline(initialPrefs = DEFAULTS) {
  let prefs = sanitize(initialPrefs);
  let motionY, motionX, pointingY, pointingX, gate, inertiaY, inertiaX;

  function rebuild(next = prefs) {
    prefs = sanitize(next);
    motionY = createMotion(prefs);
    // Moving hand right in front of an unmirrored camera decreases normalized x.
    motionX = createMotion({ ...prefs, invert: !prefs.invert });
    pointingY = createPointing({ speed: prefs.pointSpeed, invert: prefs.invert });
    pointingX = createPointing({ speed: prefs.pointSpeed, invert: prefs.invert });
    gate = createGate();
    inertiaY = createInertia();
    inertiaX = createInertia();
  }

  function resetMotion() {
    motionY.reset();
    motionX.reset();
    pointingY.reset();
    pointingX.reset();
    gate.reset();
  }

  function resetAll() {
    resetMotion();
    inertiaY.reset();
    inertiaX.reset();
  }

  rebuild(prefs);

  function step(lm, aspect = 4 / 3, t = 0) {
    if (!lm) {
      gate.update('none');
      resetMotion();
      const dy = prefs.momentum ? inertiaY.update(0) : (inertiaY.reset(), 0);
      const dx = prefs.momentum && prefs.horizontal ? inertiaX.update(0) : (inertiaX.reset(), 0);
      return { pose: 'none', dir: 'none', angle: NaN, dx, dy, armed: false, handPresent: false };
    }

    const { pose } = classifyHand(lm, { aspect });
    const { dir, angle } = handDirection(lm, { aspect });
    let rawDx = 0;
    let rawDy = 0;
    let armed = false;

    if (prefs.mode === 'motion') {
      armed = gate.update(pose);
      if (armed) {
        const c = palmCenter(lm);
        rawDy = motionY.update(c.y, t);
        if (prefs.horizontal) rawDx = motionX.update(c.x, t);
        else motionX.reset();
      } else {
        motionY.reset();
        motionX.reset();
      }
      pointingY.reset();
      pointingX.reset();
    } else {
      const horizDir = prefs.horizontal && pose === 'open' && dir === 'side' ? (angle < 0 ? 'down' : 'up') : null;
      const vertDir = horizDir ? null : pose === 'open' ? 'down' : pose === 'peace' ? 'up' : null;
      armed = vertDir !== null || horizDir !== null;
      rawDy = pointingY.update(vertDir, t);
      rawDx = pointingX.update(horizDir, t);
      motionY.reset();
      motionX.reset();
    }

    const brake = pose === 'fist';
    const dy = prefs.momentum ? inertiaY.update(rawDy, { brake }) : (inertiaY.reset(), rawDy);
    const dx = prefs.momentum && prefs.horizontal ? inertiaX.update(rawDx, { brake }) : (inertiaX.reset(), prefs.horizontal ? rawDx : 0);

    return { pose, dir, angle, dx, dy, armed, handPresent: true };
  }

  return {
    get prefs() { return prefs; },
    updatePrefs: rebuild,
    reset: resetAll,
    step
  };
}
