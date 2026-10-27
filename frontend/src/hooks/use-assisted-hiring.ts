'use client';

import { useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/hooks/use-auth';
import { useEntitlements } from '@/hooks/use-entitlements';
import { useTeamContext } from '@/hooks/use-team-context';
import { assistedHiringService } from '@/services/assisted-hiring.service';

/** Every employer-side Assisted Hiring query starts with this (invalidate it after a change). */
export const ASSISTED_HIRING_KEY = ['employer', 'assisted-hiring'] as const;
export const ASSISTED_SUMMARY_KEY = [...ASSISTED_HIRING_KEY, 'summary'] as const;
export const ASSISTED_LIST_KEY = [...ASSISTED_HIRING_KEY, 'list'] as const;
export const assistedRequestKey = (id: string) => [...ASSISTED_HIRING_KEY, 'request', id] as const;

/** Hire Adda's team: the queue, its numbers and one request. */
export const SA_ASSISTED_KEY = ['super-admin', 'assisted-hiring'] as const;
export const SA_QUEUE_KEY = [...SA_ASSISTED_KEY, 'queue'] as const;
export const SA_STATS_KEY = [...SA_ASSISTED_KEY, 'stats'] as const;
export const saRequestKey = (id: string) => [...SA_ASSISTED_KEY, 'request', id] as const;

/**
 * The company's Assisted Hiring at a glance: whether it has any request, and
 * the one in progress. For the sidebar and the dashboard; asked for only by
 * someone who may work the company's hiring services (`services.manage`).
 */
export function useAssistedHiringSummary() {
  const { user, isAuthenticated } = useAuth();
  const team = useTeamContext();
  return useQuery({
    queryKey: ASSISTED_SUMMARY_KEY,
    queryFn: () => assistedHiringService.summary(),
    enabled:
      isAuthenticated &&
      user?.role === 'EMPLOYER' &&
      !team.isLoading &&
      team.can('services.manage'),
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/**
 * Entitlements as the navigation reads them: the plan's features, plus
 * Assisted Hiring for a company that has a request. The plan's validity can
 * end while the delivered profiles and the history stay the company's.
 */
export function useNavEntitlements() {
  const { hasFeature, isLoading } = useEntitlements();
  const assisted = useAssistedHiringSummary();
  const hasRequest = Boolean(assisted.data?.hasAny);
  const navHasFeature = useCallback(
    (key: string) => hasFeature(key) || (key === 'feature.assisted_hiring' && hasRequest),
    [hasFeature, hasRequest],
  );
  return { hasFeature: navHasFeature, isLoading };
}
