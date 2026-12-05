// Classic content script: no imports/exports. Scrolls only in response to messages from this extension's background worker.
(() => {
  'use strict';
  if (window.__airscrollLoaded) return; // injected more than once: stay idempotent
  window.__airscrollLoaded = true;
  const MAX = 120;
  let lastX = null, lastY = null;

  addEventListener('mousemove', (e) => { lastX = e.clientX; lastY = e.clientY; }, { passive: true, capture: true });
  document.addEventListener('mouseleave', () => { lastX = lastY = null; }, { passive: true });

  const SCROLLABLE = new Set(['auto', 'scroll', 'overlay']);
  const isEditable = (el) => el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);

  function canScroll(el, dir) {
    if (!SCROLLABLE.has(getComputedStyle(el).overflowY)) return false;
    const max = el.scrollHeight - el.clientHeight;
    if (max <= 1) return false;
    return dir < 0 ? el.scrollTop > 0 : el.scrollTop < max - 1;
  }

  // Nearest scrollable ancestor of the element under the mouse (or viewport center) that can still move in this direction.
  function findTarget(dir) {
    let el = document.elementFromPoint(lastX ?? innerWidth / 2, lastY ?? innerHeight / 2);
    while (el && el !== document.body && el !== document.documentElement) {
      if (!isEditable(el) && canScroll(el, dir)) return el;
      el = el.parentElement;
    }
    return null;
  }

  chrome.runtime.onMessage.addListener((msg, sender) => {
    // Only this extension's own contexts can message a content script, so the id check is enough.
    if (sender.id !== chrome.runtime.id) return;
    if (!msg || msg.type !== 'SCROLL_DELTA' || !Number.isFinite(msg.delta)) return;
    const d = Math.max(-MAX, Math.min(MAX, msg.delta));
    if (d === 0) return;
    const el = findTarget(d);
    // Instant, incremental scrolling: no smooth-scroll backlog.
    (el || window).scrollBy({ top: d, left: 0, behavior: 'instant' });
  });
})();
