'use client';

import { useLayoutEffect, useState, type CSSProperties, type RefObject } from 'react';

export type PopoverSide = 'top' | 'bottom';

/** The edge of the trigger a popover hangs from: `left` grows rightwards, `right` leftwards */
export type PopoverAlign = 'left' | 'right';

export interface PopoverPlacement {
  /** Which side of the trigger it opens on */
  side: PopoverSide;
  /**
   * The most it can be on that side without being cut off, in px. Set only
   * when that's less than it asked for: give it to the popover as its
   * max-height (`roomStyle`), and it scrolls inside instead.
   */
  room?: number;
  /**
   * The edge of the trigger it hangs from (`left-0` or `right-0`): the one
   * asked for, or the other when only from there does it fit on the screen
   */
  align: PopoverAlign;
  /**
   * The widest it can be from that edge without running off the screen (or
   * out of a pane), in px. Set only when that's less than the width asked
   * for: give it to the popover as its max-width (`widthStyle`).
   */
  width?: number;
}

/** A top-to-bottom stretch of the screen, in viewport px */
export interface Span {
  top: number;
  bottom: number;
}

/** A left-to-right stretch of the screen, in viewport px */
export interface SpanX {
  left: number;
  right: number;
}

/** Kept between a popover and the edge that would cut it off (its own gap included) */
const EDGE = 8;
/** A popover is never squeezed below this: a shorter one would be no use */
const MIN_ROOM = 120;
/** Overflow that cuts off what's drawn past a box */
const CLIPS = /^(auto|scroll|hidden|clip|overlay)$/;
const BELOW: PopoverPlacement = { side: 'bottom', align: 'left' };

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
  forEachClippingBox(trigger, 'overflowY', (box) => {
    const top = box.getBoundingClientRect().top + box.clientTop;
    span.top = Math.max(span.top, top);
    span.bottom = Math.min(span.bottom, top + box.clientHeight);
  });
  return span;
}

/**
 * The stretch of the screen across that a popover drawn from `trigger` can
 * be seen in (6 Dec 2026): the window (as a phone shows it), and every box
 * around it that cuts off what overflows it sideways, as `visibleSpan`
 * reads them up and down. A list as wide as its longest place ran off a
 * 375px phone's right edge from the home page's location box.
 */
export function visibleSpanX(trigger: Element, fixed = false): SpanX {
  const screen = window.visualViewport;
  const span: SpanX = screen
    ? { left: screen.offsetLeft, right: screen.offsetLeft + screen.width }
    : { left: 0, right: document.documentElement.clientWidth || window.innerWidth };
  if (fixed) return span;
  forEachClippingBox(trigger, 'overflowX', (box) => {
    const left = box.getBoundingClientRect().left + box.clientLeft;
    span.left = Math.max(span.left, left);
    span.right = Math.min(span.right, left + box.clientWidth);
  });
  return span;
}

/**
 * Every box around `trigger` that cuts off an absolute popover drawn from
 * it along one axis. The popover is placed against the trigger or a box
 * further out: boxes in between don't cut it off, nor do boxes inside one
 * that something between is positioned against, as the browser does it.
 */
function forEachClippingBox(
  trigger: Element,
  axis: 'overflowX' | 'overflowY',
  visit: (box: Element) => void,
): void {
  let loose: 'absolute' | 'fixed' | null = 'absolute';
  for (
    let box: Element | null = trigger;
    box && box !== document.body && box !== document.documentElement;
    box = box.parentElement
  ) {
    const style = getComputedStyle(box);
    if (loose && holds(style, loose)) loose = null;
    if (!loose && style.display !== 'contents' && CLIPS.test(style[axis])) visit(box);
    if (!loose && (style.position === 'absolute' || style.position === 'fixed')) {
      loose = style.position;
    }
  }
}

/**
 * The edge of its trigger a popover `width` px wide hangs from, so it's
 * never cut off at the side: the one asked for if it fits from there, else
 * the other if it fits from that one, else whichever has more room, the
 * popover only as wide as that room (`width` in the answer).
 */
export function alignIn(
  trigger: { left: number; right: number },
  area: SpanX,
  width: number,
  align: PopoverAlign,
): Pick<PopoverPlacement, 'align' | 'width'> {
  // Hanging from its left edge it grows rightwards; from its right, leftwards
  const room = (from: PopoverAlign) =>
    from === 'left' ? area.right - EDGE - trigger.left : trigger.right - (area.left + EDGE);
  const other: PopoverAlign = align === 'left' ? 'right' : 'left';
  if (room(align) >= width) return { align };
  if (room(other) >= width) return { align: other };
  const best = room(other) > room(align) ? other : align;
  return { align: best, width: Math.max(Math.floor(room(best)), 0) };
}

/**
 * Below the trigger if it fits there, else above if it fits there, else on
 * the roomier side, as tall as the room there allows
 */
export function placeIn(
  trigger: Span,
  area: Span,
  height: number,
): Pick<PopoverPlacement, 'side' | 'room'> {
  const below = area.bottom - trigger.bottom - EDGE;
  const above = trigger.top - area.top - EDGE;
  if (below >= height) return { side: 'bottom' };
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
 * The popover's max-width for a `width`: never more than the room beside
 * its trigger, nor more than its own (`max`, a CSS length, when its class
 * sets one). A `min-w-full` still keeps it as wide as its trigger.
 */
export function widthStyle(width: number | undefined, max?: string): CSSProperties | undefined {
  if (width === undefined) return undefined;
  return { maxWidth: max ? `min(${max}, ${width}px)` : `${width}px` };
}

/**
 * Which side of its trigger a dropdown opens on, and how tall it can be
 * there, so it's never cut off: by the bottom of the window, or of a pane
 * it scrolls in. Given the `width` it wants (6 Dec 2026), also which edge
 * of the trigger it hangs from and how wide it can be, so it never runs off
 * the side of a phone's screen either. Measured as it opens, before the
 * browser paints it.
 *
 * Usage:
 *   const { side, room, align, width } = usePopoverPlacement(fieldBoxRef, isOpen, 260, {
 *     width: 352, // its widest, in px (here max-w-[22rem])
 *   });
 *   <ul
 *     className={cn(
 *       side === 'top' ? 'bottom-full mb-1' : 'top-full mt-1',
 *       align === 'right' ? 'right-0' : 'left-0',
 *     )}
 *     style={{ ...roomStyle(room, '15rem'), ...widthStyle(width, '22rem') }}
 *   />
 *
 * @param triggerRef The box the popover hangs from: `relative`, holding the
 *                   popover, and no taller than the field (not its label,
 *                   hint or error), so `top-full`/`bottom-full` meet it.
 * @param isOpen     Re-measures each time this turns true
 * @param estimatedHeight How tall it is at most, in px (300 if not given)
 * @param options.fixed The popover is drawn in a portal with `position:
 *                   fixed`: only the window can cut it off
 * @param options.align The edge of the trigger it hangs from by choice
 *                   (default `left`)
 * @param options.width How wide it is at most, in px: when given, it may
 *                   hang from the other edge, or be capped (`width`), so it
 *                   stays on the screen. Without it, only `align` comes back.
 */
export function usePopoverPlacement(
  triggerRef: RefObject<HTMLElement | null>,
  isOpen: boolean,
  estimatedHeight: number = 300,
  {
    fixed = false,
    align = 'left',
    width,
  }: { fixed?: boolean; align?: PopoverAlign; width?: number } = {},
): PopoverPlacement {
  const [placement, setPlacement] = useState<PopoverPlacement>(
    align === 'left' ? BELOW : { side: 'bottom', align },
  );

  // Placement comes from where things are on the screen, which can only be
  // read once they're there: the "compute during render" rule can't apply.
  // A layout effect, so a list that opens up never shows below first
  useLayoutEffect(() => {
    const trigger = triggerRef.current;
    if (!isOpen || !trigger) return;
    const rect = trigger.getBoundingClientRect();
    const vertical = placeIn(rect, visibleSpan(trigger, fixed), estimatedHeight);
    const sideways =
      width === undefined ? { align } : alignIn(rect, visibleSpanX(trigger, fixed), width, align);
    const next: PopoverPlacement = { ...vertical, ...sideways };
    // The same placement keeps its object: no render for nothing
    setPlacement((prev) =>
      prev.side === next.side &&
      prev.room === next.room &&
      prev.align === next.align &&
      prev.width === next.width
        ? prev
        : next,
    );
  }, [isOpen, triggerRef, estimatedHeight, fixed, align, width]);

  return placement;
}
