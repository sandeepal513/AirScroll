import { describe, it, expect } from 'vitest';
import { classifyHand, createGate, palmCenter, handDirection } from '../src/vision/gestures.js';

// Build a synthetic upright right hand. `states` has one entry per finger (index..pinky).
function hand(states, { rotate = 0 } = {}) {
  const wrist = { x: 0.5, y: 0.8, z: 0 };
  const lm = Array.from({ length: 21 }, () => ({ ...wrist }));
  states.forEach((s, i) => {
    const x = 0.44 + 0.04 * i, base = 5 + 4 * i;
    const mcp = { x, y: 0.62 };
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
const opts = { aspect: 1 };

describe('classifyHand', () => {
  it('open palm', () => expect(classifyHand(hand(['e', 'e', 'e', 'e']), opts).pose).toBe('open'));
  it('three fingers still counts as open', () => expect(classifyHand(hand(['e', 'e', 'e', 'c']), opts).pose).toBe('open'));
  it('fist', () => {
    const r = classifyHand(hand(['c', 'c', 'c', 'c']), opts);
    expect(r.pose).toBe('fist');
    expect(r.extended).toBe(0);
  });
  it('one finger is still a fist', () => expect(classifyHand(hand(['e', 'c', 'c', 'c']), opts).pose).toBe('fist'));
  it('two fingers (index + middle) is peace', () => expect(classifyHand(hand(['e', 'e', 'c', 'c']), opts).pose).toBe('peace'));
  it('peace works rotated', () => expect(classifyHand(hand(['e', 'e', 'c', 'c'], { rotate: 0.9 }), opts).pose).toBe('peace'));
  it('other two-finger shapes are neutral', () => {
    expect(classifyHand(hand(['c', 'e', 'e', 'c']), opts).pose).toBe('neutral');
    expect(classifyHand(hand(['e', 'c', 'c', 'e']), opts).pose).toBe('neutral');
    expect(classifyHand(hand(['e', 'e', 'c', 'e']), opts).pose).toBe('neutral');
  });
  it('rotated open hand is still open', () => {
    for (const a of [Math.PI / 2, -Math.PI / 3, Math.PI]) {
      expect(classifyHand(hand(['e', 'e', 'e', 'e'], { rotate: a }), opts).pose).toBe('open');
    }
  });
  it('rotated fist is still a fist', () => expect(classifyHand(hand(['c', 'c', 'c', 'c'], { rotate: 1.2 }), opts).pose).toBe('fist'));
  it('upright open palm works with the default 4:3 aspect', () => expect(classifyHand(hand(['e', 'e', 'e', 'e'])).pose).toBe('open'));
  it('missing or malformed landmarks give none', () => {
    expect(classifyHand(undefined).pose).toBe('none');
    expect(classifyHand([]).pose).toBe('none');
    const bad = hand(['e', 'e', 'e', 'e']); bad[8] = { x: NaN, y: 0 };
    expect(classifyHand(bad).pose).toBe('none');
    expect(classifyHand(hand(['e', 'e', 'e', 'e']).slice(0, 15)).pose).toBe('none');
  });
});

describe('createGate', () => {
  it('needs three consecutive open frames', () => {
    const g = createGate();
    expect(g.update('open')).toBe(false);
    expect(g.update('open')).toBe(false);
    expect(g.update('open')).toBe(true);
  });
  it('disables immediately on fist, neutral or missing hand, then needs three frames again', () => {
    for (const bad of ['fist', 'neutral', 'none']) {
      const g = createGate();
      ['open', 'open', 'open'].forEach((p) => g.update(p));
      expect(g.update(bad)).toBe(false);
      expect(g.update('open')).toBe(false);
      expect(g.update('open')).toBe(false);
      expect(g.update('open')).toBe(true);
    }
  });
  it('a single bad frame in the middle restarts the count', () => {
    const g = createGate();
    g.update('open'); g.update('open'); g.update('fist');
    expect(g.update('open')).toBe(false);
  });
});

describe('palmCenter', () => {
  it('averages wrist and four MCP knuckles', () => {
    const c = palmCenter(hand(['e', 'e', 'e', 'e']));
    expect(c.x).toBeCloseTo(0.5, 5);
    expect(c.y).toBeCloseTo((0.8 + 4 * 0.62) / 5, 5);
  });
});

describe('handDirection', () => {
  const up = hand(['e', 'e', 'e', 'e']);
  it('fingers up', () => expect(handDirection(up, { aspect: 1 }).dir).toBe('up'));
  it('fingers down', () => expect(handDirection(hand(['e', 'e', 'e', 'e'], { rotate: Math.PI }), { aspect: 1 }).dir).toBe('down'));
  it('sideways hand is neither', () => {
    expect(handDirection(hand(['e', 'e', 'e', 'e'], { rotate: Math.PI / 2 }), { aspect: 1 }).dir).toBe('side');
    expect(handDirection(hand(['e', 'e', 'e', 'e'], { rotate: -Math.PI / 2 }), { aspect: 1 }).dir).toBe('side');
  });
  it('slight tilt still counts', () => expect(handDirection(hand(['e', 'e', 'e', 'e'], { rotate: 0.5 }), { aspect: 1 }).dir).toBe('up'));
  it('missing landmarks', () => expect(handDirection(undefined).dir).toBe('none'));
});
