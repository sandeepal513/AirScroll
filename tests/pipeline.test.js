import { describe, it, expect } from 'vitest';
import { createScrollPipeline } from '../src/vision/pipeline.js';
import { sanitize, normalizeHosts } from '../src/shared/defaults.js';

function hand(states, { rotate = 0, shiftX = 0, shiftY = 0 } = {}) {
  const wrist = { x: 0.5 + shiftX, y: 0.8 + shiftY, z: 0 };
  const lm = Array.from({ length: 21 }, () => ({ ...wrist }));
  states.forEach((s, i) => {
    const x = 0.44 + 0.04 * i + shiftX, base = 5 + 4 * i;
    const mcp = { x, y: 0.62 + shiftY };
    const pip = { x, y: mcp.y - (s === 'e' ? 0.07 : 0.05) };
    let dip, tip;
    if (s === 'e') { dip = { x, y: pip.y - 0.04 }; tip = { x, y: dip.y - 0.035 }; }
    else { dip = { x: x + 0.03, y: pip.y + 0.01 }; tip = { x: x + 0.03, y: dip.y + 0.04 }; }
    [mcp, pip, dip, tip].forEach((p, k) => { lm[base + k] = { ...p, z: 0 }; });
  });
  if (!rotate) return lm;
  const c = Math.cos(rotate), s = Math.sin(rotate);
  return lm.map((p) => {
    const dx = p.x - wrist.x, dy = p.y - wrist.y;
    return { x: wrist.x + dx * c - dy * s, y: wrist.y + dx * s + dy * c, z: 0 };
  });
}

describe('sanitize & normalizeHosts', () => {
  it('normalizes hostnames and preserves booleans/bounds', () => {
    expect(normalizeHosts([' https://Docs.Google.com/document/d/1 ', 'FIGMA.COM:443', 'docs.google.com', ''])).toEqual([
      'docs.google.com',
      'figma.com'
    ]);
    const s = sanitize({ horizontal: true, momentum: false, showHud: true, idleMinutes: 99, disabledHosts: ['Example.COM'] });
    expect(s.horizontal).toBe(true);
    expect(s.momentum).toBe(false);
    expect(s.showHud).toBe(true);
    expect(s.idleMinutes).toBe(30);
    expect(s.disabledHosts).toEqual(['example.com']);
  });
});

describe('createScrollPipeline', () => {
  it('scrolls down on open palm and stops immediately on fist even with momentum', () => {
    const p = createScrollPipeline({ mode: 'gesture', momentum: true });
    const open = hand(['e', 'e', 'e', 'e']);
    const fist = hand(['c', 'c', 'c', 'c']);
    p.step(open, 1, 0);
    p.step(open, 1, 40);
    const active = p.step(open, 1, 80);
    expect(active.dy).toBeGreaterThan(0);
    expect(active.dx).toBe(0);

    // Releasing to no-hand glides gently when momentum is enabled
    const coast = p.step(null, 1, 120);
    expect(coast.dy).toBeGreaterThan(0);

    // Fist halts momentum immediately
    const stopped = p.step(fist, 1, 160);
    expect(stopped.dy).toBe(0);
  });

  it('supports horizontal scrolling in gesture mode when enabled', () => {
    const p = createScrollPipeline({ mode: 'gesture', horizontal: true, momentum: false });
    const tiltedRight = hand(['e', 'e', 'e', 'e'], { rotate: -Math.PI / 2 });
    p.step(tiltedRight, 1, 0);
    p.step(tiltedRight, 1, 40);
    const res = p.step(tiltedRight, 1, 80);
    expect(res.dir).toBe('side');
    expect(res.dx).toBeGreaterThan(0);
    expect(res.dy).toBe(0);
  });

  it('supports horizontal scrolling in motion mode when enabled', () => {
    const p = createScrollPipeline({ mode: 'motion', horizontal: true, momentum: false });
    for (let i = 0; i < 3; i++) {
      p.step(hand(['e', 'e', 'e', 'e'], { shiftX: 0 }), 1, i * 40);
    }
    // Moving hand right in front of webcam decreases normalized x
    const res = p.step(hand(['e', 'e', 'e', 'e'], { shiftX: -0.04 }), 1, 120);
    expect(res.dx).toBeGreaterThan(0);
  });
});
