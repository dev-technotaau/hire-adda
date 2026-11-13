'use client';

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';

interface Place {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
}

const GAP = 4;
const EDGE = 8;
const ESTIMATED_HEIGHT = 380;

/** Below the trigger, or above it when there's more room there; inside the viewport. */
function placeBy(trigger: HTMLElement, align: 'left' | 'right', width: number): Place {
  const r = trigger.getBoundingClientRect();
  const w = Math.min(width, window.innerWidth - EDGE * 2);
  const below = window.innerHeight - r.bottom - GAP - EDGE;
  const above = r.top - GAP - EDGE;
  const left = Math.max(
    EDGE,
    Math.min(align === 'right' ? r.right - w : r.left, window.innerWidth - w - EDGE),
  );
  if (below < ESTIMATED_HEIGHT && above > below) {
    return { bottom: window.innerHeight - r.top + GAP, left, width: w, maxHeight: above };
  }
  return { top: r.bottom + GAP, left, width: w, maxHeight: below };
}

export const toolbarButtonClass =
  'inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] bg-white px-2.5 text-sm font-medium text-[var(--text)] transition-colors hover:bg-[var(--bg-secondary)] disabled:cursor-not-allowed disabled:opacity-40';

/**
 * A toolbar button that opens a panel. The panel sits in a portal with fixed
 * positioning, so a scrolling or clipped parent can't cut it off, and it
 * closes on Escape (focus returns to the button) or a click outside.
 */
export default function ToolbarPopover({
  label,
  icon,
  badge,
  active,
  width = 300,
  align = 'right',
  children,
}: {
  label: string;
  icon: ReactNode;
  badge?: ReactNode;
  /** Highlights the button (filters on, columns hidden). */
  active?: boolean;
  width?: number;
  align?: 'left' | 'right';
  children: (close: () => void) => ReactNode;
}) {
  const [place, setPlace] = useState<Place | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const panelId = useId();
  const open = place !== null;

  const close = useCallback(() => setPlace(null), []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      // A control's own popover, portalled outside the panel (the date
      // picker's calendar in a date filter), is still part of the panel
      if (target instanceof Element && target.closest('[data-floating-layer]')) return;
      setPlace(null);
    };
    const reposition = (e: Event) => {
      if (e.target instanceof Node && panelRef.current?.contains(e.target)) return;
      if (triggerRef.current) setPlace(placeBy(triggerRef.current, align, width));
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [open, align, width]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !open) return;
    e.stopPropagation();
    setPlace(null);
    triggerRef.current?.focus();
  };

  // Focus moves into the panel when it opens
  const attachPanel = useCallback((el: HTMLDivElement | null) => {
    panelRef.current = el;
    if (el && !el.contains(document.activeElement)) {
      el.querySelector<HTMLElement>(
        'input:not([disabled]), button:not([disabled]), select, textarea',
      )?.focus({ preventScroll: true });
    }
  }, []);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() =>
          triggerRef.current && setPlace(open ? null : placeBy(triggerRef.current, align, width))
        }
        onKeyDown={onKeyDown}
        className={cn(
          toolbarButtonClass,
          (active || open) && 'border-primary/50 bg-primary/5 text-primary hover:bg-primary/10',
        )}
      >
        {icon}
        <span>{label}</span>
        {badge}
      </button>
      {place &&
        createPortal(
          <div
            ref={attachPanel}
            id={panelId}
            role="dialog"
            aria-label={label}
            onKeyDown={onKeyDown}
            style={{
              position: 'fixed',
              top: place.top,
              bottom: place.bottom,
              left: place.left,
              width: place.width,
              maxHeight: place.maxHeight,
            }}
            className="z-[60] overflow-y-auto rounded-lg border border-[var(--border)] bg-white p-3 text-left text-sm font-normal tracking-normal text-[var(--text)] normal-case shadow-[var(--shadow-lg)]"
          >
            {children(close)}
          </div>,
          document.body,
        )}
    </>
  );
}
