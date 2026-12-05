import { describe, it, expect } from 'vitest';
import { createMotion } from '../src/vision/motion.js';

describe('motion', () => {
  it('returns 0 on the first frame', () => {
    expect(createMotion().update(0.5)).toBe(0);
  });
  it('moving up (y decreases) gives a negative delta', () => {
    const m = createMotion(); m.update(0.5);
    expect(m.update(0.45)).toBeLessThan(0);
  });
  it('moving down (y increases) gives a positive delta', () => {
    const m = createMotion(); m.update(0.5);
    expect(m.update(0.55)).toBeGreaterThan(0);
  });
  it('a stationary or jittering hand gives 0', () => {
    const m = createMotion(); m.update(0.5);
    expect(m.update(0.5)).toBe(0);
    expect(m.update(0.5005)).toBe(0);
  });
  it('reset prevents a jump', () => {
    const m = createMotion(); m.update(0.5); m.update(0.45); m.reset();
    expect(m.update(0.9)).toBe(0);
  });
  it('outliers and invalid values give 0', () => {
    const m = createMotion(); m.update(0.5);
    expect(m.update(0.9)).toBe(0);
    expect(m.update(NaN)).toBe(0);
    expect(m.update(Infinity)).toBe(0);
    expect(m.update(undefined)).toBe(0);
  });
  it('invert reverses direction', () => {
    const a = createMotion(), b = createMotion({ invert: true });
    a.update(0.5); b.update(0.5);
    expect(Math.sign(a.update(0.45))).toBe(-Math.sign(b.update(0.45)));
  });
  it('delta is bounded by maxDelta', () => {
    const m = createMotion({ maxDelta: 30 }); m.update(0.5);
    expect(m.update(0.37)).toBe(-30);
    const n = createMotion({ maxDelta: 30 }); n.update(0.5);
    expect(n.update(0.63)).toBe(30);
  });
  it('resets after a long frame gap', () => {
    const m = createMotion(); m.update(0.5, 0);
    expect(m.update(0.4, 1000)).toBe(0); // treated as a fresh baseline
    expect(m.update(0.35, 1040)).toBeLessThan(0);
  });
  it('keeps sub-pixel remainder instead of losing it', () => {
    const m = createMotion({ gain: 1000, alpha: 1, deadZone: 0.0005 }); m.update(0.5);
    let total = 0, y = 0.5;
    for (let i = 0; i < 10; i++) { y += 0.0015; total += m.update(y); }
    expect(total).toBeGreaterThanOrEqual(13);
  });
});
