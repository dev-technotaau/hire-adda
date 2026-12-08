'use client';

import { useEffect, useRef, useState } from 'react';

interface CountUpOptions {
  /** Animation length in ms. */
  duration?: number;
  /** Fraction of the element visible at which the observer reports again. */
  threshold?: number;
}

/**
 * useCountUp — count a number up from 0 to `target` as it scrolls into view.
 *
 * Returns a `ref` to attach to the element to observe and the current `value`.
 *
 * The page's HTML and the first render show `target` itself, so search engines,
 * AI agents and anyone whose scripts haven't run read the real number, never 0
 * (8 Dec 2026: the homepage's impact band said "0" for every count in its
 * HTML). The count plays only for an element that starts out of sight: it
 * drops to 0 there, where nobody sees it, and counts up once it comes into
 * view. One on screen from the start (a tall window, a restored scroll
 * position) keeps its number, as does every one under
 * `prefers-reduced-motion`. Once per target. rAF-timestamp based (no
 * Date.now / performance.now dependency).
 */
export function useCountUp<T extends HTMLElement = HTMLElement>(
  target: number,
  { duration = 1600, threshold = 0.4 }: CountUpOptions = {},
) {
  // What's shown, with the target it's for: a new target shows as it is
  const [shown, setShown] = useState({ target, value: target });
  const ref = useRef<T>(null);
  // The target already counted up, or kept because it was on screen: never twice
  const counted = useRef<number | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !(target > 0) || counted.current === target) return;
    if (typeof IntersectionObserver === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    // The first report says where the element is as it's first observed
    let first = true;
    let frame = 0;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        if (!entry) return;
        if (first) {
          first = false;
          if (entry.isIntersecting) {
            // On screen already: whoever is looking has the number, so it stays
            counted.current = target;
            observer.disconnect();
            setShown((s) =>
              s.target === target && s.value === target ? s : { target, value: target },
            );
          } else {
            // Out of sight: down to 0 there, ready to count
            setShown({ target, value: 0 });
          }
          return;
        }
        if (!entry.isIntersecting) return;
        observer.disconnect();
        let startTs = 0;
        const tick = (now: number) => {
          if (!startTs) startTs = now;
          const t = Math.min(1, (now - startTs) / duration);
          const eased = 1 - Math.pow(1 - t, 3); // easeOutCubic
          setShown({ target, value: t < 1 ? Math.round(target * eased) : target });
          if (t < 1) frame = requestAnimationFrame(tick);
          else counted.current = target;
        };
        frame = requestAnimationFrame(tick);
      },
      { threshold },
    );

    observer.observe(el);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [target, duration, threshold]);

  return { value: shown.target === target ? shown.value : target, ref };
}
