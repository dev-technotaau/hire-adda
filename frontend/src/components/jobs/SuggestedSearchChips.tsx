'use client';

/**
 * "Searches for you" (20 Nov 2026): searches built from a signed-in
 * candidate's profile (the roles they want, where they want them, remote
 * when they want that) and their recent searches (backend matching/engine.ts
 * suggestedSearches). A chip runs its search on the page. Nothing for anyone
 * else, or while there's nothing to offer.
 */

import { useQuery } from '@tanstack/react-query';
import { History, Target } from 'lucide-react';
import { recommendationService } from '@/services/recommendation.service';
import { useIsCandidate } from '@/hooks/use-recommendations';
import { QUERY_KEYS } from '@/constants/config';
import { cn } from '@/lib/utils';
import type { SuggestedSearch } from '@/types/match';

interface Props {
  onPick: (search: SuggestedSearch) => void;
  className?: string;
}

export default function SuggestedSearchChips({ onPick, className }: Props) {
  const isCandidate = useIsCandidate();
  const { data } = useQuery({
    queryKey: QUERY_KEYS.RECOMMENDATIONS.SEARCHES,
    queryFn: () => recommendationService.suggestedSearches(),
    enabled: isCandidate,
    staleTime: 5 * 60 * 1000,
  });
  const items = data ?? [];
  if (!isCandidate || !items.length) return null;

  return (
    <div className={cn('flex flex-wrap items-center gap-2', className)}>
      <span className="text-xs font-medium text-[var(--text-muted)]">Searches for you:</span>
      {items.map((search) => {
        const where = search.location ?? (search.remote ? 'Remote' : null);
        return (
          <button
            key={`${search.q}|${search.location ?? ''}|${search.remote ? 1 : 0}`}
            type="button"
            onClick={() => onPick(search)}
            className="hover:border-primary/40 hover:text-primary inline-flex max-w-full items-center gap-1 rounded-full border border-[var(--border)] bg-white px-3 py-1 text-xs text-[var(--text-secondary)] transition-colors"
          >
            {search.kind === 'recent' ? (
              <History className="h-3 w-3 shrink-0" aria-label="Recent search" />
            ) : (
              <Target className="h-3 w-3 shrink-0" aria-label="From your profile" />
            )}
            <span className="truncate">{search.q}</span>
            {where && <span className="shrink-0 text-[var(--text-muted)]">· {where}</span>}
          </button>
        );
      })}
    </div>
  );
}
