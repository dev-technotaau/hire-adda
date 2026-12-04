'use client';

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * A button that opens a menu. It works with a keyboard, stays on the screen
 * however short that is, and isn't cut off by a table or card around it.
 */

export interface MenuAction {
  key: string;
  label: string;
  icon: LucideIcon;
  run: () => void;
  danger?: boolean;
  /** A line above it */
  apart?: boolean;
}

const EDGE = 8;
const GAP = 4;

export default function ActionMenu({
  label,
  children,
  items,
  disabled = false,
  busy = false,
  className,
}: {
  /** What screen readers call the button */
  label: string;
  /** What the button shows */
  children: ReactNode;
  items: MenuAction[];
  disabled?: boolean;
  busy?: boolean;
  className?: string;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const from = button.current?.getBoundingClientRect();
      const box = menu.current;
      if (!from || !box) return;
      // Scrolled away: its menu would be over something else
      if (from.bottom < 0 || from.top > window.innerHeight) {
        setOpen(false);
        return;
      }
      const { offsetWidth: width, offsetHeight: height } = box;
      const lowest = window.innerHeight - EDGE - height;
      const below = from.bottom + GAP;
      const above = from.top - GAP - height;
      const top = below <= lowest ? below : above >= EDGE ? above : Math.max(EDGE, lowest);
      const left = Math.max(EDGE, Math.min(from.right - width, window.innerWidth - EDGE - width));
      box.style.top = `${top}px`;
      box.style.left = `${left}px`;
      box.style.visibility = 'visible';
    };
    place();
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      const to = e.target as Node;
      if (!menu.current?.contains(to) && !button.current?.contains(to)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  const close = () => {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
      return;
    }
    if (e.key === 'Tab') {
      // On from its button, as if the menu had never been there
      close();
      return;
    }
    const all = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const at = all.indexOf(document.activeElement as HTMLElement);
    const to = {
      ArrowDown: (at + 1) % all.length,
      ArrowUp: (at - 1 + all.length) % all.length,
      Home: 0,
      End: all.length - 1,
    }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    all[to]?.focus();
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        disabled={disabled}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-busy={busy || undefined}
        onClick={() => setOpen(!open)}
        className={className}
      >
        {children}
      </button>
      {open &&
        createPortal(
          <div
            ref={menu}
            id={id}
            role="menu"
            aria-label={label}
            // The table's pop-ups treat a click in here as inside them
            data-floating-layer
            data-lenis-prevent
            onKeyDown={onKeyDown}
            className="invisible fixed top-0 left-0 z-[60] max-h-[calc(100dvh-16px)] w-max max-w-[calc(100vw-16px)] min-w-48 overflow-y-auto overscroll-contain rounded-lg border border-[var(--border)] bg-white py-1 shadow-[var(--shadow-lg)]"
          >
            {items.map(({ key, label: name, icon: Icon, run, danger, apart }) => (
              <button
                key={key}
                type="button"
                role="menuitem"
                tabIndex={-1}
                onClick={() => {
                  close();
                  run();
                }}
                className={cn(
                  'flex min-h-11 w-full items-center gap-2.5 px-3 py-2 text-left text-sm focus-visible:outline-none sm:min-h-9',
                  danger
                    ? 'text-error hover:bg-[var(--error-light)] focus-visible:bg-[var(--error-light)]'
                    : 'text-[var(--text)] hover:bg-[var(--bg-secondary)] focus-visible:bg-[var(--bg-secondary)]',
                  apart && 'mt-1 border-t border-[var(--border)]',
                )}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                {name}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
