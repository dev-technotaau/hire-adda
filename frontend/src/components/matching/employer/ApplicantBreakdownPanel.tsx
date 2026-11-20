'use client';

import {
  CheckCircle2,
  Eye,
  Info,
  Lightbulb,
  Lock,
  ThumbsDown,
  ThumbsUp,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import MatchBadge from '@/components/matching/MatchBadge';
import { Lift, RequirementChecklist } from '@/components/matching/RequirementChecks';
import EmployerPlanTeaser from '@/components/matching/employer/EmployerPlanTeaser';
import { FEATURE_KEYS } from '@/types/entitlement';
import { cn } from '@/lib/utils';
import type { ApplicantBreakdown, BreakdownPreview, EmployerVerdictKind } from '@/types/match';

const VERDICT_LOOK: Record<EmployerVerdictKind, { box: string; icon: LucideIcon }> = {
  SHORTLIST: {
    box: 'border-[var(--success)]/30 bg-[var(--success-light)] text-[var(--success-dark)]',
    icon: CheckCircle2,
  },
  CONSIDER: { box: 'border-primary/30 bg-primary/5 text-primary', icon: Eye },
  STRETCH: {
    box: 'border-[var(--warning)]/30 bg-[var(--warning-light)] text-[var(--warning-dark)]',
    icon: Lightbulb,
  },
  NOT_A_FIT: {
    box: 'border-[var(--border)] bg-[var(--bg-tertiary)] text-[var(--text-secondary)]',
    icon: ThumbsDown,
  },
};

/**
 * "72% now · 64% when they applied": the match as the job and their profile
 * read now beside the one kept from their application (appliedMatchScore),
 * when the two differ (the job was edited, or they updated their profile).
 */
function ScoreChange({ now, applied }: { now: number; applied?: number | null }) {
  if (applied === null || applied === undefined || applied === now) return null;
  return (
    <p className="text-xs text-[var(--text-muted)]">
      {now}% now · {applied}% when they applied
    </p>
  );
}

/**
 * One person against one job, as the employer reads it (the employer job
 * plans, 20 Nov 2026; backend matching/employer-coach.ts): a verdict, what
 * holds the match down, what fits and what doesn't, every requirement
 * checked, and the one change to the job that would lift them most. Without
 * the plan: the match, its top reasons and main gap, and the way to it.
 */
export default function ApplicantBreakdownPanel({
  breakdown,
  preview,
  appliedScore,
  compact = false,
}: {
  breakdown?: ApplicantBreakdown;
  preview?: BreakdownPreview;
  /** The match stored when they applied (an application) */
  appliedScore?: number | null;
  /** A list row's expanded view: the checklist and teaser only */
  compact?: boolean;
}) {
  if (!breakdown && preview) {
    const { met, partly, missing } = preview.checks;
    const total = met + partly + missing;
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <MatchBadge score={preview.score} label={preview.label} withLabel />
          {total > 0 && (
            <span className="text-xs text-[var(--text-muted)]">
              Meets {met} of {total} requirements
              {partly ? ` · ${partly} close` : ''}
              {missing ? ` · ${missing} missing` : ''}
            </span>
          )}
        </div>
        <ScoreChange now={preview.score} applied={appliedScore} />
        {preview.reasons.length > 0 && (
          <ul className="space-y-1">
            {preview.reasons.map((reason) => (
              <li
                key={reason}
                className="flex items-start gap-1.5 text-xs text-[var(--text-secondary)]"
              >
                <ThumbsUp
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--success-dark)]"
                  aria-hidden
                />
                {reason}
              </li>
            ))}
          </ul>
        )}
        {preview.gap && (
          <p className="flex items-start gap-1.5 text-xs text-[var(--text-secondary)]">
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--warning-dark)]" aria-hidden />
            {preview.gap}
          </p>
        )}
        <EmployerPlanTeaser
          feature={FEATURE_KEYS.APPLICANT_BREAKDOWN}
          title="See every requirement and a verdict"
          text="Each requirement met, close or missing, what holds the match down, shortlist or not, and the one change to the job that would lift them most."
        />
      </div>
    );
  }
  if (!breakdown) return null;

  const verdict = VERDICT_LOOK[breakdown.verdict.kind];
  const VerdictIcon = verdict.icon;
  return (
    <div className="space-y-4">
      <div className={cn('flex flex-wrap items-start gap-3 rounded-xl border p-3', verdict.box)}>
        <VerdictIcon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
        <div className="min-w-0 flex-1 basis-40">
          <p className="text-sm font-semibold">{breakdown.verdict.title}</p>
          <p className="mt-0.5 text-xs opacity-90">{breakdown.verdict.detail}</p>
        </div>
        <MatchBadge score={breakdown.score} label={breakdown.label} size="sm" className="ml-auto" />
      </div>
      <ScoreChange now={breakdown.score} applied={appliedScore} />

      {breakdown.blockers.length > 0 && (
        <div>
          <p className="mb-1.5 text-xs font-semibold text-[var(--text-secondary)]">
            What holds the match down
          </p>
          <ul className="space-y-1">
            {breakdown.blockers.map((b) => (
              <li
                key={b.key}
                className="flex items-start gap-2 text-xs text-[var(--text-secondary)]"
              >
                <Lock
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--warning-dark)]"
                  aria-hidden
                />
                <span>{b.text}.</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!compact && (breakdown.strengths.length > 0 || breakdown.concerns.length > 0) && (
        <div className="grid gap-3 sm:grid-cols-2">
          {breakdown.strengths.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-semibold text-[var(--text-secondary)]">What fits</p>
              <ul className="space-y-1">
                {breakdown.strengths.map((s) => (
                  <li
                    key={s}
                    className="flex items-start gap-1.5 text-xs text-[var(--text-secondary)]"
                  >
                    <ThumbsUp
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--success-dark)]"
                      aria-hidden
                    />
                    {s}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {breakdown.concerns.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-semibold text-[var(--text-secondary)]">
                What doesn’t
              </p>
              <ul className="space-y-1">
                {breakdown.concerns.map((s) => (
                  <li
                    key={s}
                    className="flex items-start gap-1.5 text-xs text-[var(--text-secondary)]"
                  >
                    <ThumbsDown
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]"
                      aria-hidden
                    />
                    {s}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <RequirementChecklist checklist={breakdown.checklist} title="What your job asks" />

      {breakdown.oneChange && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-[var(--border)] p-2.5">
          <Wrench className="text-primary h-4 w-4 shrink-0" aria-hidden />
          <div className="min-w-0 flex-1 basis-40">
            <p className="text-sm font-medium text-[var(--text)]">
              One change to the job: {breakdown.oneChange.title}
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              {breakdown.oneChange.detail}. Only if it suits the role.
            </p>
          </div>
          <span className="ml-auto">
            <Lift from={breakdown.score} to={breakdown.oneChange.projected} />
          </span>
        </div>
      )}

      {breakdown.confidence < 0.5 && (
        <p className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
          <Info className="h-3.5 w-3.5" aria-hidden /> Their profile leaves parts of this unknown,
          so the match is a rough read.
        </p>
      )}
    </div>
  );
}
