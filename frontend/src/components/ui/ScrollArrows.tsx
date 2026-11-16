'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { RowEdges } from '@/lib/sideways-scroll';
import Tooltip from '@/components/ui/Tooltip';

interface ScrollArrowsProps {
  /** From useSidewaysScroll: an arrow shows only on a side that hides content */
  edges: RowEdges;
  onScroll: (direction: -1 | 1) => void;
  /** sm for short rows (chips, step pills) */
  size?: 'sm' | 'md';
}

/**
 * Arrow buttons laid over the ends of a sideways-scrolling row (its wrapper must be `relative`),
 * so a mouse can reach what the hidden scrollbar used to hide.
 *
 * Mouse only: hidden on touch screens (`hover: none`), which swipe. Kept out of the Tab order
 * and away from screen readers: keyboard users already move through the row with its own keys
 * (Tabs: the arrow keys), and an extra tab stop beside a tablist would break that pattern.
 */
function ScrollArrows({ edges, onScroll, size = 'md' }: ScrollArrowsProps) {
  // Where an arrow sits, over an end of the row: set on its tooltip's wrapper
  const place = 'absolute top-1/2 z-10 -translate-y-1/2 [@media(hover:none)]:hidden';
  const button = cn(
    'flex items-center justify-center rounded-full border border-[var(--border)] bg-white text-[var(--text-secondary)] shadow-md transition-colors hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]',
    size === 'sm' ? 'h-6 w-6' : 'h-7 w-7',
  );
  const icon = size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4';

  return (
    <>
      {edges.left && (
        <Tooltip content="Scroll left" className={cn(place, 'left-0')}>
          <button
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            onClick={() => onScroll(-1)}
            className={button}
          >
            <ChevronLeft className={icon} />
          </button>
        </Tooltip>
      )}
      {edges.right && (
        <Tooltip content="Scroll right" className={cn(place, 'right-0')}>
          <button
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            onClick={() => onScroll(1)}
            className={button}
          >
            <ChevronRight className={icon} />
          </button>
        </Tooltip>
      )}
    </>
  );
}

ScrollArrows.displayName = 'ScrollArrows';

export default ScrollArrows;
