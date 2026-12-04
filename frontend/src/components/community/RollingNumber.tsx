'use client';

import { useState, type CSSProperties } from 'react';
import { cn } from '@/lib/utils';

const COMPACT = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

/** "999", "1.2K" */
export const countLabel = (n: number): string => (n < 1_000 ? String(n) : COMPACT.format(n));

/** A count that rolls to its new value: up when it grows, down when it drops. */
export default function RollingNumber({ value, className }: { value: number; className?: string }) {
  const [shown, setShown] = useState<{ value: number; before: number | null }>({
    value,
    before: null,
  });
  if (shown.value !== value) setShown({ value, before: shown.value });

  const { before } = shown;
  const rolls = before !== null && countLabel(before) !== countLabel(value);
  const style = { '--roll': before !== null && value < before ? '-100%' : '100%' } as CSSProperties;

  return (
    <span
      style={style}
      className={cn('inline-grid min-w-[1ch] overflow-hidden tabular-nums', className)}
    >
      {rolls && (
        <span
          key={`from-${before}-${value}`}
          aria-hidden="true"
          className="community-roll-out col-start-1 row-start-1"
        >
          {countLabel(before)}
        </span>
      )}
      <span
        key={`to-${value}`}
        className={cn('col-start-1 row-start-1', rolls && 'community-roll-in')}
      >
        {countLabel(value)}
      </span>
    </span>
  );
}
