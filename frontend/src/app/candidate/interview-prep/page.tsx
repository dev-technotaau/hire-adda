'use client';

/**
 * Interview prep for a first job (27 Nov 2026;
 * docs/candidate-career-stage/STAGE-FEATURES.md FP4, the fresher toolkit):
 * a "tell me about yourself" draft filled in from their own profile (a
 * template, not AI; the parts their profile lacks are said), the HR round's
 * questions, and their role family's, each with why it's asked and how to
 * answer. Preparation only: Hire Adda's hiring has no interview step. The
 * questions are written and approved by Hire Adda's staff.
 *
 * For freshers: an experienced candidate isn't led here, and sees who it's
 * for, with nothing to buy, if they open it (30 Nov 2026).
 */

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronUp, Crown, MessagesSquare } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import Select from '@/components/ui/Select';
import { useUpgradeModal } from '@/components/billing/UpgradeModal';
import { QUERY_KEYS } from '@/constants/config';
import { ROUTES } from '@/constants/routes';
import { candidateService } from '@/services/candidate.service';
import type { InterviewQuestion } from '@/types/stage-insights';

function Question({ q }: { q: InterviewQuestion }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="rounded-lg border border-[var(--border)]">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full cursor-pointer items-start justify-between gap-3 p-3 text-left"
      >
        <span className="text-sm font-medium text-[var(--text)]">{q.question}</span>
        {open ? (
          <ChevronUp className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
        ) : (
          <ChevronDown className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
        )}
      </button>
      {open && (
        <div className="space-y-2 border-t border-[var(--border)] p-3 text-sm">
          {q.whyAsked && (
            <p className="text-[var(--text-secondary)]">
              <span className="font-semibold text-[var(--text)]">Why it’s asked: </span>
              {q.whyAsked}
            </p>
          )}
          <p className="whitespace-pre-line text-[var(--text-secondary)]">
            <span className="font-semibold text-[var(--text)]">How to answer: </span>
            {q.howToAnswer}
          </p>
        </div>
      )}
    </li>
  );
}

export default function InterviewPrepPage() {
  const upgrade = useUpgradeModal();
  const [family, setFamily] = useState<string | null>(null);
  const { data, isLoading } = useQuery({
    queryKey: QUERY_KEYS.CANDIDATES.INTERVIEW_PREP(family),
    queryFn: () => candidateService.getInterviewPrep(family),
    staleTime: 5 * 60_000,
  });

  // An experienced candidate who opened it: who it's for, and nothing to buy
  if (data?.fresher === false) {
    return (
      <DashboardLayout requiredRole={['CANDIDATE']}>
        <div className="space-y-6">
          <h1 className="flex items-center gap-2 text-2xl font-bold text-[var(--text)]">
            <MessagesSquare className="text-primary h-6 w-6" aria-hidden="true" /> Interview prep
          </h1>
          <Card>
            <EmptyState
              icon={MessagesSquare}
              title="This is for a first job"
              description="Interview prep helps freshers get ready for their first interviews. If you’re looking for your first job, update your career stage in your profile."
              action={
                <Link href={`${ROUTES.CANDIDATE.PROFILE}?focus=career-stage`}>
                  <Button size="sm" variant="outline">
                    Update your career stage
                  </Button>
                </Link>
              }
            />
          </Card>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout requiredRole={['CANDIDATE']}>
      <div className="space-y-6">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-[var(--text)]">
            <MessagesSquare className="text-primary h-6 w-6" aria-hidden="true" /> Interview prep
          </h1>
          {/* Once we know it's theirs, so it never reads like it is first */}
          {data && (
            <p className="mt-1 max-w-3xl text-sm text-[var(--text-secondary)]">
              For a first job: what interviewers ask freshers in the HR round and in your kind of
              role, why, and how to answer. Practise saying your answers out loud.
            </p>
          )}
        </div>

        {isLoading && <p className="text-sm text-[var(--text-muted)]">Loading…</p>}

        {data && !data.enabled && (
          <Card>
            <p className="text-sm text-[var(--text-secondary)]">
              Interview prep isn’t available right now.
            </p>
          </Card>
        )}

        {data?.enabled && data.locked && (
          <Card>
            <div className="flex items-start gap-3">
              <Crown className="mt-0.5 h-5 w-5 text-amber-600" aria-hidden="true" />
              <div>
                <h2 className="font-semibold text-[var(--text)]">Part of the Fresher toolkit</h2>
                <p className="mt-1 text-sm text-[var(--text-secondary)]">
                  Common questions for your role and the HR round, how to answer each, and a “tell
                  me about yourself” draft made from your profile.
                </p>
                <Button
                  className="mt-3"
                  size="sm"
                  onClick={() => upgrade.open({ feature: 'feature.candidate_fresher_toolkit' })}
                >
                  Get the Fresher toolkit
                </Button>
              </div>
            </div>
          </Card>
        )}

        {data?.enabled && !data.locked && (
          <>
            {data.intro && (
              <Card>
                <h2 className="font-semibold text-[var(--text)]">Tell me about yourself</h2>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  Made from your profile. Say it in your own words, in under a minute, and fill in
                  the [brackets].
                </p>
                <p className="mt-3 rounded-lg bg-[var(--bg-secondary)] p-3 text-sm leading-relaxed text-[var(--text)]">
                  {data.intro.text}
                </p>
                {data.intro.missing.length > 0 && (
                  <p className="mt-2 text-xs text-[var(--text-secondary)]">
                    It would say more with {data.intro.missing.join(', ')} on your{' '}
                    <Link href={ROUTES.CANDIDATE.PROFILE} className="text-primary hover:underline">
                      profile
                    </Link>
                    .
                  </p>
                )}
              </Card>
            )}

            <Card>
              <h2 className="font-semibold text-[var(--text)]">The HR round</h2>
              <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
                Asked in almost every first interview.
              </p>
              {data.hrRound.length ? (
                <ul className="mt-3 space-y-2">
                  {data.hrRound.map((q) => (
                    <Question key={q.id} q={q} />
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-sm text-[var(--text-muted)]">Questions are on their way.</p>
              )}
            </Card>

            <Card>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="font-semibold text-[var(--text)]">Your kind of role</h2>
                  <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
                    {data.family
                      ? 'From the role you want. Pick another to practise for it.'
                      : 'Pick the kind of role you’re applying for.'}
                  </p>
                </div>
                {data.families.length > 0 && (
                  <div className="w-full sm:w-64">
                    <Select
                      size="sm"
                      value={data.family ?? ''}
                      onChange={(v) => setFamily(v || null)}
                      options={[
                        { value: '', label: 'Choose a kind of role' },
                        ...data.families.map((f) => ({ value: f.key, label: f.label })),
                      ]}
                    />
                  </div>
                )}
              </div>
              {data.roleQuestions.length ? (
                <ul className="mt-3 space-y-2">
                  {data.roleQuestions.map((q) => (
                    <Question key={q.id} q={q} />
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-sm text-[var(--text-muted)]">
                  {data.family ? 'Questions are on their way.' : 'Choose a kind of role above.'}
                </p>
              )}
            </Card>
          </>
        )}
      </div>
      {upgrade.modal}
    </DashboardLayout>
  );
}
