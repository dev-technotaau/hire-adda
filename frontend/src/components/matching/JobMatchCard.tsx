'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Crown, Target } from 'lucide-react';
import Card from '@/components/ui/Card';
import Skeleton from '@/components/ui/Skeleton';
import MatchDetails from '@/components/matching/MatchDetails';
import MatchCoachPanel from '@/components/matching/MatchCoachPanel';
import PremiumTeaser from '@/components/matching/PremiumTeaser';
import { MatchRing, matchTone } from '@/components/matching/MatchBadge';
import { recommendationService } from '@/services/recommendation.service';
import { QUERY_KEYS } from '@/constants/config';
import { ROUTES } from '@/constants/routes';

/** What a free plan reads of the coach: how far its steps reach. */
function previewText(preview: { steps: number; bestCase: number | null }, score: number): string {
  if (preview.steps > 0 && preview.bestCase !== null && preview.bestCase > score) {
    return `${preview.steps} step${preview.steps === 1 ? '' : 's'} could take you from ${score}% to ${preview.bestCase}%. See which ones, what holds your match down, and whether to apply.`;
  }
  return 'See every requirement against your profile, what holds your match down, and whether to apply.';
}

/**
 * "How you match" on a job's page (19 Nov 2026): the candidate's score for
 * the job, each part it was read from, what fits and what doesn't, and what
 * their profile could add. With Candidate Premium (20 Nov 2026) the match
 * coach follows: a verdict, every requirement checked, what holds the match
 * down, the steps that would raise it with the score each reaches, where
 * they stand among applicants, and an application note. Without it, how far
 * the coach's steps reach. Nothing when the job can't be scored.
 */
/**
 * Where on the profile a gap is filled (27 Nov 2026): "mark yourself a
 * fresher" goes to the career stage, salary to Experience where it is asked
 */
const GAP_SECTION: Record<string, string> = {
  roles: 'preferences',
  skills: 'skills',
  locations: 'preferences',
  experience: 'experience&focus=career-stage',
  salary: 'experience',
  preferences: 'preferences',
};
const gapHref = (key: string) =>
  GAP_SECTION[key]
    ? `${ROUTES.CANDIDATE.PROFILE}?section=${GAP_SECTION[key]}`
    : ROUTES.CANDIDATE.PROFILE;

export default function JobMatchCard({
  jobId,
  onUseNote,
}: {
  jobId: string;
  /** The job takes applications here and they haven't applied: use the coach's note */
  onUseNote?: (note: string) => void;
}) {
  const { data, isLoading } = useQuery({
    queryKey: QUERY_KEYS.RECOMMENDATIONS.COACH(jobId),
    queryFn: () => recommendationService.getJobCoach(jobId),
    enabled: !!jobId,
    staleTime: 2 * 60 * 1000,
  });

  if (isLoading) {
    return (
      <Card>
        <Skeleton variant="rect" height={140} />
      </Card>
    );
  }

  const payload = data?.data;
  const match = payload?.match;
  const gaps = data?.meta?.profileGaps ?? [];

  if (!match) {
    if (!gaps.length) return null;
    return (
      <Card>
        <div className="flex items-center gap-2">
          <Target className="text-primary h-5 w-5" />
          <h2 className="text-base font-semibold text-[var(--text)]">How you match</h2>
        </div>
        <p className="mt-2 text-sm text-[var(--text-muted)]">{gaps[0].label}.</p>
        <Link
          href={gapHref(gaps[0].key)}
          className="text-primary mt-2 inline-flex items-center text-sm font-medium hover:underline"
        >
          Go to your profile <ChevronRight className="h-4 w-4" />
        </Link>
      </Card>
    );
  }

  const known = match.dimensions.filter((d) => d.score !== null);
  const coach = payload?.coach;
  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Target className="text-primary h-5 w-5" />
            <h2 className="text-base font-semibold text-[var(--text)]">How you match</h2>
          </div>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            From your profile and preferences
            {match.confidence < 0.6 ? ' (this job says little, so it’s a rough guide)' : ''}
          </p>
        </div>
        <MatchRing score={match.score} label={match.label} />
      </div>

      {known.length > 0 && (
        <ul className="mt-4 space-y-2">
          {known.map((d) => {
            const pct = Math.round((d.score ?? 0) * 100);
            return (
              <li key={d.key} className="flex items-center gap-3 text-xs">
                <span className="w-20 shrink-0 text-[var(--text-secondary)]">{d.label}</span>
                <span
                  className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--bg-tertiary)]"
                  role="meter"
                  aria-label={`${d.label}: ${pct}%`}
                  aria-valuenow={pct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <span
                    className={`block h-full rounded-full ${pct >= 70 ? 'bg-[var(--success-dark)]' : pct >= 45 ? 'bg-[var(--warning-dark)]' : 'bg-[var(--error)]'}`}
                    style={{ width: `${Math.max(4, pct)}%` }}
                  />
                </span>
                <span className="w-9 shrink-0 text-right text-[var(--text-muted)]">{pct}%</span>
              </li>
            );
          })}
        </ul>
      )}

      {coach ? (
        // Candidate Premium: the coach reads every requirement, so it replaces the summary
        <div className="mt-5 border-t border-[var(--border)] pt-4">
          <p className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
            <Crown className="text-primary h-4 w-4" aria-hidden /> Match Coach
          </p>
          <MatchCoachPanel coach={coach} standing={payload?.standing} onUseNote={onUseNote} />
        </div>
      ) : (
        <>
          <div className="mt-4">
            <MatchDetails match={match} />
          </div>
          {payload?.preview && (
            <PremiumTeaser
              className="mt-4"
              feature="feature.candidate_match_coach"
              title="Match Coach"
              text={previewText(payload.preview, match.score)}
            />
          )}
        </>
      )}

      {gaps.length > 0 && (
        <div className={`mt-4 rounded-lg p-3 text-xs ${matchTone('Low')}`}>
          <p className="font-medium text-[var(--text-secondary)]">Sharpen your matches</p>
          <ul className="mt-1 space-y-0.5">
            {gaps.slice(0, 3).map((g) => (
              <li key={g.key}>
                <Link href={ROUTES.CANDIDATE.PROFILE} className="text-primary hover:underline">
                  {g.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
