'use client';

import PremiumTeaser from '@/components/matching/PremiumTeaser';
import { FEATURE_KEYS } from '@/types/entitlement';

/**
 * An employer plan's matching feature, for an employer without it (20 Nov
 * 2026): what it does and the plan that has it. Standard has the breakdown,
 * the job coach and hiring priorities; Premium adds close fits, instant
 * alerts and the comparison; the CV plans have the search's tools.
 */
const PLAN_OF: Record<string, { cta: string; tooltip: string }> = {
  [FEATURE_KEYS.APPLICANT_BREAKDOWN]: {
    cta: 'Unlock with Standard',
    tooltip: 'See the Standard job plan',
  },
  [FEATURE_KEYS.JOB_COACH]: { cta: 'Unlock with Standard', tooltip: 'See the Standard job plan' },
  [FEATURE_KEYS.HIRING_PRIORITIES]: {
    cta: 'Unlock with Standard',
    tooltip: 'See the Standard job plan',
  },
  [FEATURE_KEYS.CLOSE_FITS]: { cta: 'Unlock with Premium', tooltip: 'See the Premium job plan' },
  [FEATURE_KEYS.STRONG_MATCH_ALERTS]: {
    cta: 'Unlock with Premium',
    tooltip: 'See the Premium job plan',
  },
  [FEATURE_KEYS.JOB_BENCHMARK]: { cta: 'Unlock with Premium', tooltip: 'See the Premium job plan' },
  [FEATURE_KEYS.FIT_SEARCH_ALERTS]: { cta: 'Unlock with CV Pro', tooltip: 'See CV Pro' },
  [FEATURE_KEYS.ADVANCED_FILTERS]: { cta: 'Unlock with CV Pro', tooltip: 'See CV Pro' },
};

export default function EmployerPlanTeaser({
  feature,
  title,
  text,
  className,
}: {
  feature: string;
  title: string;
  text: string;
  className?: string;
}) {
  const plan = PLAN_OF[feature] ?? { cta: 'See the plans', tooltip: 'See the job plans' };
  return (
    <PremiumTeaser
      feature={feature}
      title={title}
      text={text}
      className={className}
      cta={plan.cta}
      tooltip={plan.tooltip}
    />
  );
}
