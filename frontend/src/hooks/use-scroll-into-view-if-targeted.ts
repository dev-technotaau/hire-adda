'use client';

import { useEffect } from 'react';

/**
 * Scrolls this section into view when the address points at it (`#id`).
 * SmoothScroll does that after a page change, but gives up after about 1.5 s;
 * a section that waits on sign-in or data mounts later, so it asks itself.
 */
export function useScrollIntoViewIfTargeted(id: string): void {
  useEffect(() => {
    if (decodeURIComponent(window.location.hash.slice(1)) !== id) return;
    const el = document.getElementById(id);
    if (!el) return;
    const frame = requestAnimationFrame(() =>
      el.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    );
    return () => cancelAnimationFrame(frame);
  }, [id]);
}
