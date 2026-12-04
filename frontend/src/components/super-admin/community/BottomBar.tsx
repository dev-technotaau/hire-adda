'use client';

import { useEffect, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useBottomBar } from '@/hooks/use-bottom-bar';
import { cn } from '@/lib/utils';

/** Where part of the page is across the screen: the bar lines up with it, beside the sidebar. */
function useAcross(ref: RefObject<HTMLElement | null>) {
  const [across, setAcross] = useState<{ left: number; width: number } | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const { left, width } = el.getBoundingClientRect();
      setAcross((now) => (now && now.left === left && now.width === width ? now : { left, width }));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    // It can move without changing width
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [ref]);
  return across;
}

/**
 * Buttons along the bottom of the screen, so they're always in reach. The
 * dashboard's layout can't keep anything in place as the page scrolls, so
 * this is above the page, lined up with the part it's for. That part needs
 * space below it (`BottomBarSpace`), or the bar covers its end.
 */
export default function BottomBar({
  alongside,
  label,
  children,
  className,
}: {
  alongside: RefObject<HTMLElement | null>;
  /** What its buttons are for, for screen readers */
  label: string;
  children: ReactNode;
  className?: string;
}) {
  const across = useAcross(alongside);
  const bar = useBottomBar<HTMLDivElement>();
  if (!across) return null;
  return createPortal(
    <div
      ref={bar}
      role="region"
      aria-label={label}
      style={{ left: across.left, width: across.width }}
      className="fixed bottom-0 z-40 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
    >
      <div
        className={cn(
          'flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border)] bg-white px-3 py-2.5 shadow-lg sm:px-4',
          className,
        )}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}

/** Room for the bar below what it's for: on a phone, it can be two rows */
export const BottomBarSpace = () => <div className="h-32 sm:h-20" aria-hidden="true" />;
