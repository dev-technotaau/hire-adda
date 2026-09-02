'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * useSnapSlider — geometry-driven controller for a horizontal scroll-snap
 * slider. Fixes the old copy-pasted engine whose index desynced from actual
 * scroll: prev/next disabled state, page count and active page are all derived
 * from real scroll geometry, so they stay correct on manual swipe/trackpad
 * scroll and at any viewport width.
 *
 * Attach `trackRef` to the scroll container and `onScroll={sync}` to it, and
 * call `sync()` whenever the item count changes.
 *
 * Mouse drag-to-scroll comes with it, attached to the same ref — see the effect
 * below. Consumers need no extra wiring.
 */
export function useSnapSlider<T extends HTMLElement = HTMLUListElement>() {
  const trackRef = useRef<T>(null);
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(false);
  const [pageCount, setPageCount] = useState(1);
  const [activePage, setActivePage] = useState(0);

  const sync = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    const { scrollLeft, clientWidth, scrollWidth } = el;
    setAtStart(scrollLeft <= 1);
    setAtEnd(scrollLeft + clientWidth >= scrollWidth - 1);
    setPageCount(Math.max(1, Math.round(scrollWidth / clientWidth)));
    setActivePage(clientWidth > 0 ? Math.round(scrollLeft / clientWidth) : 0);
  }, []);

  useEffect(() => {
    sync();
    window.addEventListener('resize', sync);
    return () => window.removeEventListener('resize', sync);
  }, [sync]);

  /**
   * Mouse drag-to-scroll.
   *
   * TOUCH AND PEN ARE DELIBERATELY EXCLUDED. The track is a native `overflow-x`
   * scroller, so those already pan it — with momentum, rubber-banding and
   * scroll-snap that no JS reimplementation matches. Hijacking them would
   * replace something good with something worse. The mouse is the only pointer
   * the platform gives nothing to, so it is the only one handled here.
   *
   * Wired through `trackRef` inside the hook rather than returned as props, so
   * all three existing sliders gain it without a line of change.
   */
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;

    let active = false;
    let startX = 0;
    let startScroll = 0;
    let travelled = 0;
    let snap = '';

    const down = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      if (el.scrollWidth <= el.clientWidth) return; // nothing to drag
      active = true;
      travelled = 0;
      startX = e.clientX;
      startScroll = el.scrollLeft;
      snap = el.style.scrollSnapType;
      // Snap points fight a cursor-following drag, pulling the track back to
      // the nearest card on every frame. Restored on release, so the throw
      // still settles on a card.
      el.style.scrollSnapType = 'none';
      el.style.cursor = 'grabbing';
      el.style.userSelect = 'none';
    };

    const move = (e: PointerEvent) => {
      if (!active) return;
      const dx = e.clientX - startX;
      // Capture only once it is unambiguously a drag, so a plain click on a
      // card is never stolen from it.
      if (Math.abs(dx) > 4 && !el.hasPointerCapture(e.pointerId)) {
        el.setPointerCapture(e.pointerId);
      }
      travelled = Math.max(travelled, Math.abs(dx));
      el.scrollLeft = startScroll - dx;
    };

    const up = (e: PointerEvent) => {
      if (!active) return;
      active = false;
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
      el.style.scrollSnapType = snap;
      el.style.cursor = '';
      el.style.userSelect = '';
      sync();
    };

    /**
     * A drag finishes with a `click` on whichever card was under the cursor.
     * These tracks are full of links to companies and jobs, so without this a
     * drag navigates away — the single worst failure mode of drag-to-scroll.
     * Capture phase, so it dies before the anchor ever sees it.
     */
    const click = (e: MouseEvent) => {
      if (travelled > 6) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('click', click, true);
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('click', click, true);
    };
  }, [sync]);

  const scrollByPage = useCallback((dir: 1 | -1) => {
    const el = trackRef.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.9, behavior: 'smooth' });
  }, []);

  const scrollToPage = useCallback((page: number) => {
    const el = trackRef.current;
    if (el) el.scrollTo({ left: page * el.clientWidth, behavior: 'smooth' });
  }, []);

  return { trackRef, atStart, atEnd, pageCount, activePage, sync, scrollByPage, scrollToPage };
}
