'use client';

import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '@/store/auth.store';
import { useEntitlements } from '@/hooks/use-entitlements';
import { verificationService } from '@/services/verification.service';
import { QUERY_KEYS } from '@/constants/config';
import { CANDIDATE_BADGE_FEATURE, idCheckStateOf, type IdCheckState } from '@/lib/candidate-badge';

/**
 * The signed-in candidate's Verified badge (lib/candidate-badge.ts): the
 * plan's feature and an ID check that stands, both. Shares the verification
 * page's query, so a decision shows everywhere at once.
 */
export function useCandidateBadge(): {
  isCandidate: boolean;
  /** Their plan comes with the Verified badge */
  premium: boolean;
  idCheck: IdCheckState;
  /** The badge shows to employers now */
  showsBadge: boolean;
  /** On Premium, but the badge waits on the ID check */
  needsIdCheck: boolean;
  isLoading: boolean;
} {
  const user = useAuthStore((s) => s.user);
  const isCandidate = user?.role === 'CANDIDATE';
  const { hasFeature } = useEntitlements();
  const mine = useQuery({
    queryKey: QUERY_KEYS.VERIFICATIONS.MINE,
    queryFn: () => verificationService.getMyVerifications(),
    enabled: isCandidate,
    staleTime: 60_000,
  });
  const idCheck = idCheckStateOf(mine.data?.data ?? []);
  const premium = isCandidate && hasFeature(CANDIDATE_BADGE_FEATURE);
  const isLoading = isCandidate && mine.isLoading;
  return {
    isCandidate,
    premium,
    idCheck,
    showsBadge: premium && idCheck === 'verified',
    needsIdCheck: premium && !isLoading && idCheck !== 'verified',
    isLoading,
  };
}
