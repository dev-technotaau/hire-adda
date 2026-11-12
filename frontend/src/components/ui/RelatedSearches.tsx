'use client';

import { Search } from 'lucide-react';
import { cn } from '@/lib/utils';

interface RelatedSearchesProps {
  /** Titles that stand out among the results (the search's `related`) */
  items?: string[] | null;
  /** Search one of them */
  onSearch: (query: string) => void;
  className?: string;
}

/**
 * "Related searches": job titles that stand out among what the words found
 * (backend significant_terms), each a search of its own. Nothing when the
 * search had no words or nothing stood out.
 */
export default function RelatedSearches({ items, onSearch, className }: RelatedSearchesProps) {
  if (!items?.length) return null;
  return (
    <nav
      aria-label="Related searches"
      className={cn('flex flex-wrap items-center gap-1.5', className)}
    >
      <span className="text-xs font-medium text-[var(--text-muted)]">Related searches:</span>
      {items.map((item) => (
        <button
          key={item}
          type="button"
          onClick={() => onSearch(item)}
          className="hover:border-primary/40 hover:text-primary inline-flex max-w-full items-center gap-1 rounded-full border border-[var(--border)] bg-white px-2.5 py-1 text-xs text-[var(--text-secondary)] transition-colors"
        >
          <Search className="h-3 w-3 shrink-0" aria-hidden />
          <span className="truncate">{item}</span>
        </button>
      ))}
    </nav>
  );
}
