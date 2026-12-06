'use client';

import { useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { searchService } from '@/services/search.service';
import { useAuthStore } from '@/store/auth.store';
import type { PlaceLevel, PlaceScope } from '@/types/search';

const KEYS = {
  AUTOCOMPLETE: (q: string, type: string) => ['search', 'autocomplete', q, type],
  SUGGEST_SKILLS: (q: string) => ['search', 'suggest', 'skills', q],
  SUGGEST_LOCATIONS: (q: string) => ['search', 'suggest', 'locations', q],
  SUGGEST_PLACES: (q: string, scope: PlaceScope) => ['search', 'suggest', 'places', scope, q],
  PLACE_LABELS: (ids: string) => ['search', 'places', ids],
  SUGGEST_COMPANIES: (q: string) => ['search', 'suggest', 'companies', q],
  SUGGEST_TITLES: (q: string) => ['search', 'suggest', 'titles', q],
  DID_YOU_MEAN: (q: string, index: string) => ['search', 'did-you-mean', q, index],
  HISTORY: ['search', 'history'],
  POPULAR: ['search', 'popular'],
};

export function useAutocomplete(
  query: string,
  type: 'jobs' | 'candidates' | 'companies' | 'all' = 'all',
) {
  return useQuery({
    queryKey: KEYS.AUTOCOMPLETE(query, type),
    queryFn: () => searchService.autocomplete(query, type),
    enabled: query.length >= 2,
    staleTime: 30 * 1000,
    // The last suggestions stay while the next load (no flash of "Searching…"
    // on every letter); Enter still searches what's typed, not them
    placeholderData: (prev, prevQuery) =>
      prevQuery?.queryKey[3] === type && query.length >= 2 ? prev : undefined,
  });
}

export function useSuggestSkills(query: string) {
  return useQuery({
    queryKey: KEYS.SUGGEST_SKILLS(query),
    queryFn: () => searchService.suggestSkills(query),
    enabled: query.length >= 1,
    staleTime: 60 * 1000,
  });
}

export function useSuggestLocations(query: string) {
  return useQuery({
    queryKey: KEYS.SUGGEST_LOCATIONS(query),
    queryFn: () => searchService.suggestLocations(query),
    enabled: query.length >= 2,
    staleTime: 60 * 1000,
  });
}

/**
 * The place search's suggestions for what's typed (backend services/places),
 * counted in the search the box is for. The last answer stays while the next
 * loads, so the list doesn't flash empty on every letter.
 */
export function usePlaceSuggestions(query: string, scope: PlaceScope) {
  const q = query.trim();
  return useQuery({
    queryKey: KEYS.SUGGEST_PLACES(q, scope),
    queryFn: () => searchService.suggestPlaces(q, scope),
    enabled: q.length >= 1,
    staleTime: 60 * 1000,
    placeholderData: (prev) => (q.length >= 1 ? prev : undefined),
  });
}

/** The places a form's location field offers: real places, not Remote, Hybrid or a pincode */
const FORM_PLACE_LEVELS = new Set<PlaceLevel>([
  'state',
  'region',
  'district',
  'subdistrict',
  'city',
  'locality',
  'village',
  'area',
  'country',
]);

/**
 * Every place the place search knows that matches what's typed in a form's
 * location field, written as the form keeps it ("Pune, Maharashtra",
 * "Bagha Kusmar, Madhubani District, Bihar"): the "More places" the field
 * offers under the Places list staff approve, which it leaves as it is.
 * Villages and tehsils come once their whole name is typed. Nothing for
 * fewer than two letters, nor for India itself.
 */
export function useFormPlaces(query: string) {
  const q = query.trim();
  const asked = q.length >= 2 ? q : '';
  const { data, isFetching } = usePlaceSuggestions(asked, 'any');
  const places = useMemo(
    () =>
      asked
        ? (data?.data?.suggestions ?? [])
            .filter((s) => FORM_PLACE_LEVELS.has(s.level) && s.id !== 'in' && s.text)
            .map((s) => s.text)
        : [],
    [asked, data],
  );
  return { places, isLoading: Boolean(asked) && isFetching };
}

/** Picked places' names, for a location box opened from a link that names them by id */
export function usePlaceLabels(ids: readonly string[]) {
  const key = [...ids].sort().join('|');
  return useQuery({
    queryKey: KEYS.PLACE_LABELS(key),
    queryFn: () => searchService.placeLabels([...ids]),
    enabled: ids.length > 0,
    staleTime: 60 * 60 * 1000,
  });
}

export function useSuggestCompanies(query: string) {
  return useQuery({
    queryKey: KEYS.SUGGEST_COMPANIES(query),
    queryFn: () => searchService.suggestCompanies(query),
    enabled: query.length >= 2,
    staleTime: 60 * 1000,
  });
}

export function useSuggestJobTitles(query: string) {
  return useQuery({
    queryKey: KEYS.SUGGEST_TITLES(query),
    queryFn: () => searchService.suggestJobTitles(query),
    enabled: query.length >= 2,
    staleTime: 60 * 1000,
  });
}

export function useDidYouMean(query: string, index: 'jobs' | 'candidates' | 'companies' = 'jobs') {
  return useQuery({
    queryKey: KEYS.DID_YOU_MEAN(query, index),
    queryFn: () => searchService.didYouMean(query, index),
    enabled: query.length >= 3,
    staleTime: 60 * 1000,
  });
}

export function useSearchHistory() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const authLoading = useAuthStore((s) => s.isLoading);
  return useQuery({
    queryKey: KEYS.HISTORY,
    queryFn: () => searchService.getSearchHistory(10),
    // Wait until useAuth has verified the session — see
    // use-entitlements.ts for the gate rationale.
    enabled: isAuthenticated && !authLoading,
    staleTime: 5 * 60 * 1000,
  });
}

export function usePopularSearches() {
  return useQuery({
    queryKey: KEYS.POPULAR,
    queryFn: () => searchService.getPopularSearches(10),
    staleTime: 5 * 60 * 1000,
  });
}

export function useAddToSearchHistory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ query, type }: { query: string; type: 'job' | 'candidate' }) =>
      searchService.addToSearchHistory(query, type),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: KEYS.HISTORY });
    },
  });
}

export function useClearSearchHistory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => searchService.clearSearchHistory(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: KEYS.HISTORY });
    },
  });
}
