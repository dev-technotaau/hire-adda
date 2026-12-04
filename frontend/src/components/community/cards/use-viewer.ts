'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { featuredPlan } from '@/components/job-search/CandidatePremiumCard';
import { QUERY_KEYS } from '@/constants/config';
import { useEntitlements } from '@/hooks/use-entitlements';
import { usePlans } from '@/hooks/use-plans';
import { careerStage } from '@/lib/career-stage';
import { GUEST, PREMIUM, type Viewer } from '@/lib/community/cards';
import { candidateService } from '@/services/candidate.service';
import { useAuthStore } from '@/store/auth.store';
import type { Plan } from '@/types/billing';

/**
 * Who the feed's cards are for, and the Premium plan on sale. Null until the
 * browser knows who's signed in: pages made on the server never do, so they
 * have no cards. Anything about someone that isn't known yet, or can't be
 * read, keeps its card hidden.
 */
export function useViewer(): { viewer: Viewer; plan: Plan | null } | null {
  const known = useAuthStore((s) => s.isHydrated);
  const signedIn = useAuthStore((s) => s.isAuthenticated);
  const checking = useAuthStore((s) => s.isLoading);
  const role = useAuthStore((s) => s.user?.role);
  const { snapshot } = useEntitlements();
  const { data: plans } = usePlans({ category: 'CANDIDATE_PREMIUM' });
  const plan = useMemo(() => featuredPlan(plans), [plans]);

  const ask = signedIn && !checking && role === 'CANDIDATE';
  const profile = useQuery({
    queryKey: QUERY_KEYS.CANDIDATES.PROFILE,
    queryFn: () => candidateService.getProfile(),
    staleTime: 5 * 60_000,
    enabled: ask,
  });
  const found = profile.data?.data;
  const stage = found ? careerStage(found).stage : null;
  const anonymous = useQuery({
    queryKey: QUERY_KEYS.CANDIDATES.ANONYMOUS,
    queryFn: () => candidateService.getAnonymous(),
    staleTime: 60_000,
    enabled: ask && stage === 'EXPERIENCED',
  });

  if (!known || (signedIn && !role)) return null;
  if (!signedIn) return { viewer: GUEST, plan };
  if (role !== 'CANDIDATE') {
    return { viewer: { ...GUEST, kind: role === 'EMPLOYER' ? 'employer' : 'staff' }, plan };
  }
  const { data: state } = anonymous;
  return {
    viewer: {
      kind: 'candidate',
      stage: snapshot ? stage : null,
      has: {
        // Until their plan is known, they aren't offered it
        itself: !snapshot || Boolean(snapshot.features[PREMIUM.itself]),
        interviewQuestions: Boolean(snapshot?.features[PREMIUM.interviewQuestions]),
        anonymousProfile: Boolean(snapshot?.features[PREMIUM.anonymousProfile]),
      },
      canBeAnonymous: state ? state.available && state.experienced && !state.on : false,
    },
    plan,
  };
}
