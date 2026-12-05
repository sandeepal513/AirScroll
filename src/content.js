// Classic content script: no imports/exports. Scrolls only in response to messages from this extension's background worker.
(() => {
  'use strict';
  if (window.__airscrollLoaded) return; // injected more than once: stay idempotent
  window.__airscrollLoaded = true;
  const MAX = 120;
  let lastX = null, lastY = null;
  let hudHost = null, hudLabel = null, hudTimer = null;

  addEventListener('mousemove', (e) => { lastX = e.clientX; lastY = e.clientY; }, { passive: true, capture: true });
  document.addEventListener('mouseleave', () => { lastX = lastY = null; }, { passive: true });

  const SCROLLABLE = new Set(['auto', 'scroll', 'overlay']);
  const isEditable = (el) => el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);

  function canScrollAxis(el, delta, axis) {
    const style = getComputedStyle(el);
    const overflow = axis === 'x' ? style.overflowX : style.overflowY;
    if (!SCROLLABLE.has(overflow)) return false;
    const max = axis === 'x' ? el.scrollWidth - el.clientWidth : el.scrollHeight - el.clientHeight;
    if (max <= 1) return false;
    const pos = axis === 'x' ? el.scrollLeft : el.scrollTop;
    return delta < 0 ? pos > 0 : pos < max - 1;
  }

  // Nearest scrollable ancestor of the element under the mouse (or viewport center) that can still move in this direction.
  function findTarget(delta, axis) {
    let el = document.elementFromPoint(lastX ?? innerWidth / 2, lastY ?? innerHeight / 2);
    while (el && el !== document.body && el !== document.documentElement) {
      if (!isEditable(el) && canScrollAxis(el, delta, axis)) return el;
      el = el.parentElement;
    }
    return null;
  }

  function showHud(dx, dy) {
    if (!hudHost) {
      hudHost = document.createElement('div');
      hudHost.id = '__airscroll-hud';
      hudHost.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;pointer-events:none;';
      const shadow = hudHost.attachShadow({ mode: 'closed' });
      const pill = document.createElement('div');
      pill.style.cssText = 'font:600 12px/1.2 system-ui,-apple-system,sans-serif;padding:6px 10px;border-radius:999px;background:rgba(15,23,34,0.85);color:#fff;border:1px solid rgba(255,255,255,0.18);box-shadow:0 4px 14px rgba(0,0,0,0.25);transition:opacity 0.15s;';
      shadow.appendChild(pill);
      hudLabel = pill;
      (document.body || document.documentElement).appendChild(hudHost);
    }
    const arrows = [dy > 0 ? '↓' : dy < 0 ? '↑' : '', dx > 0 ? '→' : dx < 0 ? '←' : ''].filter(Boolean).join(' ');
    hudLabel.textContent = `AirScroll ${arrows}`.trim();
    hudLabel.style.opacity = '1';
    clearTimeout(hudTimer);
    hudTimer = setTimeout(() => { if (hudLabel) hudLabel.style.opacity = '0'; }, 1200);
  }

  function hideHud() {
    clearTimeout(hudTimer);
    if (hudHost) {
      hudHost.remove();
      hudHost = null;
      hudLabel = null;
    }
  }

  chrome.runtime.onMessage.addListener((msg, sender) => {
    // Only this extension's own contexts can message a content script, so the id check is enough.
    if (sender.id !== chrome.runtime.id) return;
    if (!msg || msg.type !== 'SCROLL_DELTA' || !Number.isFinite(msg.delta)) return;
    const dy = Math.max(-MAX, Math.min(MAX, msg.delta));
    const dx = Number.isFinite(msg.deltaX) ? Math.max(-MAX, Math.min(MAX, msg.deltaX)) : 0;
    if (dy === 0 && dx === 0) return;

    const targetY = dy !== 0 ? findTarget(dy, 'y') : null;
    const targetX = dx !== 0 ? findTarget(dx, 'x') : null;

    if (targetY && targetY === targetX) {
      targetY.scrollBy({ top: dy, left: dx, behavior: 'instant' });
    } else {
      if (dy !== 0) (targetY || window).scrollBy({ top: dy, left: 0, behavior: 'instant' });
      if (dx !== 0) (targetX || window).scrollBy({ top: 0, left: dx, behavior: 'instant' });
    }

    if (msg.showHud) showHud(dx, dy);
    else hideHud();
  });
})();
