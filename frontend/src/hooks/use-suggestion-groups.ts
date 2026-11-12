'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { searchService } from '@/services/search.service';
import {
  setSuggestionGroups,
  subscribeSuggestionGroups,
  suggestionGroupsLoadedAt,
  suggestionGroupsVersion,
} from '@/lib/suggestion-groups';

/** Lists older than this are loaded again when a form opens. */
const STALE_MS = 10 * 60 * 1000;

let loading: Promise<void> | null = null;

function load(): void {
  if (loading || Date.now() - suggestionGroupsLoadedAt() < STALE_MS) return;
  loading = searchService
    .suggestionGroups()
    .then((res) => setSuggestionGroups(res.data?.groups ?? {}))
    // Until they load, each list is the code's own
    .catch(() => undefined)
    .finally(() => {
      loading = null;
    });
}

/**
 * The contextual suggestion lists as admins keep them (lib/suggestion-groups.ts):
 * loads them, and re-renders the calling form when they arrive, so the
 * constants' helpers (degreeSuggestionsFor, techStackSuggestionsFor…) read
 * the admins' version. Call it in every component that uses those helpers.
 */
export function useSuggestionGroups(): number {
  const version = useSyncExternalStore(subscribeSuggestionGroups, suggestionGroupsVersion, () => 0);
  useEffect(() => {
    load();
  }, []);
  return version;
}
