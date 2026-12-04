'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { QUERY_KEYS } from '@/constants/config';
import { cleanPreferredBenefits } from '@/lib/benefits-catalog';
import { candidateService } from '@/services/candidate.service';

/**
 * The signed-in candidate's own benefits (28 Nov 2026, D12): what job cards
 * and pages mark ("3 of your benefits"). Their profile is the cached one the
 * pages already load; `enabled` only for a signed-in candidate.
 */
export function usePreferredBenefits(enabled = true): string[] {
  const { data } = useQuery({
    queryKey: QUERY_KEYS.CANDIDATES.PROFILE,
    queryFn: () => candidateService.getProfile(),
    staleTime: 5 * 60 * 1000,
    enabled,
  });
  const saved = data?.data?.preferredBenefits;
  return useMemo(() => (enabled ? cleanPreferredBenefits(saved) : []), [enabled, saved]);
}
