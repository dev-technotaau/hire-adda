'use client';

/**
 * The signed-in candidate as job cards compare jobs with them (27 Nov 2026;
 * STAGE-FEATURES E1, F1, EP1): years, stage, current pay, and whether they
 * hold the career toolkit (pay against their current CTC). Their profile is
 * the cached one the pages already load.
 */

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { QUERY_KEYS } from '@/constants/config';
import { useEntitlements } from '@/hooks/use-entitlements';
import { careerStage } from '@/lib/career-stage';
import { candidateService } from '@/services/candidate.service';
import type { StageCandidate } from './StageFitNote';

/** The signed-in candidate as the job cards compare jobs with (their profile is cached). */
export function useStageCandidate(enabled = true): StageCandidate | null {
  const { hasFeature } = useEntitlements();
  const { data } = useQuery({
    queryKey: QUERY_KEYS.CANDIDATES.PROFILE,
    queryFn: () => candidateService.getProfile(),
    staleTime: 5 * 60 * 1000,
    enabled,
  });
  const comparePay = hasFeature('feature.candidate_career_toolkit');
  return useMemo<StageCandidate | null>(() => {
    const p = data?.data;
    if (!p) return null;
    const view = careerStage(p);
    const fresher = view.stage === 'FRESHER';
    const years =
      p.experienceYears && p.experienceYears > 0
        ? p.experienceYears
        : p.totalExperienceMonths
          ? p.totalExperienceMonths / 12
          : 0;
    const inr = (p.salaryCurrency || 'INR').toUpperCase() === 'INR';
    const current = p.currSalary != null ? Number(p.currSalary) : null;
    return {
      years: fresher ? 0 : years,
      fresher,
      currentPay: !fresher && inr && current && current > 0 ? current : null,
      comparePay,
    };
  }, [data, comparePay]);
}
