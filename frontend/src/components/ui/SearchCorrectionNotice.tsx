'use client';

import { Info, SpellCheck } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { SearchCorrection } from '@/types/search';
import Tooltip from '@/components/ui/Tooltip';

interface SearchCorrectionNoticeProps {
  /** What the search answered about the words (the response's `search`) */
  correction?: SearchCorrection | null;
  /** A spelling the index knows better, for words that found something */
  didYouMean?: string | null;
  /** The words searched */
  query?: string | null;
  /** Search these words instead */
  onSearch: (query: string) => void;
  /** What's being searched, for the wording: "jobs", "candidates", "companies" */
  noun?: string;
  className?: string;
}

/**
 * What a search did with the words, said once above the results:
 *  - nothing had them as typed, so a corrected spelling was searched
 *    ("Showing results for full stack developer");
 *  - nothing had every word, so these have some of them;
 *  - or, when the words found something, a spelling that would find more
 *    ("Did you mean: javascript?").
 * Nothing when the words were searched as typed and need no correction.
 */
export default function SearchCorrectionNotice({
  correction,
  didYouMean,
  query,
  onSearch,
  noun = 'results',
  className,
}: SearchCorrectionNoticeProps) {
  const typed = (correction?.originalQuery ?? query ?? '').trim();

  if (correction?.correctedQuery) {
    const corrected = correction.correctedQuery;
    return (
      <div
        role="status"
        className={cn(
          'flex flex-wrap items-center gap-x-1.5 gap-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-[var(--text-secondary)]',
          className,
        )}
      >
        <SpellCheck className="h-4 w-4 shrink-0 text-amber-600" aria-hidden />
        <span>
          No {noun} for <q className="font-medium text-[var(--text)]">{typed}</q>. Showing results
          for{' '}
        </span>
        <Tooltip content={`Search for "${corrected}"`} inline>
          <button
            type="button"
            onClick={() => onSearch(corrected)}
            className="text-primary font-semibold hover:underline"
          >
            {corrected}
          </button>
        </Tooltip>
        <span>instead.</span>
      </div>
    );
  }

  if (correction?.relaxed) {
    return (
      <div
        role="status"
        className={cn(
          'flex items-start gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-2 text-sm text-[var(--text-secondary)]',
          className,
        )}
      >
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden />
        <span>
          No {noun} have every word of <q className="font-medium text-[var(--text)]">{typed}</q>.
          These match some of them, closest first.
        </span>
      </div>
    );
  }

  const suggestion = didYouMean?.trim();
  if (suggestion && typed && suggestion.toLowerCase() !== typed.toLowerCase()) {
    return (
      <div className={cn('flex flex-wrap items-center gap-x-2 gap-y-1 text-sm', className)}>
        <SpellCheck className="h-4 w-4 shrink-0 text-[var(--warning)]" aria-hidden />
        <span className="text-[var(--text-secondary)]">Did you mean:</span>
        <Tooltip content={`Search for "${suggestion}" instead`} inline>
          <button
            type="button"
            onClick={() => onSearch(suggestion)}
            className="text-primary cursor-pointer font-semibold hover:underline"
          >
            {suggestion}
          </button>
        </Tooltip>
        <span className="text-[var(--text-secondary)]">?</span>
      </div>
    );
  }

  return null;
}
