'use client';

import {
  isValidElement,
  useState,
  useRef,
  useLayoutEffect,
  useEffect,
  useCallback,
  type CSSProperties,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  type FocusEvent as ReactFocusEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';

type TooltipPosition = 'top' | 'bottom' | 'left' | 'right';

interface TooltipProps {
  /** The text. Empty (or null/undefined) shows nothing, as an absent native `title` did. */
  content: string | null | undefined;
  children: ReactNode;
  /** Preferred position. Defaults to 'auto' which picks the best fit. */
  position?: TooltipPosition | 'auto';
  /**
   * Classes for the wrapper around the trigger (layout such as `w-full`,
   * `mt-1`, `shrink-0`, `hidden sm:flex`), which is how every caller uses it.
   * It used to land on the tooltip bubble instead, so `w-full` stretched the
   * bubble across the whole screen.
   */
  className?: string;
  /**
   * Render the wrapper as an inline `<span>` (display: inline-flex) instead of
   * the default block `<div>` (flex flex-col). Use this when the trigger lives
   * inside inline text / a `<p>` (a block `<div>` there is invalid HTML and
   * breaks the inline flow).
   */
  inline?: boolean;
}

const arrowStyles: Record<TooltipPosition, string> = {
  top: 'top-full left-1/2 -translate-x-1/2 border-t-[var(--text)] border-x-transparent border-b-transparent',
  bottom:
    'bottom-full left-1/2 -translate-x-1/2 border-b-[var(--text)] border-x-transparent border-t-transparent',
  left: 'left-full top-1/2 -translate-y-1/2 border-l-[var(--text)] border-y-transparent border-r-transparent',
  right:
    'right-full top-1/2 -translate-y-1/2 border-r-[var(--text)] border-y-transparent border-l-transparent',
};

const GAP = 8;
const PADDING = 8;

/** Styled as wide as its content: `inline-flex` / `inline-block` at every width */
const CONTENT_SIZED = /(?:^|\s)inline-(?:flex|block)(?=\s|$)/;
/** A width of its own, at any breakpoint: `w-full`, `sm:w-48`, `flex-1`, `block`… (not w-fit/w-auto) */
const OWN_WIDTH =
  /(?:^|\s)(?:[\w-]+:)*(?:w-(?!fit(?:\s|$)|auto(?:\s|$))\S+|flex-1|grow|basis-\S+|block)(?=\s|$)/;

/**
 * Whether the trigger is meant to be as wide as its content (5 Dec 2026): a
 * link or button styled `inline-flex` / `inline-block`, with no width of its
 * own. The wrapper below is a block flex column: in a block or column parent
 * it spans the row, and stretches its child with it. A "Back to Login" link
 * took the whole width of its form, so the empty space beside it showed the
 * tooltip and took the click. Such a trigger's wrapper is as wide as the
 * trigger instead (a caller's own width class still wins).
 */
export function triggerSizesItself(children: ReactNode): boolean {
  if (!isValidElement<{ className?: unknown }>(children)) return false;
  const classes = children.props.className;
  return typeof classes === 'string' && CONTENT_SIZED.test(classes) && !OWN_WIDTH.test(classes);
}

function fitsInViewport(trigger: DOMRect, tw: number, th: number, pos: TooltipPosition): boolean {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const cx = trigger.left + trigger.width / 2;
  const cy = trigger.top + trigger.height / 2;

  switch (pos) {
    case 'top':
      return (
        trigger.top - th - GAP > PADDING && cx - tw / 2 > PADDING && cx + tw / 2 < vw - PADDING
      );
    case 'bottom':
      return (
        trigger.bottom + th + GAP < vh - PADDING &&
        cx - tw / 2 > PADDING &&
        cx + tw / 2 < vw - PADDING
      );
    case 'left':
      return (
        trigger.left - tw - GAP > PADDING && cy - th / 2 > PADDING && cy + th / 2 < vh - PADDING
      );
    case 'right':
      return (
        trigger.right + tw + GAP < vw - PADDING &&
        cy - th / 2 > PADDING &&
        cy + th / 2 < vh - PADDING
      );
  }
}

function resolvePosition(
  trigger: DOMRect,
  tw: number,
  th: number,
  preferred: TooltipPosition | 'auto',
): TooltipPosition {
  if (preferred !== 'auto' && fitsInViewport(trigger, tw, th, preferred)) return preferred;
  const order: TooltipPosition[] = ['top', 'bottom', 'right', 'left'];
  for (const pos of order) {
    if (fitsInViewport(trigger, tw, th, pos)) return pos;
  }
  return 'bottom';
}

function getCoords(
  trigger: DOMRect,
  tw: number,
  th: number,
  pos: TooltipPosition,
): { top: number; left: number } {
  let top: number;
  let left: number;

  switch (pos) {
    case 'top':
      top = trigger.top - th - GAP;
      left = trigger.left + trigger.width / 2 - tw / 2;
      break;
    case 'bottom':
      top = trigger.bottom + GAP;
      left = trigger.left + trigger.width / 2 - tw / 2;
      break;
    case 'left':
      top = trigger.top + trigger.height / 2 - th / 2;
      left = trigger.left - tw - GAP;
      break;
    case 'right':
      top = trigger.top + trigger.height / 2 - th / 2;
      left = trigger.right + GAP;
      break;
  }

  // Clamp to keep tooltip within viewport
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  top = Math.max(PADDING, Math.min(top, vh - th - PADDING));
  left = Math.max(PADDING, Math.min(left, vw - tw - PADDING));

  return { top, left };
}

const SHOW_DELAY = 600;

// Fits its text up to 20rem, then wraps, and never gets wider than the
// screen less the edge padding. It was a single unwrapped line, so
// long text ran off the screen.
const BUBBLE_STYLE: CSSProperties = {
  position: 'fixed',
  top: -9999,
  left: -9999,
  maxWidth: `min(20rem, calc(100vw - ${PADDING * 2}px))`,
};
const BUBBLE_CLASS =
  'pointer-events-none z-[9999] w-max rounded-md bg-[var(--text)] px-2.5 py-1.5 text-xs font-medium break-words whitespace-normal text-white shadow-[var(--shadow-md)]';

/** Puts a rendered bubble beside `anchor`, on the side that fits, and points its arrow. */
function placeBubble(el: HTMLDivElement, anchor: DOMRect, preferred: TooltipPosition | 'auto') {
  const tw = el.offsetWidth;
  const th = el.offsetHeight;
  const resolved = resolvePosition(anchor, tw, th, preferred);
  const coords = getCoords(anchor, tw, th, resolved);
  // Direct DOM update to avoid setState in effect
  el.style.top = `${coords.top}px`;
  el.style.left = `${coords.left}px`;
  el.classList.add('animate-fade-in');
  const arrow = el.querySelector<HTMLSpanElement>('[data-arrow]');
  if (arrow) arrow.className = `absolute border-4 ${arrowStyles[resolved]}`;
}

function Tooltip({
  content,
  children,
  position = 'auto',
  className,
  inline = false,
}: TooltipProps) {
  const [isVisible, setIsVisible] = useState(false);
  const wrapperRef = useRef<HTMLElement | null>(null);
  // Callback ref so the same ref works whether the wrapper is a <div> or <span>.
  const setWrapperRef = useCallback((el: HTMLElement | null) => {
    wrapperRef.current = el;
  }, []);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  useLayoutEffect(() => {
    const el = tooltipRef.current;
    if (!isVisible || !wrapperRef.current || !el) return;
    // Position relative to the first child element (the actual trigger),
    // not the wrapper div, so tooltip centers on the visible element.
    const trigger = wrapperRef.current.firstElementChild ?? wrapperRef.current;
    placeBubble(el, trigger.getBoundingClientRect(), position);
  }, [isVisible, position]);

  // A native `title` also gave screen readers the text, as the element's
  // description. The bubble exists only while it shows, so the trigger
  // carries the text as its description instead, unless the trigger already
  // says it (in its aria-label or its own words, a truncated name's full text
  // say). Runs after every render, so a swapped trigger or new text is seen.
  useLayoutEffect(() => {
    const trigger = wrapperRef.current?.firstElementChild;
    if (!trigger || !content || trigger.hasAttribute('aria-description')) return;
    const said = (trigger.getAttribute('aria-label') ?? trigger.textContent ?? '').trim();
    if (said.includes(content.trim())) return;
    trigger.setAttribute('aria-description', content);
    return () => trigger.removeAttribute('aria-description');
  });

  useEffect(() => () => clearTimeout(timerRef.current), []);

  // Shows after the delay; another call while waiting or shown changes nothing.
  const show = useCallback(() => {
    if (timerRef.current !== undefined) return;
    timerRef.current = setTimeout(() => setIsVisible(true), SHOW_DELAY);
  }, []);
  const hide = useCallback(() => {
    clearTimeout(timerRef.current);
    timerRef.current = undefined;
    setIsVisible(false);
  }, []);
  // Only the innermost tooltip shows, as only the innermost native `title`
  // did: over, or focused in, a nested tooltip's trigger, this one stays
  // hidden. (pointerover, unlike pointerenter, says which element it is over.)
  const onPointerOver = useCallback(
    (e: ReactPointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const owner = (e.target as Element).closest?.('[data-tooltip]');
      if (owner === wrapperRef.current) show();
      else hide();
    },
    [show, hide],
  );
  const onFocusIn = useCallback(
    (e: ReactFocusEvent) => {
      const target = e.target as HTMLElement;
      if (!target.matches?.(':focus-visible')) return;
      if (target.closest?.('[data-tooltip]') === wrapperRef.current) show();
    },
    [show],
  );

  const tip =
    isVisible &&
    content &&
    createPortal(
      <div ref={tooltipRef} role="tooltip" style={BUBBLE_STYLE} className={BUBBLE_CLASS}>
        {content}
        <span data-arrow className="absolute border-4 border-transparent" />
      </div>,
      document.body,
    );

  const handlers = {
    'data-tooltip': '',
    onPointerOver,
    onPointerLeave: hide,
    onFocus: onFocusIn,
    onBlur: hide,
  };

  // Inline variant: a <span> (inline-flex) is valid inside <p>/inline text,
  // unlike the default block <div>, and keeps the trigger in the text flow.
  if (inline) {
    return (
      <span ref={setWrapperRef} className={cn('inline-flex', className)} {...handlers}>
        {children}
        {tip}
      </span>
    );
  }
  return (
    <div
      ref={setWrapperRef}
      className={cn('flex min-w-0 flex-col', triggerSizesItself(children) && 'w-fit', className)}
      {...handlers}
    >
      {children}
      {tip}
    </div>
  );
}

Tooltip.displayName = 'Tooltip';

type PointerTip = { content: string; x: number; y: number };

/**
 * The same tooltip for shapes inside an SVG chart (a band, a bar, a dot): the
 * Tooltip wraps its trigger in a div or span, which can't sit inside an SVG.
 * Spread `tipFor(text)` on each shape and render `tooltip` once, anywhere.
 * After the same delay the bubble shows where the pointer is, and it goes
 * when the pointer leaves the shape (mouse only, as for the Tooltip).
 */
export function usePointerTooltip() {
  const [shown, setShown] = useState<PointerTip | null>(null);
  const pending = useRef<PointerTip | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const bubbleRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (shown && bubbleRef.current) {
      placeBubble(bubbleRef.current, new DOMRect(shown.x, shown.y, 0, 0), 'top');
    }
  }, [shown]);

  useEffect(() => () => clearTimeout(timer.current), []);

  const tipFor = useCallback(
    (content: string) => ({
      onPointerEnter: (e: ReactPointerEvent) => {
        if (e.pointerType !== 'mouse' || !content) return;
        pending.current = { content, x: e.clientX, y: e.clientY };
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setShown(pending.current), SHOW_DELAY);
      },
      // Until it shows, the bubble follows the pointer; once shown it stays put.
      onPointerMove: (e: ReactPointerEvent) => {
        if (pending.current) pending.current = { content, x: e.clientX, y: e.clientY };
      },
      onPointerLeave: () => {
        clearTimeout(timer.current);
        pending.current = null;
        setShown(null);
      },
    }),
    [],
  );

  const tooltip = shown
    ? createPortal(
        <div ref={bubbleRef} role="tooltip" style={BUBBLE_STYLE} className={BUBBLE_CLASS}>
          {shown.content}
          <span data-arrow className="absolute border-4 border-transparent" />
        </div>,
        document.body,
      )
    : null;

  return { tipFor, tooltip };
}

export default Tooltip;
