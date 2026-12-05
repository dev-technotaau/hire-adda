'use client';

import { useLayoutEffect, useState, type CSSProperties, type RefObject } from 'react';

export type PopoverSide = 'top' | 'bottom';

export interface PopoverPlacement {
  /** Which side of the trigger it opens on */
  side: PopoverSide;
  /**
   * The most it can be on that side without being cut off, in px. Set only
   * when that's less than it asked for: give it to the popover as its
   * max-height (`roomStyle`), and it scrolls inside instead.
   */
  room?: number;
}

/** A top-to-bottom stretch of the screen, in viewport px */
export interface Span {
  top: number;
  bottom: number;
}

/** Kept between a popover and the edge that would cut it off (its own gap included) */
const EDGE = 8;
/** A popover is never squeezed below this: a shorter one would be no use */
const MIN_ROOM = 120;
/** Overflow that cuts off what's drawn past a box */
const CLIPS = /^(auto|scroll|hidden|clip|overlay)$/;
const BELOW: PopoverPlacement = { side: 'bottom' };

const isSet = (value: string | undefined) => !!value && value !== 'none';

/** Whether an absolute (or fixed) box inside this one is placed against it */
function holds(style: CSSStyleDeclaration, kind: 'absolute' | 'fixed'): boolean {
  if (kind === 'absolute' && style.position !== '' && style.position !== 'static') return true;
  return (
    isSet(style.transform) ||
    isSet(style.perspective) ||
    isSet(style.filter) ||
    isSet(style.backdropFilter) ||
    /paint|layout|strict|content/.test(style.contain ?? '') ||
    (isSet(style.containerType) && style.containerType !== 'normal') ||
    /transform|perspective|filter/.test(style.willChange ?? '')
  );
}

/**
 * The stretch of the screen a popover drawn from `trigger` can be seen in
 * (4 Dec 2026). That's the window, less a phone's keyboard. For one drawn
 * inside the page (absolute), it's also every box around it that cuts off
 * what overflows it: a scrolling pane, a dialog's body, a card that hides
 * its overflow. The window alone made a list near the bottom of a pane open
 * into the pane's edge (the community post form's "Where it came from").
 * A box doesn't cut it off when something between is positioned against a
 * box further out, as the browser does it.
 */
export function visibleSpan(trigger: Element, fixed = false): Span {
  const screen = window.visualViewport;
  const span: Span = screen
    ? { top: screen.offsetTop, bottom: screen.offsetTop + screen.height }
    : { top: 0, bottom: window.innerHeight };
  if (fixed) return span;
  // The popover is absolute, placed against the trigger or a box further
  // out: boxes in between don't cut it off
  let loose: 'absolute' | 'fixed' | null = 'absolute';
  for (
    let box: Element | null = trigger;
    box && box !== document.body && box !== document.documentElement;
    box = box.parentElement
  ) {
    const style = getComputedStyle(box);
    if (loose && holds(style, loose)) loose = null;
    if (!loose && style.display !== 'contents' && CLIPS.test(style.overflowY)) {
      const top = box.getBoundingClientRect().top + box.clientTop;
      span.top = Math.max(span.top, top);
      span.bottom = Math.min(span.bottom, top + box.clientHeight);
    }
    if (!loose && (style.position === 'absolute' || style.position === 'fixed')) {
      loose = style.position;
    }
  }
  return span;
}

/**
 * Below the trigger if it fits there, else above if it fits there, else on
 * the roomier side, as tall as the room there allows
 */
export function placeIn(trigger: Span, area: Span, height: number): PopoverPlacement {
  const below = area.bottom - trigger.bottom - EDGE;
  const above = trigger.top - area.top - EDGE;
  if (below >= height) return BELOW;
  if (above >= height) return { side: 'top' };
  return {
    side: above > below ? 'top' : 'bottom',
    room: Math.max(Math.floor(Math.max(above, below)), MIN_ROOM),
  };
}

/**
 * The popover's max-height for a `room`: never more than the room, nor more
 * than its own (`max`, a CSS length, when its class sets one)
 */
export function roomStyle(room: number | undefined, max?: string): CSSProperties | undefined {
  if (room === undefined) return undefined;
  return { maxHeight: max ? `min(${max}, ${room}px)` : `${room}px` };
}

/**
 * Which side of its trigger a dropdown opens on, and how tall it can be
 * there, so it's never cut off: by the bottom of the window, or of a pane
 * it scrolls in. Measured as it opens, before the browser paints it.
 *
 * Usage:
 *   const { side, room } = usePopoverPlacement(fieldBoxRef, isOpen, 260);
 *   <ul
 *     className={side === 'top' ? 'bottom-full mb-1' : 'top-full mt-1'}
 *     style={roomStyle(room, '15rem')}
 *   />
 *
 * @param triggerRef The box the popover hangs from: `relative`, holding the
 *                   popover, and no taller than the field (not its label,
 *                   hint or error), so `top-full`/`bottom-full` meet it.
 * @param isOpen     Re-measures each time this turns true
 * @param estimatedHeight How tall it is at most, in px (300 if not given)
 * @param options.fixed The popover is drawn in a portal with `position:
 *                   fixed`: only the window can cut it off
 */
export function usePopoverPlacement(
  triggerRef: RefObject<HTMLElement | null>,
  isOpen: boolean,
  estimatedHeight: number = 300,
  { fixed = false }: { fixed?: boolean } = {},
): PopoverPlacement {
  const [placement, setPlacement] = useState<PopoverPlacement>(BELOW);

  // Placement comes from where things are on the screen, which can only be
  // read once they're there: the "compute during render" rule can't apply.
  // A layout effect, so a list that opens up never shows below first
  useLayoutEffect(() => {
    const trigger = triggerRef.current;
    if (!isOpen || !trigger) return;
    const area = visibleSpan(trigger, fixed);
    setPlacement(placeIn(trigger.getBoundingClientRect(), area, estimatedHeight));
  }, [isOpen, triggerRef, estimatedHeight, fixed]);

  return placement;
}
