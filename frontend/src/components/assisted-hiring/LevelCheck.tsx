'use client';

import {
  LEVEL_LABEL,
  LEVEL_PHRASE,
  ctcBandLabel,
  levelMismatch,
  type AssistedHiringLevel,
  type CtcBandKey,
} from '@/constants/assisted-hiring-roles';
import { cn } from '@/lib/utils';

/**
 * "Please check the level and salary" (30 Nov 2026): for a role whose level
 * and CTC band rarely go together (levelMismatch), on the quote form, the
 * quote staff read and the team's forms. It also decides how many candidates
 * the role gets, so a wrong level matters.
 *
 * Only a note: nothing is blocked, since pay differs so much by company.
 * Where the level can be changed, one tap sets the one the band suggests.
 */
export default function LevelCheck({
  level,
  ctcBand,
  onUse,
  className,
}: {
  level: AssistedHiringLevel | '' | null | undefined;
  ctcBand: CtcBandKey | '' | null | undefined;
  /** Set the level the band suggests (left out where it can't be changed) */
  onUse?: (level: AssistedHiringLevel) => void;
  className?: string;
}) {
  const suggested = levelMismatch(level, ctcBand);
  if (!suggested || !level) return null;
  return (
    <div
      role={onUse ? 'status' : undefined}
      className={cn(
        'rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900',
        className,
      )}
    >
      <strong className="font-semibold">Please check the level and salary.</strong>{' '}
      {ctcBandLabel(ctcBand)} a year is unusual for {LEVEL_PHRASE[level]}.
      {onUse && (
        <>
          {' '}
          If it&apos;s right, leave it as it is, or{' '}
          <button
            type="button"
            onClick={() => onUse(suggested)}
            className="font-semibold underline underline-offset-2"
          >
            change the level to {LEVEL_LABEL[suggested]}
          </button>
          .
        </>
      )}
    </div>
  );
}
