'use client';

import { ArrowRight, Check, CircleDashed, HelpCircle, X, type LucideIcon } from 'lucide-react';
import { matchTone } from '@/components/matching/MatchBadge';
import { matchLabelFor } from '@/lib/match-links';
import { cn } from '@/lib/utils';
import type { CheckGroup, CheckStatus, RequirementCheck } from '@/types/match';

/**
 * A job's requirements checked against a profile (20 Nov 2026): the
 * candidate's match coach and the employer's applicant breakdown draw them
 * the same way, each in its own words (the backend writes the details).
 */

export const STATUS_LOOK: Record<CheckStatus, { icon: LucideIcon; tone: string; label: string }> = {
  met: { icon: Check, tone: 'text-[var(--success-dark)]', label: 'Met' },
  partly: { icon: CircleDashed, tone: 'text-[var(--warning-dark)]', label: 'Partly met' },
  missing: { icon: X, tone: 'text-[var(--error)]', label: 'Missing' },
  unknown: { icon: HelpCircle, tone: 'text-[var(--text-muted)]', label: 'Unknown' },
};

export const GROUP_LABEL: Record<CheckGroup, string> = {
  role: 'Role',
  skills: 'Skills asked',
  niceSkills: 'Nice to have',
  experience: 'Experience',
  location: 'Location',
  pay: 'Pay',
  jobType: 'Job type',
  workMode: 'Work mode',
  education: 'Education',
  field: 'Field',
  notice: 'Joining',
  shift: 'Shift',
  licence: 'Licence',
  languages: 'Languages',
};

/** A requirement as a chip (skills). */
export function CheckChip({ check }: { check: RequirementCheck }) {
  const look = STATUS_LOOK[check.status];
  const Icon = look.icon;
  return (
    <li className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] px-2 py-0.5 text-xs text-[var(--text-secondary)]">
      <Icon className={cn('h-3 w-3 shrink-0', look.tone)} aria-label={look.label} />
      <span>{check.label}</span>
      {check.status !== 'met' && check.detail && (
        <span className="text-[var(--text-muted)]">· {check.detail}</span>
      )}
    </li>
  );
}

/** A requirement as a row (everything but skills). */
export function CheckRow({ check }: { check: RequirementCheck }) {
  const look = STATUS_LOOK[check.status];
  const Icon = look.icon;
  return (
    <li className="flex items-start gap-2 text-xs">
      <Icon className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', look.tone)} aria-label={look.label} />
      <span className="w-16 shrink-0 text-[var(--text-muted)] sm:w-20">
        {GROUP_LABEL[check.group]}
      </span>
      <span className="min-w-0 flex-1">
        <span className="font-medium text-[var(--text)]">{check.label}</span>
        {check.detail && <span className="text-[var(--text-muted)]"> · {check.detail}</span>}
      </span>
    </li>
  );
}

/** "62% → 78%": a score before and after a change, with the word for each. */
export function Lift({ from, to }: { from: number; to: number }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold">
      <span className={cn('rounded-full px-1.5 py-0.5', matchTone(matchLabelFor(from)))}>
        {from}%
      </span>
      <ArrowRight className="h-3 w-3 text-[var(--text-muted)]" aria-hidden />
      <span className={cn('rounded-full px-1.5 py-0.5', matchTone(matchLabelFor(to)))}>{to}%</span>
    </span>
  );
}

/** Every requirement: the rows, then the skills asked and the nice-to-haves as chips. */
export function RequirementChecklist({
  checklist,
  title = 'What this job asks',
}: {
  checklist: RequirementCheck[];
  title?: string;
}) {
  const skills = checklist.filter((c) => c.group === 'skills');
  const nice = checklist.filter((c) => c.group === 'niceSkills');
  const rows = checklist.filter((c) => c.group !== 'skills' && c.group !== 'niceSkills');
  return (
    <div>
      <p className="mb-1.5 text-xs font-semibold text-[var(--text-secondary)]">{title}</p>
      <ul className="space-y-1.5">
        {rows.map((check) => (
          <CheckRow key={`${check.group}:${check.label}`} check={check} />
        ))}
      </ul>
      {skills.length > 0 && (
        <div className="mt-2">
          <p className="mb-1 text-xs text-[var(--text-muted)]">{GROUP_LABEL.skills}</p>
          <ul className="flex flex-wrap gap-1.5">
            {skills.map((check) => (
              <CheckChip key={check.label} check={check} />
            ))}
          </ul>
        </div>
      )}
      {nice.length > 0 && (
        <div className="mt-2">
          <p className="mb-1 text-xs text-[var(--text-muted)]">{GROUP_LABEL.niceSkills}</p>
          <ul className="flex flex-wrap gap-1.5">
            {nice.map((check) => (
              <CheckChip key={check.label} check={check} />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
