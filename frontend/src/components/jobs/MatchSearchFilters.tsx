'use client';

import { Crown, Footprints, ShieldCheck, Target } from 'lucide-react';
import Tooltip from '@/components/ui/Tooltip';
import { useUpgradeModal } from '@/components/billing/UpgradeModal';
import { FEATURE_KEYS } from '@/types/entitlement';
import { cn } from '@/lib/utils';

/** The lowest match a search may ask for. */
const MIN_MATCH = ['60', '70', '80'];

export interface MatchSearchValues {
  minMatch?: string;
  qualifyOnly?: string;
  oneStep?: string;
}

/**
 * Candidate Premium's match filters on the job search (20 Nov 2026): the
 * lowest match, only jobs they qualify for, jobs one profile step from a
 * good match. "One step away" stands alone (those jobs are under 60%).
 * Without Premium the filters show and offer the plan.
 */
export default function MatchSearchFilters({
  premium,
  values,
  onChange,
  window,
  className,
}: {
  premium: boolean;
  values: MatchSearchValues;
  onChange: (next: MatchSearchValues) => void;
  /** How many of the search's results the filters read, when they ran */
  window?: { window: number; searched: number } | null;
  className?: string;
}) {
  const upgrade = useUpgradeModal();
  const guard = (then: () => void) => () => {
    if (!premium) {
      upgrade.open({ feature: FEATURE_KEYS.CANDIDATE_SEARCH_FILTERS });
      return;
    }
    then();
  };
  const chip = (on: boolean) =>
    cn(
      'inline-flex cursor-pointer items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
      on
        ? 'border-primary bg-primary text-white'
        : 'hover:border-primary/40 border-[var(--border)] bg-white text-[var(--text-secondary)]',
    );
  const qualify = values.qualifyOnly === 'true';
  const oneStep = values.oneStep === 'true';
  const active = Boolean(values.minMatch || qualify || oneStep);

  return (
    <div className={cn('flex flex-wrap items-center gap-2', className)}>
      <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-muted)]">
        {premium ? (
          <Target className="h-3.5 w-3.5" aria-hidden />
        ) : (
          <Crown className="text-primary h-3.5 w-3.5" aria-hidden />
        )}
        Match:
      </span>
      {MIN_MATCH.map((value) => (
        <button
          key={value}
          type="button"
          aria-pressed={values.minMatch === value}
          onClick={guard(() =>
            onChange({
              minMatch: values.minMatch === value ? undefined : value,
              qualifyOnly: values.qualifyOnly,
            }),
          )}
          className={chip(values.minMatch === value)}
        >
          {value}%+
        </button>
      ))}
      <Tooltip content="Good matches nothing rules out: the experience asked, most of the skills, the licence if one is needed">
        <button
          type="button"
          aria-pressed={qualify}
          onClick={guard(() =>
            onChange({ minMatch: values.minMatch, qualifyOnly: qualify ? undefined : 'true' }),
          )}
          className={chip(qualify)}
        >
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> Jobs I qualify for
        </button>
      </Tooltip>
      <Tooltip content="Jobs one change to your profile (if it's true) would make a good match">
        <button
          type="button"
          aria-pressed={oneStep}
          onClick={guard(() => onChange(oneStep ? {} : { oneStep: 'true' }))}
          className={chip(oneStep)}
        >
          <Footprints className="h-3.5 w-3.5" aria-hidden /> One step away
        </button>
      </Tooltip>
      {active && window && (
        <span className="text-xs text-[var(--text-muted)]">
          From the top {Math.min(window.window, window.searched).toLocaleString('en-IN')} results
        </span>
      )}
      {upgrade.modal}
    </div>
  );
}
