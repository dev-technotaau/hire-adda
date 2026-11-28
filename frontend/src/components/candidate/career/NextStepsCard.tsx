'use client';

/**
 * "Your next steps" on the candidate's dashboard (27 Nov 2026;
 * docs/candidate-career-stage/PLAN.md §5.5): up to three things to do, for
 * the candidate's career stage, from the profile score's `nextSteps`: a stage
 * to choose or a contradiction first, then what's missing, then extras.
 * Before this, the dashboard's tips were the same for everyone and never
 * spoke of projects, internships, a passing year or a first resume.
 */

import Link from 'next/link';
import { AlertTriangle, ArrowRight, ListChecks, PlusCircle } from 'lucide-react';
import Card from '@/components/ui/Card';
import type { CompletenessNextStep } from '@/types/candidate';
import type { CareerStageView } from '@/lib/career-stage';
import { profileLinkFor } from './ProfileStrength';

const ICON = { stage: AlertTriangle, essential: ListChecks, extra: PlusCircle } as const;

export default function NextStepsCard({
  steps,
  stage,
}: {
  steps: CompletenessNextStep[];
  stage?: CareerStageView;
}) {
  if (steps.length === 0) return null;
  const subtitle =
    stage?.stage === 'FRESHER'
      ? stage.set
        ? 'Picked for a fresher: what employers hiring freshers look at first.'
        : 'Most useful first.'
      : stage?.set
        ? 'Picked for your experience: what recruiters read first.'
        : 'Most useful first.';
  return (
    <Card>
      <h3 className="font-semibold text-[var(--text)]">Your next steps</h3>
      <p className="mt-0.5 text-sm text-[var(--text-secondary)]">{subtitle}</p>
      <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {steps.map((step) => {
          const Icon = ICON[step.kind];
          return (
            <li key={step.key}>
              <Link
                href={profileLinkFor(step)}
                className="group hover:border-primary/30 flex h-full cursor-pointer items-start gap-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-4 transition-all hover:shadow-sm"
              >
                <div
                  className={
                    step.kind === 'stage'
                      ? 'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-50'
                      : 'bg-secondary-light flex h-9 w-9 shrink-0 items-center justify-center rounded-lg'
                  }
                >
                  <Icon
                    className={
                      step.kind === 'stage' ? 'h-4 w-4 text-amber-700' : 'text-secondary h-4 w-4'
                    }
                    aria-hidden="true"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="group-hover:text-primary text-sm font-medium text-[var(--text)] transition-colors">
                    {step.action}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">{step.why}</p>
                </div>
                <ArrowRight
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)] opacity-0 transition-opacity group-hover:opacity-100"
                  aria-hidden="true"
                />
              </Link>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
