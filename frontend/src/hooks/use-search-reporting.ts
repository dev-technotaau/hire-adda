'use client';

import { useCallback, useEffect, useMemo, useRef } from 'react';
import {
  reportResultOpened,
  reportSearchShown,
  resultOpenHandlers,
  searchIdFor,
  searchKeyOf,
  type SearchSurface,
} from '@/lib/search-analytics';

interface ShownSearch {
  /** The results on screen are this search's (not a placeholder or loading) */
  ready: boolean;
  page: number;
  pageSize: number;
  total: number;
  query?: string | null;
  location?: string | null;
  correctedQuery?: string | null;
  relaxed?: boolean;
  personalized?: boolean;
}

/**
 * Search insights for a search page (lib/search-analytics.ts): reports each
 * page of results once, and returns the handlers that report a result
 * opened, for the element wrapping it (`{...openHandlers(id, index)}`).
 * `index` is its place on this page, from 0; earlier pages are counted in.
 */
export function useSearchReporting(
  surface: SearchSurface,
  filters: Record<string, unknown>,
  shown: ShownSearch,
) {
  const key = useMemo(() => searchKeyOf(filters), [filters]);
  const held = useRef<{ key: string; id: string } | null>(null);
  const idFor = useCallback(() => {
    if (!held.current || held.current.key !== key) {
      held.current = { key, id: searchIdFor(surface, key) };
    }
    return held.current.id;
  }, [surface, key]);

  const { ready, page, pageSize, total, query, location, correctedQuery, relaxed, personalized } =
    shown;
  useEffect(() => {
    if (!ready) return;
    reportSearchShown({
      surface,
      searchId: idFor(),
      query,
      location,
      resultCount: total,
      page,
      correctedQuery,
      relaxed,
      personalized,
    });
  }, [ready, surface, idFor, query, location, total, page, correctedQuery, relaxed, personalized]);

  return useCallback(
    (resultId: string, index: number) =>
      resultOpenHandlers(() =>
        reportResultOpened({
          surface,
          searchId: idFor(),
          resultId,
          position: (Math.max(1, page) - 1) * pageSize + index + 1,
          page,
        }),
      ),
    [surface, idFor, page, pageSize],
  );
}
