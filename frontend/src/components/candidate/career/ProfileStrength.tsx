'use client';

/**
 * How complete the profile is, version 2 (27 Nov 2026;
 * docs/candidate-career-stage/PLAN.md §5.3, §5.5): the essentials for the
 * candidate's career stage make the percentage (100% is reachable: it means
 * employers have what they need), and the extras are counted apart as
 * "Stand out". The dashboard and the profile page show it; the profile page
 * moves between its own sections (`onGo`), the dashboard links to them.
 *
 * Renders nothing for an older API (no `version`): the caller keeps its own.
 */

import Link from 'next/link';
import { CheckCircle2 } from 'lucide-react';
import ProgressBar from '@/components/ui/ProgressBar';
import Tooltip from '@/components/ui/Tooltip';
import { ROUTES } from '@/constants/routes';
import type { CompletenessItem, ProfileCompleteness, ProfileSectionKey } from '@/types/candidate';

/** A profile page link to an item: its section, and its field when it has one */
export function profileLinkFor(item: { section: ProfileSectionKey; focus?: string }): string {
  return `${ROUTES.CANDIDATE.PROFILE}?section=${item.section}${item.focus ? `&focus=${item.focus}` : ''}`;
}

function Chip({
  item,
  onGo,
}: {
  item: CompletenessItem;
  onGo?: (section: ProfileSectionKey, focus?: string) => void;
}) {
  const className =
    'border-primary/20 text-primary hover:bg-primary inline-flex cursor-pointer items-center gap-1 rounded-full border bg-white px-3 py-1 text-xs font-medium transition-colors hover:text-white';
  return (
    <Tooltip content={item.why}>
      {onGo ? (
        <button type="button" className={className} onClick={() => onGo(item.section, item.focus)}>
          + {item.label}
        </button>
      ) : (
        <Link href={profileLinkFor(item)} className={className}>
          + {item.label}
        </Link>
      )}
    </Tooltip>
  );
}

export default function ProfileStrength({
  completeness,
  onGo,
}: {
  completeness: ProfileCompleteness;
  /** On the profile page: open the section (and the field) in place */
  onGo?: (section: ProfileSectionKey, focus?: string) => void;
}) {
  if (completeness.version !== 2 || !completeness.essentials?.length) return null;
  const score = completeness.score;
  const missing = completeness.essentials.filter((e) => !e.done);
  const extras = completeness.extras;
  const nextExtra = extras?.items.find((e) => !e.done);
  const complete = missing.length === 0;

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-medium text-[var(--text)]">
          {complete ? (
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-[var(--success)]" aria-hidden="true" />
              Profile complete: employers have what they need
            </span>
          ) : (
            <>
              Profile {score}% complete ·{' '}
              <span className="text-[var(--text-secondary)]">
                {missing.length} essential{missing.length === 1 ? '' : 's'} to go
              </span>
            </>
          )}
        </p>
        {extras && extras.total > 0 && (
          <p className="text-xs text-[var(--text-muted)]">
            Stand out: {extras.done} of {extras.total} extras
          </p>
        )}
      </div>
      {!complete && (
        <ProgressBar
          value={score}
          color={score >= 80 ? 'success' : score >= 50 ? 'warning' : 'error'}
          size="sm"
          className="mt-2"
        />
      )}
      {(missing.length > 0 || nextExtra) && (
        <div className="mt-3 flex flex-wrap gap-2">
          {missing.map((item) => (
            <Chip key={item.key} item={item} onGo={onGo} />
          ))}
          {complete && nextExtra && <Chip item={nextExtra} onGo={onGo} />}
        </div>
      )}
    </div>
  );
}
