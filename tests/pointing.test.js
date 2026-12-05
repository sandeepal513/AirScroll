import { describe, it, expect } from 'vitest';
import { createPointing } from '../src/vision/pointing.js';

const run = (p, dir, frames, t0 = 0, step = 40) => { let sum = 0; for (let i = 0; i < frames; i++) sum += p.update(dir, t0 + i * step); return sum; };

describe('pointing', () => {
  it('needs consistent frames before scrolling', () => {
    const p = createPointing();
    expect(p.update('up', 0)).toBe(0);
    expect(p.update('up', 40)).toBe(0);
    expect(p.update('up', 80)).toBeLessThan(0);
  });
  it('up scrolls negative, down positive, continuously', () => {
    expect(run(createPointing(), 'up', 20)).toBeLessThan(-200);
    expect(run(createPointing(), 'down', 20)).toBeGreaterThan(200);
  });
  it('stops immediately for sideways, none or missing', () => {
    for (const d of ['side', 'none', undefined]) {
      const p = createPointing(); run(p, 'up', 10);
      expect(p.update(d, 500)).toBe(0);
    }
  });
  it('restarts the debounce after a pause or a direction change', () => {
    const p = createPointing(); run(p, 'up', 10);
    expect(p.update('down', 500)).toBe(0);
    expect(p.update('down', 540)).toBe(0);
  });
  it('invert flips direction', () => expect(run(createPointing({ invert: true }), 'up', 20)).toBeGreaterThan(0));
  it('speed does not depend on frame rate', () => {
    const slow = run(createPointing(), 'down', 25, 0, 80), fast = run(createPointing(), 'down', 49, 0, 40);
    expect(Math.abs(slow - fast) / fast).toBeLessThan(0.12);
  });
  it('a long gap resets', () => {
    const p = createPointing(); run(p, 'up', 10);
    expect(p.update('up', 5000)).toBe(0);
  });
});
