'use client';

import { useCallback, useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { useSidewaysScroll } from '@/hooks/use-sideways-scroll';
import ScrollArrows from './ScrollArrows';

interface TabItem {
  key: string;
  label: string;
}

type TabVariant = 'underline' | 'pills';

interface TabsProps {
  tabs: TabItem[];
  activeTab: string;
  onChange: (key: string) => void;
  variant?: TabVariant;
  children?: ReactNode;
  className?: string;
  /** Names the row for screen readers; worth giving when a page has two tab rows */
  ariaLabel?: string;
}

/**
 * Room kept between the active tab and the row's edge when it's scrolled into view: clear of the
 * scroll arrow (28px) and most of the edge fade.
 */
const EDGE_ROOM_PX = 48;

function Tabs({
  tabs,
  activeTab,
  onChange,
  variant = 'underline',
  children,
  className,
  ariaLabel,
}: TabsProps) {
  const panelId = `tabpanel-${activeTab}`;
  const listRef = useRef<HTMLDivElement | null>(null);

  // A row wider than its space scrolls sideways with a hidden scrollbar. Touch and trackpads
  // swipe it and the keyboard moves through it (below); a mouse gets the wheel and the arrow
  // buttons, and the cut-off side fades as a hint
  const row = useSidewaysScroll<HTMLDivElement>();
  const setRowRef = row.ref;
  const attachList = useCallback(
    (node: HTMLDivElement | null) => {
      listRef.current = node;
      setRowRef(node);
    },
    [setRowRef],
  );

  // When the row is wider than the screen (a phone, many tabs) it scrolls
  // sideways; keep the active tab in view, without scrolling the page
  useEffect(() => {
    const list = listRef.current;
    if (!list || list.scrollWidth <= list.clientWidth) return;
    const active = list.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!active) return;
    const tab = active.getBoundingClientRect();
    const box = list.getBoundingClientRect();
    if (tab.left < box.left) list.scrollLeft -= box.left - tab.left + EDGE_ROOM_PX;
    else if (tab.right > box.right) list.scrollLeft += tab.right - box.right + EDGE_ROOM_PX;
  }, [activeTab]);

  /**
   * The keyboard, as the WAI-ARIA tabs pattern has it. Only the open tab is in
   * the Tab order (the others are tabIndex -1), so without this a keyboard
   * reached that one tab and no other. Left and Right go to the previous and
   * next tab, round the ends (swapped right to left), Home and End to the
   * first and last, and each opens the tab it lands on: every tab row here
   * switches in place, with no page load.
   */
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const list = listRef.current;
    if (!list || tabs.length === 0) return;
    const buttons = Array.from(list.querySelectorAll<HTMLElement>('[role="tab"]'));
    const focused = buttons.indexOf(
      (e.target as HTMLElement).closest('[role="tab"]') as HTMLElement,
    );
    const from = focused >= 0 ? focused : tabs.findIndex((t) => t.key === activeTab);
    const rtl = getComputedStyle(list).direction === 'rtl';
    let to: number;
    switch (e.key) {
      case 'ArrowRight':
      case 'ArrowLeft': {
        const step = (e.key === 'ArrowRight') !== rtl ? 1 : -1;
        to = (from + step + tabs.length) % tabs.length;
        break;
      }
      case 'Home':
        to = 0;
        break;
      case 'End':
        to = tabs.length - 1;
        break;
      default:
        return;
    }
    e.preventDefault();
    // The row scrolls the tab into view itself (above); the page stays put
    buttons[to]?.focus({ preventScroll: true });
    if (tabs[to].key !== activeTab) onChange(tabs[to].key);
  };

  return (
    <div className={cn('w-full', className)}>
      <div className="relative">
        <div
          ref={attachList}
          role="tablist"
          aria-label={ariaLabel}
          onKeyDown={onKeyDown}
          // The fade marks a cut-off side. Not on pills: their grey track would fade with it
          style={variant === 'underline' ? row.maskStyle : undefined}
          className={cn(
            // Scrolls sideways when the tabs don't fit (phones, small tablets)
            // instead of running off the page
            'scrollbar-hide flex overflow-x-auto overscroll-x-contain',
            // The row's bottom line is an inset shadow, not a border: the
            // active tab's underline covers it, and a scrolling row would clip
            // an underline pulled over a border with a negative margin
            variant === 'underline' && 'gap-0 shadow-[inset_0_-1px_0_var(--border)]',
            variant === 'pills' && 'gap-1 rounded-lg bg-[var(--bg-tertiary)] p-1',
          )}
        >
          {tabs.map((tab) => {
            const isActive = activeTab === tab.key;
            const tabId = `tab-${tab.key}`;

            return (
              <button
                key={tab.key}
                id={tabId}
                type="button"
                role="tab"
                aria-selected={isActive}
                // Only the active tab's panel is rendered in the DOM
                // (see the single `<div role="tabpanel" id={panelId}>`
                // below, which itself is gated on `children`). axe-core
                // / Lighthouse flag aria-controls values that point at a
                // non-existent id — so we omit aria-controls on inactive
                // tabs (and on the active one too if no panel rendered).
                // The back-link via `aria-labelledby` on the active
                // panel still wires the pair for assistive tech.
                aria-controls={isActive && children ? panelId : undefined}
                tabIndex={isActive ? 0 : -1}
                onClick={() => onChange(tab.key)}
                className={cn(
                  'shrink-0 text-sm font-medium whitespace-nowrap transition-all duration-200',
                  variant === 'underline' &&
                    cn(
                      'border-b-2 px-4 py-2.5',
                      isActive
                        ? 'border-primary text-primary'
                        : 'border-transparent text-[var(--text-muted)] hover:border-[var(--border)] hover:text-[var(--text)]',
                    ),
                  variant === 'pills' &&
                    cn(
                      'rounded-md px-3 py-1.5',
                      isActive
                        ? 'bg-white text-[var(--text)] shadow-[var(--shadow-sm)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text)]',
                    ),
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
        <ScrollArrows edges={row.edges} onScroll={row.scrollPage} />
      </div>
      {children && (
        <div role="tabpanel" id={panelId} aria-labelledby={`tab-${activeTab}`} className="mt-4">
          {children}
        </div>
      )}
    </div>
  );
}

Tabs.displayName = 'Tabs';

export default Tabs;
