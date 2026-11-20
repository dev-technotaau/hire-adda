'use client';

import { Crown, Footprints, ListChecks, ListOrdered, Target } from 'lucide-react';
import Select from '@/components/ui/Select';
import Tooltip from '@/components/ui/Tooltip';
import { useUpgradeModal } from '@/components/billing/UpgradeModal';
import { useEntitlements } from '@/hooks/use-entitlements';
import { FEATURE_KEYS } from '@/types/entitlement';
import { cn } from '@/lib/utils';

const MIN_MATCH_OPTIONS = [
  { value: '', label: 'Any match' },
  { value: '50', label: '50% match and up' },
  { value: '60', label: '60% match and up' },
  { value: '70', label: '70% match and up' },
  { value: '80', label: '80% match and up' },
];

/** A tool as a toggle chip, with a crown when the plan doesn't have it. */
function ToolChip({
  on,
  locked,
  disabled,
  icon: Icon,
  label,
  hint,
  onClick,
}: {
  on: boolean;
  locked: boolean;
  disabled: boolean;
  icon: typeof Target;
  label: string;
  hint: string;
  onClick: () => void;
}) {
  return (
    <Tooltip content={hint}>
      <button
        type="button"
        aria-pressed={on}
        disabled={disabled}
        onClick={onClick}
        className={cn(
          'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
          on
            ? 'border-primary bg-primary/10 text-primary'
            : 'hover:border-primary/40 border-[var(--border)] text-[var(--text-secondary)]',
        )}
      >
        <Icon className="h-3.5 w-3.5" aria-hidden />
        {label}
        {locked && <Crown className="text-primary h-3 w-3" aria-label="On a higher plan" />}
      </button>
    </Tooltip>
  );
}

/**
 * The CV search's match tools (the employer plans, 20 Nov 2026): the lowest
 * match to keep (every CV plan), people who list every must-have skill of
 * the picked job (Advanced Filters: CV Pro, Enterprise), and close fits for
 * it (feature.close_fits). The last two need a job picked in "Best fit for".
 * They read the first results for the words; the search says how many.
 */
export default function CandidateMatchTools({
  minMatch,
  mustHaves,
  closeFits,
  jobPicked,
  keptFrom,
  hiringPriorities,
  onChange,
}: {
  minMatch?: string;
  mustHaves?: string;
  closeFits?: string;
  /** A job is picked in "Best fit for" */
  jobPicked: boolean;
  /** The tools kept results from the first this many (the search's answer) */
  keptFrom?: number;
  /** The picked job's hiring priorities, in use */
  hiringPriorities?: string[];
  onChange: (key: 'minMatch' | 'mustHaves' | 'closeFits', value: string | undefined) => void;
}) {
  const upgrade = useUpgradeModal();
  const { hasFeature } = useEntitlements();
  const advanced =
    hasFeature(FEATURE_KEYS.ADVANCED_FILTERS) || hasFeature('feature.search_unlimited');
  const closeFitsPlan = hasFeature(FEATURE_KEYS.CLOSE_FITS);

  const toggle = (key: 'mustHaves' | 'closeFits', allowed: boolean, feature: string) => {
    if (!allowed) {
      upgrade.open({ feature });
      return;
    }
    const current = key === 'mustHaves' ? mustHaves : closeFits;
    onChange(key, current === 'true' ? undefined : 'true');
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="w-full sm:w-48">
        <Select
          size="sm"
          options={MIN_MATCH_OPTIONS}
          value={minMatch ?? ''}
          onChange={(v) => onChange('minMatch', v || undefined)}
        />
      </div>
      <ToolChip
        on={mustHaves === 'true'}
        locked={!advanced}
        disabled={advanced && !jobPicked}
        icon={ListChecks}
        label="Every must-have"
        hint={
          jobPicked
            ? 'Only people who list every must-have skill of the job'
            : 'Pick a job in "Best fit for" to use this'
        }
        onClick={() => toggle('mustHaves', advanced, FEATURE_KEYS.ADVANCED_FILTERS)}
      />
      <ToolChip
        on={closeFits === 'true'}
        locked={!closeFitsPlan}
        disabled={closeFitsPlan && !jobPicked}
        icon={Footprints}
        label="Close fits"
        hint={
          jobPicked
            ? 'People one change to the job from a good match, with that change'
            : 'Pick a job in "Best fit for" to use this'
        }
        onClick={() => toggle('closeFits', closeFitsPlan, FEATURE_KEYS.CLOSE_FITS)}
      />
      {/* Said in words, not only in a tooltip: touch screens never hover */}
      {!jobPicked && (advanced || closeFitsPlan) && (
        <span className="text-xs text-[var(--text-muted)]">
          Pick a job in “Best fit for” to use Every must-have and Close fits
        </span>
      )}
      {hiringPriorities && hiringPriorities.length > 0 && (
        <span className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)]">
          <ListOrdered className="h-3.5 w-3.5" aria-hidden /> Ordered by the job’s priorities
        </span>
      )}
      {keptFrom && (
        <span className="text-xs text-[var(--text-muted)]">
          Kept from the {keptFrom} best results for your search
        </span>
      )}
      {upgrade.modal}
    </div>
  );
}
