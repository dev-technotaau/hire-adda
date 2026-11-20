'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { recommendationService } from '@/services/recommendation.service';
import { QUERY_KEYS } from '@/constants/config';
import { useAuthStore } from '@/store/auth.store';
import type { CompanyFit, MatchSummary } from '@/types/match';

export function useRecommendedJobs() {
  return useQuery({
    queryKey: QUERY_KEYS.RECOMMENDATIONS.JOBS,
    queryFn: () => recommendationService.getRecommendedJobs(),
    staleTime: 10 * 60 * 1000, // 10 minutes
  });
}

export function useRecommendedCandidates(jobId: string) {
  return useQuery({
    queryKey: QUERY_KEYS.RECOMMENDATIONS.CANDIDATES(jobId),
    queryFn: () => recommendationService.getRecommendedCandidates(jobId),
    enabled: !!jobId,
    staleTime: 10 * 60 * 1000,
  });
}

/** Signed in as a candidate (the match overlays are theirs only). */
export function useIsCandidate(): boolean {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const role = useAuthStore((s) => s.user?.role);
  return isAuthenticated && role === 'CANDIDATE';
}

const NO_MATCHES: ReadonlyMap<string, MatchSummary> = new Map();
const NO_FITS: ReadonlyMap<string, CompanyFit> = new Map();

/** A page's ids as a query's key: each once, the first 60, in one order. */
function idsKey(ids: ReadonlyArray<string | null | undefined>): string[] {
  return [...new Set(ids.filter((id): id is string => Boolean(id)))].slice(0, 60).sort();
}

/**
 * A signed-in candidate's match on the jobs a page lists, by job id (20 Nov
 * 2026): their badges on pages that are the same for everyone (the public
 * jobs listing, a company's jobs tab). Empty for anyone else, and until the
 * matches arrive.
 */
export function useJobMatches(
  ids: ReadonlyArray<string | null | undefined>,
): ReadonlyMap<string, MatchSummary> {
  const isCandidate = useIsCandidate();
  const key = idsKey(ids);
  const { data } = useQuery({
    queryKey: QUERY_KEYS.RECOMMENDATIONS.JOBS_MATCH(key),
    queryFn: () => recommendationService.matchJobs(key),
    enabled: isCandidate && key.length > 0,
    staleTime: 2 * 60 * 1000,
  });
  return useMemo(() => (data ? new Map(Object.entries(data)) : NO_MATCHES), [data]);
}

/**
 * How the open jobs of the companies a page lists fit a signed-in candidate,
 * by company id: only companies with a job that fits well. Empty for anyone
 * else, and until the fits arrive.
 */
export function useCompanyFits(
  ids: ReadonlyArray<string | null | undefined>,
  { enabled = true }: { enabled?: boolean } = {},
): ReadonlyMap<string, CompanyFit> {
  const isCandidate = useIsCandidate();
  const key = idsKey(ids);
  const { data } = useQuery({
    queryKey: QUERY_KEYS.RECOMMENDATIONS.COMPANIES_FIT(key),
    queryFn: () => recommendationService.companyFits(key),
    enabled: enabled && isCandidate && key.length > 0,
    staleTime: 2 * 60 * 1000,
  });
  return useMemo(() => (data ? new Map(Object.entries(data)) : NO_FITS), [data]);
}
