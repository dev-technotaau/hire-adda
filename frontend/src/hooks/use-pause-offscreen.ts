'use client';

import { useCallback } from 'react';

/** One observer for every drawing: it marks each one as it leaves and comes back into view */
let watcher: IntersectionObserver | null = null;

function sharedWatcher(): IntersectionObserver | null {
  if (typeof IntersectionObserver === 'undefined') return null;
  watcher ??= new IntersectionObserver((entries) => {
    for (const entry of entries) {
      entry.target.toggleAttribute('data-offscreen', !entry.isIntersecting);
    }
  });
  return watcher;
}

/**
 * Keeps a moving drawing still while it's off screen (6 Dec 2026). Motion
 * inside an SVG is drawn by the page's main thread, the one scrolling and
 * taps use, frame after frame, seen or not: /jobs had 13 such animations
 * going at once. `data-offscreen` pauses them (globals.css), and they carry
 * on from where they were once the drawing is back in view.
 *
 * Returns a ref for the drawing's element.
 */
export function usePauseOffscreen<T extends Element>() {
  return useCallback((el: T | null) => {
    const watch = el ? sharedWatcher() : null;
    if (!el || !watch) return;
    watch.observe(el);
    return () => {
      watch.unobserve(el);
      el.removeAttribute('data-offscreen');
    };
  }, []);
}
