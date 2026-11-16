'use client';

import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { NO_EDGES, fadeMask, rowEdges, wheelStep, type RowEdges } from '@/lib/sideways-scroll';

const isRtl = (el: HTMLElement) => getComputedStyle(el).direction === 'rtl';

/**
 * Up-and-down wheel turns over the row move it sideways while it can still move that way; at
 * either end the page scrolls as usual. Needs a non-passive listener to stop the page moving
 * too, which React's onWheel can't give.
 */
function attachWheel(el: HTMLElement): () => void {
  const onWheel = (e: WheelEvent) => {
    if (e.ctrlKey) return; // pinch-zoom on a trackpad
    const rtl = isRtl(el);
    const step = wheelStep(
      e,
      rowEdges(el.scrollLeft, el.clientWidth, el.scrollWidth, rtl),
      rtl,
      el.clientWidth,
    );
    if (!step) return;
    e.preventDefault();
    // `instant` so a row with scroll-smooth keeps up with the wheel instead of lagging
    el.scrollBy({ left: step, behavior: 'instant' as ScrollBehavior });
  };
  el.addEventListener('wheel', onWheel, { passive: false });
  return () => el.removeEventListener('wheel', onWheel);
}

/**
 * Only the wheel, for a row that already has its own arrows (JobSearchHistoryChips). Returns a
 * callback ref, so a row that mounts later (after loading) still gets it.
 */
export function useSidewaysWheel<T extends HTMLElement>(): (node: T | null) => void {
  const [el, setEl] = useState<T | null>(null);
  useEffect(() => (el ? attachWheel(el) : undefined), [el]);
  return setEl;
}

export interface SidewaysScroll<T extends HTMLElement> {
  /** Callback ref for the scrolling row itself */
  ref: (node: T | null) => void;
  /** Which sides still hide content */
  edges: RowEdges;
  /** Scroll about one row-width left (-1) or right (1) */
  scrollPage: (direction: -1 | 1) => void;
  /** Fades the sides that hide content; undefined while everything fits */
  maskStyle: CSSProperties | undefined;
}

/**
 * Everything a sideways-scrolling row needs for mouse users: which sides hide content (for
 * ScrollArrows and the edge fade), arrow-button scrolling, and the wheel. Touch swipe and any
 * keyboard handling the row already has are left alone.
 *
 * Destructure the result (ReviewFiltersBar), or merge `ref` into a callback ref of your own
 * (Tabs). Written as `ref={row.ref}`, the React Compiler lint (react-hooks/refs) takes the whole
 * object for a ref and flags every read of it during render.
 */
export function useSidewaysScroll<T extends HTMLElement>(): SidewaysScroll<T> {
  const [el, setEl] = useState<T | null>(null);
  const [edges, setEdges] = useState<RowEdges>(NO_EDGES);

  useEffect(() => {
    if (!el) return;
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const next = rowEdges(el.scrollLeft, el.clientWidth, el.scrollWidth, isRtl(el));
        setEdges((prev) => (prev.left === next.left && prev.right === next.right ? prev : next));
      });
    };

    // The row's own size, and its children's: a label gaining a count or a late web font
    // changes how much overflows without the row itself resizing
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    const observe = () => {
      if (!resize) return;
      resize.disconnect();
      resize.observe(el);
      for (const child of Array.from(el.children)) resize.observe(child);
    };
    const mutation =
      typeof MutationObserver === 'undefined'
        ? null
        : new MutationObserver(() => {
            observe();
            measure();
          });

    observe();
    measure();
    el.addEventListener('scroll', measure, { passive: true });
    mutation?.observe(el, { childList: true, subtree: true, characterData: true });
    const detachWheel = attachWheel(el);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener('scroll', measure);
      resize?.disconnect();
      mutation?.disconnect();
      detachWheel();
    };
  }, [el]);

  const scrollPage = useCallback(
    (direction: -1 | 1) => {
      if (!el) return;
      el.scrollBy({ left: direction * Math.max(120, el.clientWidth * 0.8), behavior: 'smooth' });
    },
    [el],
  );

  const mask = fadeMask(edges);
  return {
    ref: setEl,
    edges,
    scrollPage,
    maskStyle: mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined,
  };
}
