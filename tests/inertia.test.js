import { describe, it, expect } from 'vitest';
import { createInertia } from '../src/vision/inertia.js';

describe('createInertia', () => {
  it('passes active deltas through and coasts smoothly when released', () => {
    const inertia = createInertia({ decay: 0.8, minVel: 1 });
    expect(inertia.update(20)).toBe(20);
    const s1 = inertia.update(0);
    const s2 = inertia.update(0);
    expect(s1).toBe(16);
    expect(s2).toBeLessThan(s1);
    expect(s2).toBeGreaterThan(0);
  });

  it('brakes immediately when brake is true', () => {
    const inertia = createInertia();
    expect(inertia.update(30)).toBe(30);
    expect(inertia.update(0, { brake: true })).toBe(0);
    expect(inertia.update(0)).toBe(0);
  });

  it('decays to zero below minVel', () => {
    const inertia = createInertia({ decay: 0.5, minVel: 2 });
    inertia.update(5);
    expect(inertia.update(0)).toBe(2); // 2.5 -> 2
    expect(inertia.update(0)).toBe(0); // 1.25 < 2 -> reset
  });
});
