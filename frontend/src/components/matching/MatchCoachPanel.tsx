'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  ChevronDown,
  ClipboardCopy,
  Lightbulb,
  Lock,
  PenLine,
  Trophy,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import { showToast } from '@/components/ui/Toast';
import { Lift, RequirementChecklist } from '@/components/matching/RequirementChecks';
import { profileHref, standingText } from '@/lib/match-links';
import { cn } from '@/lib/utils';
import type { ApplicantStanding, CoachStep, MatchCoach, VerdictKind } from '@/types/match';

const VERDICT_LOOK: Record<VerdictKind, { box: string; icon: LucideIcon }> = {
  APPLY: {
    box: 'border-[var(--success)]/30 bg-[var(--success-light)] text-[var(--success-dark)]',
    icon: CheckCircle2,
  },
  APPLY_WITH_NOTE: { box: 'border-primary/30 bg-primary/5 text-primary', icon: PenLine },
  STRETCH: {
    box: 'border-[var(--warning)]/30 bg-[var(--warning-light)] text-[var(--warning-dark)]',
    icon: Lightbulb,
  },
  NOT_A_FIT: {
    box: 'border-[var(--border)] bg-[var(--bg-tertiary)] text-[var(--text-secondary)]',
    icon: XCircle,
  },
};

function StepRow({ step, score }: { step: CoachStep; score: number }) {
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-1 rounded-lg border border-[var(--border)] p-2.5">
      <div className="min-w-0 flex-1 basis-44">
        <p className="text-sm font-medium text-[var(--text)]">{step.title}</p>
        <p className="text-xs text-[var(--text-muted)]">{step.detail}</p>
      </div>
      {step.projected !== null && step.kind === 'profile' && (
        <Lift from={score} to={step.projected} />
      )}
      {step.kind === 'profile' ? (
        <Link
          href={profileHref(step.section, step.focus)}
          className="text-primary shrink-0 self-center text-xs font-medium hover:underline"
        >
          Update profile
        </Link>
      ) : (
        step.action && (
          <Link
            href={step.action.href}
            className="text-primary shrink-0 self-center text-xs font-medium hover:underline"
          >
            {step.action.label}
          </Link>
        )
      )}
    </li>
  );
}

/**
 * The match coach for one job (Candidate Premium, 20 Nov 2026; backend
 * matching/coach.ts): a verdict, where they stand among applicants, what
 * holds the match down, every requirement against their profile, the steps
 * that would raise it with the score each reaches, and an application note.
 */
export default function MatchCoachPanel({
  coach,
  standing,
  onUseNote,
}: {
  coach: MatchCoach;
  standing?: ApplicantStanding | null;
  /** The job takes applications here: put the note in the application */
  onUseNote?: (note: string) => void;
}) {
  const [showNote, setShowNote] = useState(false);
  const verdict = VERDICT_LOOK[coach.verdict.kind];
  const VerdictIcon = verdict.icon;
  const raise = coach.steps.filter((s) => s.kind === 'profile' && s.projected !== null);
  const toFill = coach.steps.filter((s) => s.kind === 'profile' && s.projected === null);
  const gaps = coach.steps.filter((s) => s.kind === 'gap');

  const copyNote = async () => {
    try {
      await navigator.clipboard.writeText(coach.note);
      showToast.success('Note copied');
    } catch {
      showToast.error('Couldn’t copy. Select the note and copy it instead.');
    }
  };

  return (
    <div className="space-y-4">
      {/* Should they apply? */}
      <div className={cn('flex items-start gap-3 rounded-xl border p-3', verdict.box)}>
        <VerdictIcon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
        <div className="min-w-0">
          <p className="text-sm font-semibold">{coach.verdict.title}</p>
          <p className="mt-0.5 text-xs opacity-90">{coach.verdict.detail}</p>
        </div>
      </div>

      {standing && (
        <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
          <Trophy className="h-3.5 w-3.5 text-[var(--warning-dark)]" aria-hidden />
          {standingText(standing)}
        </p>
      )}

      {coach.blockers.length > 0 && (
        <div>
          <p className="mb-1.5 text-xs font-semibold text-[var(--text-secondary)]">
            What holds your match down
          </p>
          <ul className="space-y-1">
            {coach.blockers.map((b) => (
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

      <RequirementChecklist checklist={coach.checklist} />

      {(raise.length > 0 || toFill.length > 0) && (
        <div>
          <p className="mb-1.5 text-xs font-semibold text-[var(--text-secondary)]">
            How to raise your match <span className="font-normal">(only what’s true)</span>
          </p>
          <ul className="space-y-1.5">
            {[...raise, ...toFill].map((step) => (
              <StepRow key={step.id} step={step} score={coach.score} />
            ))}
          </ul>
          {coach.bestCase !== null && raise.length > 1 && (
            <p className="mt-1.5 text-xs text-[var(--text-muted)]">
              With every step that’s true for you: up to{' '}
              <span className="font-semibold text-[var(--text)]">{coach.bestCase}%</span>.
            </p>
          )}
        </div>
      )}

      {gaps.length > 0 && (
        <div>
          <p className="mb-1.5 text-xs font-semibold text-[var(--text-secondary)]">
            What a profile edit can’t change
          </p>
          <ul className="space-y-1.5">
            {gaps.map((step) => (
              <StepRow key={step.id} step={step} score={coach.score} />
            ))}
          </ul>
        </div>
      )}

      <div className="rounded-xl border border-[var(--border)]">
        <button
          type="button"
          onClick={() => setShowNote((v) => !v)}
          aria-expanded={showNote}
          className="flex w-full items-center justify-between gap-2 p-3 text-left text-sm font-medium text-[var(--text)]"
        >
          <span className="inline-flex items-center gap-1.5">
            <PenLine className="text-primary h-4 w-4" aria-hidden /> Your application note
          </span>
          <ChevronDown
            className={cn(
              'h-4 w-4 text-[var(--text-muted)] transition-transform',
              showNote && 'rotate-180',
            )}
            aria-hidden
          />
        </button>
        {showNote && (
          <div className="border-t border-[var(--border)] p-3">
            <p className="mb-2 text-xs text-[var(--text-muted)]">
              Written from what fits on your profile. Read it and make it yours before sending.
            </p>
            <p className="rounded-lg bg-[var(--bg-secondary)] p-3 text-xs leading-relaxed whitespace-pre-wrap text-[var(--text-secondary)]">
              {coach.note}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={copyNote} tooltip="Copy the note">
                <ClipboardCopy className="mr-1.5 h-3.5 w-3.5" /> Copy
              </Button>
              {onUseNote && (
                <Button
                  size="sm"
                  onClick={() => onUseNote(coach.note)}
                  tooltip="Open the application with this note as your cover letter"
                >
                  Use in my application
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
