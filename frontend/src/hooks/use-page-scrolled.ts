'use client';

import { useSyncExternalStore } from 'react';

const onScroll = (moved: () => void) => {
  window.addEventListener('scroll', moved, { passive: true });
  return () => window.removeEventListener('scroll', moved);
};

/** On a low screen the launch bar (components/launch) scrolls away first, and the header moves up with it */
function isScrolled(): boolean {
  const bar = document.getElementsByClassName('launch-bar')[0];
  const gone = bar ? bar.clientHeight - Math.max(0, bar.getBoundingClientRect().bottom) : 0;
  return window.scrollY - gone > 10;
}

/**
 * Whether the page has moved under the public header, which is clear until
 * then. Whoever asks is drawn again when that changes, not with every scroll.
 */
export const usePageScrolled = (): boolean =>
  useSyncExternalStore(onScroll, isScrolled, () => false);
