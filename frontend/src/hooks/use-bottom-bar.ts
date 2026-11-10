'use client';

import { useEffect, useState } from 'react';

/**
 * For a bar fixed along the bottom of the screen (a sticky Apply button, the
 * compare tray, the guest sign-up strip, the cookie banner): publishes its
 * height as `--bottom-bar-h` on <html>, so the floating buttons in the
 * bottom-right corner (`fab-bottom`, `fab-bottom-2` in globals.css) sit above
 * it instead of over its buttons.
 *
 * Returns a callback ref for the bar's outer element, so a bar that renders
 * only sometimes is measured whenever it is there. Several bars can be up at
 * once; the tallest wins. A bar hidden at the current width (`sm:hidden`)
 * measures 0 and so counts for nothing there.
 */
const heights = new Map<symbol, number>();

function publish() {
  const tallest = Math.max(0, ...heights.values());
  document.documentElement.style.setProperty('--bottom-bar-h', `${tallest}px`);
}

export function useBottomBar<T extends HTMLElement = HTMLDivElement>() {
  const [el, setEl] = useState<T | null>(null);

  useEffect(() => {
    if (!el || typeof ResizeObserver === 'undefined') return;
    const key = Symbol('bottom-bar');
    const measure = () => {
      heights.set(key, el.offsetHeight);
      publish();
    };
    // border-box: the safe-area padding at the bottom counts too
    const observer = new ResizeObserver(measure);
    observer.observe(el, { box: 'border-box' });
    measure();
    return () => {
      observer.disconnect();
      heights.delete(key);
      publish();
    };
  }, [el]);

  return setEl;
}
