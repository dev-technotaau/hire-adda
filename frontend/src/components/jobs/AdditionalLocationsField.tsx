'use client';

import { Lock } from 'lucide-react';
import Button from '@/components/ui/Button';
import ServerAutoSuggest from '@/components/ui/ServerAutoSuggest';
import { extraLocationsProblem } from '@/lib/job-form';

interface AdditionalLocationsFieldProps {
  value: string[];
  onChange: (value: string[]) => void;
  /** The most additional locations this job may list (null: no limit) */
  maxExtra: number | null;
  /** Opens the upgrade offer for more locations */
  onUpgrade: () => void;
  placeholder?: string;
  /** Scroll anchor, for a problem the form opens this field for */
  id?: string;
}

/**
 * "Additional Locations" on the employer's job forms, within the plan's
 * locations (feature.job_locations: the Free plan lists a job in its main
 * location only). The backend refuses more (402 LOCATIONS_LIMIT_EXCEEDED,
 * services/job-credit.ts); an edit may keep the ones a job already lists, so
 * the edit form counts those in `maxExtra`. Adding stops at the limit, and
 * ones listed past it (a restored draft or template) can still be removed.
 */
export default function AdditionalLocationsField({
  value,
  onChange,
  maxExtra,
  onUpgrade,
  placeholder = 'e.g. Mumbai, Delhi NCR',
  id,
}: AdditionalLocationsFieldProps) {
  const upgradeLink = (
    <Button type="button" size="sm" variant="link" className="h-auto px-0" onClick={onUpgrade}>
      Upgrade to add more
    </Button>
  );

  // None allowed and none listed: say why, instead of an input that takes none
  if (maxExtra === 0 && value.length === 0) {
    return (
      <div id={id}>
        <p className="mb-1.5 text-sm font-medium text-[var(--text)]">Additional Locations</p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-dashed border-[var(--border)] px-3 py-2.5 text-sm text-[var(--text-secondary)]">
          <Lock className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            Your plan lists a job in one location, the one above.
          </span>
          {upgradeLink}
        </div>
      </div>
    );
  }

  const over = extraLocationsProblem(value.length, maxExtra);
  return (
    <div id={id}>
      <ServerAutoSuggest
        category="location"
        label="Additional Locations"
        placeholder={placeholder}
        multiple
        allowCreate
        value={value}
        onChange={(v) => onChange(v as string[])}
        maxSelections={maxExtra == null ? undefined : Math.max(maxExtra, value.length)}
        error={over ?? undefined}
        helperText={maxExtra != null ? `Your plan: up to ${maxExtra} for this job` : undefined}
      />
      {maxExtra != null && value.length >= maxExtra && upgradeLink}
    </div>
  );
}
