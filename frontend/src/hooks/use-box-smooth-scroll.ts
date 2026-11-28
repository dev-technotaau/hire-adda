'use client';

import { useEffect, type RefObject } from 'react';
import Lenis from 'lenis';

/**
 * The page's smooth wheel scrolling (components/common/SmoothScroll.tsx)
 * inside a box that scrolls on its own: the dashboard sidebars (28 Nov 2026).
 * The page's Lenis leaves such a box to the browser (its `data-lenis-prevent`,
 * or `allowNestedScroll`), so the sidebar scrolled in jumps while the rest of
 * the site glided.
 *
 * The box keeps its `data-lenis-prevent`: a Lenis reads markers only inside
 * its own wrapper, so this instance still scrolls the box, while the page's
 * never takes the box's wheel, so the page stays put when the box reaches an
 * end (what `overscroll-contain` did). Same feel as the page's (duration,
 * easing); off on touch devices, as the page's is. `active`: run only while
 * the box is on screen (the mobile drawer mounts its list when it opens).
 */
export function useBoxSmoothScroll(ref: RefObject<HTMLElement | null>, active = true) {
  useEffect(() => {
    if (!active) return;
    const wrapper = ref.current;
    if (!wrapper) return;
    if ('ontouchstart' in window || navigator.maxTouchPoints > 0) return;
    const content = wrapper.firstElementChild;
    if (!(content instanceof HTMLElement)) return;
    const lenis = new Lenis({
      wrapper,
      content,
      duration: 1.0,
      easing: (t: number) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      // A box inside the sidebar that scrolls on its own keeps its own scroll
      allowNestedScroll: true,
      autoRaf: true,
    });
    return () => lenis.destroy();
  }, [ref, active]);
}
