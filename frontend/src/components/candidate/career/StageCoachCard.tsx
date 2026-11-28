'use client';

/**
 * Candidate Premium's matching for the candidate's career stage (27 Nov 2026;
 * docs/candidate-career-stage/STAGE-FEATURES.md FP1, EP2):
 *  - a fresher: the skills that open the most entry-level jobs near them,
 *    "Add SQL: 120 more entry-level jobs in Pune would match you well";
 *  - the experienced: next-level roles they're close to, what jobs one level
 *    up ask that they don't list yet.
 * From the open jobs they'd be read against (the match engine's skill gaps),
 * never opinion. Without their stage's toolkit, the card says what it adds.
 */

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Crown, Hammer, Target, TrendingUp } from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import { QUERY_KEYS } from '@/constants/config';
import { recommendationService } from '@/services/recommendation.service';
import { candidateService } from '@/services/candidate.service';
import type { StageCoach } from '@/types/match';
import { profileLinkFor } from './ProfileStrength';

const BAND_TEXT: Record<string, string> = {
  JUNIOR: 'Junior',
  MID: 'Mid-level',
  SENIOR: 'Senior',
  LEAD: 'Lead',
};

function bandYears(band: { min: number; max: number | null }): string {
  return band.max === null ? `${band.min}+ years` : `${band.min}–${band.max} years`;
}

export default function StageCoachCard({
  onUpgrade,
}: {
  /** Opens the upgrade dialog for the toolkit of their stage */
  onUpgrade: (feature: string) => void;
}) {
  const { data } = useQuery({
    queryKey: QUERY_KEYS.RECOMMENDATIONS.STAGE_COACH,
    queryFn: () => recommendationService.getStageCoach(),
    staleTime: 10 * 60_000,
    retry: false,
  });
  // Switched off for the site (Career Stage → Settings): nothing to show
  if (!data || data.enabled === false) return null;
  const fresher = data.stage === 'FRESHER';
  const title = fresher ? 'The skills that open the most jobs' : 'Next-level roles you’re close to';
  const Icon = fresher ? Target : TrendingUp;

  const header = (
    <div className="flex items-start gap-3">
      <div className="bg-primary-light flex h-9 w-9 shrink-0 items-center justify-center rounded-lg">
        <Icon className="text-primary h-4 w-4" aria-hidden="true" />
      </div>
      <div className="min-w-0">
        <h3 className="flex flex-wrap items-center gap-2 font-semibold text-[var(--text)]">
          {title}
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
            <Crown className="h-3 w-3" aria-hidden="true" /> Premium
          </span>
        </h3>
        <Subtitle data={data} />
      </div>
    </div>
  );

  if (data.locked) {
    return (
      <Card>
        {header}
        <div className="mt-3">
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              onUpgrade(
                fresher ? 'feature.candidate_fresher_toolkit' : 'feature.candidate_career_toolkit',
              )
            }
          >
            {fresher ? 'Get the Fresher toolkit' : 'Get the Career-move toolkit'}
          </Button>
        </div>
      </Card>
    );
  }

  const report = fresher ? data.fresherSkills : data.nextLevel;
  return (
    <Card>
      {header}
      {!report || report.skills.length === 0 ? (
        <p className="mt-3 text-sm text-[var(--text-secondary)]">
          {report
            ? 'You already list what these jobs ask most.'
            : 'Not enough open jobs to read yet.'}{' '}
          {!report?.role && (
            <Link
              href={profileLinkFor({ section: 'preferences' })}
              className="text-primary font-medium hover:underline"
            >
              Add the role you want
            </Link>
          )}
        </p>
      ) : (
        <SkillList
          skills={report.skills.slice(0, 4)}
          fresher={fresher}
          city={fresher ? (data.fresherSkills?.city ?? null) : null}
        />
      )}
      {report && report.strengths.length > 0 && (
        <p className="mt-3 text-xs text-[var(--text-secondary)]">
          You already list: {report.strengths.slice(0, 4).join(', ')}.
        </p>
      )}
      <p className="mt-2 text-[11px] text-[var(--text-muted)]">
        Add a skill only once you have it.{' '}
        {fresher ? 'A small project proves it.' : 'Employers ask about each one.'}
      </p>
    </Card>
  );
}

function Subtitle({ data }: { data: StageCoach }) {
  if (data.stage === 'FRESHER') {
    const r = data.fresherSkills;
    return (
      <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
        {r && !data.locked
          ? `From ${r.jobs.toLocaleString('en-IN')} open entry-level jobs${r.city ? ` in ${r.city}` : ' across India'}${r.role ? ` for ${r.role}` : ''}.`
          : 'The one skill that opens the most entry-level jobs near you, and how many.'}
      </p>
    );
  }
  const r = data.nextLevel;
  return (
    <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
      {r && !data.locked
        ? `${BAND_TEXT[r.band.label]} ${r.role ?? ''} jobs (${bandYears(r.band)}): what they ask that you don’t list yet.`.replace(
            /\s+/g,
            ' ',
          )
        : 'One level up from yours: the step that gets you there.'}
    </p>
  );
}

/**
 * The skills to add, each with how many jobs it opens; for a fresher, the
 * approved project brief that proves it (FP2), when there is one.
 */
function SkillList({
  skills,
  fresher,
  city,
}: {
  skills: Array<{ name: string; share: number; opens: number }>;
  fresher: boolean;
  city: string | null;
}) {
  const names = skills.map((s) => s.name);
  const { data: briefs } = useQuery({
    queryKey: QUERY_KEYS.CANDIDATES.PROJECT_BRIEFS(names),
    queryFn: () => candidateService.getProjectBriefs(names),
    enabled: fresher && names.length > 0,
    staleTime: 10 * 60_000,
    retry: false,
  });
  const [open, setOpen] = useState<string | null>(null);
  return (
    <ul className="mt-3 space-y-2">
      {skills.map((s) => {
        const brief = briefs?.[s.name];
        return (
          <li key={s.name} className="rounded-lg border border-[var(--border)] p-2.5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-[var(--text)]">Add {s.name}</p>
                <p className="text-xs text-[var(--text-muted)]">
                  {s.opens > 0
                    ? `${s.opens} more ${fresher ? 'entry-level' : 'of these'} job${s.opens === 1 ? '' : 's'}${
                        city ? ` in ${city}` : ''
                      } would match you well`
                    : `Asked by ${s.share}% of these jobs`}
                </p>
              </div>
              <span className="shrink-0 text-xs text-[var(--text-muted)] tabular-nums">
                {s.share}% ask
              </span>
            </div>
            {brief && (
              <div className="mt-2">
                <button
                  type="button"
                  onClick={() => setOpen(open === s.name ? null : s.name)}
                  aria-expanded={open === s.name}
                  className="text-primary inline-flex cursor-pointer items-center gap-1 text-xs font-medium hover:underline"
                >
                  <Hammer className="h-3.5 w-3.5" aria-hidden="true" />
                  {open === s.name ? 'Hide the project' : 'A project to prove it'}
                </button>
                {open === s.name && (
                  <div className="mt-2 space-y-2 rounded-md bg-[var(--bg-secondary)] p-3 text-xs">
                    <p className="text-sm font-semibold text-[var(--text)]">
                      {brief.title}
                      {brief.timeNeeded && (
                        <span className="ml-2 text-xs font-normal text-[var(--text-muted)]">
                          {brief.timeNeeded}
                        </span>
                      )}
                    </p>
                    <p className="whitespace-pre-line text-[var(--text-secondary)]">{brief.body}</p>
                    {brief.resumeLine && (
                      <p className="text-[var(--text-secondary)]">
                        <span className="font-semibold text-[var(--text)]">
                          On your resume once done:{' '}
                        </span>
                        {brief.resumeLine}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
