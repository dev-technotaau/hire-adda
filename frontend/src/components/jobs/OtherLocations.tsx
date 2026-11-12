'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ChevronDown, MapPin } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Other cities where the same company posts the same role (from the job search). */
export interface OtherLocationsData {
  /** Distinct other places among the postings read */
  count: number;
  /** More postings exist than were read */
  more: boolean;
  items: Array<{ id: string; slug: string | null; location: string }>;
}

interface OtherLocationsProps {
  data?: OtherLocationsData | null;
  /** Where each city's posting opens */
  hrefFor: (item: OtherLocationsData['items'][number]) => string;
  className?: string;
}

/**
 * "Also in 9 more locations": the same role from the same company in other
 * cities, opened as a list of links. Only adds information: each of those
 * jobs is still its own result in the list. Not counted as opening this
 * result in search insights (data-result-ignore).
 */
export default function OtherLocations({ data, hrefFor, className }: OtherLocationsProps) {
  const [open, setOpen] = useState(false);
  if (!data || data.count < 1 || data.items.length === 0) return null;
  const many = data.count > 1 || data.more;
  const label = `Also in ${data.count}${data.more ? '+' : ''} more location${many ? 's' : ''}`;
  return (
    <div className={cn('mt-1.5', className)} data-result-ignore>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="hover:text-primary inline-flex max-w-full items-center gap-1 rounded-full bg-[var(--bg-tertiary)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] transition-colors"
      >
        <MapPin className="h-3 w-3 shrink-0" aria-hidden />
        <span className="truncate">{label}</span>
        <ChevronDown
          className={cn('h-3 w-3 shrink-0 transition-transform', open && 'rotate-180')}
          aria-hidden
        />
      </button>
      {open && (
        <ul className="mt-1.5 flex flex-wrap gap-1.5" aria-label="The same role in other locations">
          {data.items.map((item) => (
            <li key={item.id} className="max-w-full">
              <Link
                href={hrefFor(item)}
                className="hover:border-primary/40 hover:text-primary inline-flex max-w-full rounded-full border border-[var(--border)] bg-white px-2 py-0.5 text-[11px] text-[var(--text-secondary)] transition-colors"
              >
                <span className="truncate">{item.location}</span>
              </Link>
            </li>
          ))}
          {data.more && (
            <li className="self-center text-[11px] text-[var(--text-muted)]">and more</li>
          )}
        </ul>
      )}
    </div>
  );
}
