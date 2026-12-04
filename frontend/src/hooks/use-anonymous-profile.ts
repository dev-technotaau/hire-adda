'use client';

import { useQuery } from '@tanstack/react-query';
import { QUERY_KEYS } from '@/constants/config';
import { useAuth } from '@/hooks/use-auth';
import { candidateService } from '@/services/candidate.service';

/**
 * The signed-in candidate's anonymous profile (STAGE-FEATURES EP4) and their
 * career stage, for a holder's Premium features: each stage's own ones, and
 * the anonymous profile only where Settings has its switch (`showSwitch`, the
 * server's rule). The menus have their own answer (use-candidate-menu.ts).
 *
 * One cached answer, shared with Settings, the requests page and the job
 * pages. Its key is under the profile's, so saving the profile (a new career
 * stage) refreshes it. Nothing is asked for anyone but a candidate.
 */
export function useAnonymousProfile(enabled = true) {
  const { user, isAuthenticated } = useAuth();
  return useQuery({
    queryKey: QUERY_KEYS.CANDIDATES.ANONYMOUS,
    queryFn: () => candidateService.getAnonymous(),
    enabled: enabled && isAuthenticated && user?.role === 'CANDIDATE',
    staleTime: 5 * 60_000,
    retry: false,
  });
}
