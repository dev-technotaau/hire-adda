'use client';

import { fresherLine } from '@/lib/career-stage';
import { useState } from 'react';
import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ChevronRight, Mail, MapPin, Phone, Users, Target } from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import UnlockContactButton from '@/components/billing/UnlockContactButton';
import AnonymousBadge from '@/components/candidate-search/AnonymousBadge';
import MatchBadge from '@/components/matching/MatchBadge';
import MatchDetails from '@/components/matching/MatchDetails';
import { useEntitlements } from '@/hooks/use-entitlements';
import { ROUTES } from '@/constants/routes';
import { QUERY_KEYS } from '@/constants/config';
import type { RecommendedCandidate } from '@/services/recommendation.service';
import type { UnlockResult } from '@/services/cv-unlock.service';
import type { ApiResponse } from '@/types/api';

/** Cards shown before "Show all" */
const FIRST = 6;

interface Props {
  jobId: string;
  candidates: RecommendedCandidate[];
  /** The job is live (open): only a live job has matches */
  live: boolean;
  /** Its matches have been read: an empty list then means none yet */
  loaded: boolean;
  /** The CV database search filled in for this job (shown with CV database access) */
  searchHref: string;
}

/**
 * Candidates who match a job, on the job's page.
 *
 * Job-posting plans (Standard, Premium) include CV unlocks but not the CV
 * database search; this is where they spend them, on people who fit the job.
 * Each card opens the profile and unlocks the contact for 1 CV unlock. The
 * API leaves out the job's applicants and anyone who blocked the company, and
 * says whose contact the company already has.
 *
 * A live job with no matches yet keeps the panel when the plan has CV unlocks
 * (19 Nov 2026): it used to vanish, so a job-posting plan's unlocks were never
 * seen to go anywhere.
 */
export default function JobMatchedCandidates({
  jobId,
  candidates,
  live,
  loaded,
  searchHref,
}: Props) {
  const queryClient = useQueryClient();
  const { hasFeature, remaining, allocated } = useEntitlements();
  const [showAll, setShowAll] = useState(false);
  // Contacts unlocked here, shown on their card
  const [revealed, setRevealed] = useState<Record<string, UnlockResult>>({});

  const unlimited = hasFeature('feature.cv_unlock_unlimited');
  const cvSearch = hasFeature('feature.cv_db_access');
  const none = candidates.length === 0;
  if (none && !(live && loaded && (unlimited || allocated('CV_UNLOCK') > 0))) return null;

  const shown = showAll ? candidates : candidates.slice(0, FIRST);

  // Keep a card unlocked in the cached list until the next fetch
  const onUnlocked = (userId: string, result: UnlockResult) => {
    setRevealed((prev) => ({ ...prev, [userId]: result }));
    queryClient.setQueryData<ApiResponse<RecommendedCandidate[]>>(
      QUERY_KEYS.RECOMMENDATIONS.CANDIDATES(jobId),
      (old) =>
        old && {
          ...old,
          data: (old.data ?? []).map((c) =>
            c.userId === userId ? { ...c, contactUnlocked: true } : c,
          ),
        },
    );
  };

  return (
    <Card>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Target className="text-primary h-5 w-5" />
          <h2 className="text-base font-semibold text-[var(--text)]">
            Candidates matching this job
          </h2>
        </div>
        {cvSearch && (
          <Link href={searchHref}>
            <Button
              variant="outline"
              size="sm"
              rightIcon={<ChevronRight className="h-4 w-4" />}
              tooltip="Search the CV database for this job"
            >
              {none ? 'Search CV Database' : 'View All Matches'}
            </Button>
          </Link>
        )}
      </div>
      <p className="mb-4 text-xs text-[var(--text-muted)]">
        {unlimited
          ? 'Their contact details are included in your plan.'
          : allocated('CV_UNLOCK') > 0
            ? `Unlocking a contact uses 1 CV unlock from your plan · ${remaining('CV_UNLOCK')} of ${allocated('CV_UNLOCK')} left.`
            : 'Unlocking their contact details needs a plan with CV unlocks.'}
      </p>

      {none ? (
        <EmptyState
          icon={Users}
          title="No candidates match this job yet"
          description={
            cvSearch
              ? 'Candidates who fit it show up here as they join Hire Adda.'
              : "Candidates who fit it show up here as they join Hire Adda, and your plan's CV unlocks are spent on them."
          }
          className="rounded-lg border border-dashed border-[var(--border)] py-8"
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {shown.map((candidate) => {
            const name =
              [candidate.user?.firstName, candidate.user?.lastName].filter(Boolean).join(' ') ||
              'Candidate';
            const role =
              candidate.headline ||
              [candidate.currentRole, candidate.currentCompany].filter(Boolean).join(' at ');
            // The profile shows their breakdown for this job (?forJob=, 20 Nov 2026)
            const profileHref = `${ROUTES.EMPLOYER.CANDIDATE_DETAIL(candidate.userId)}?forJob=${jobId}`;
            const contact = revealed[candidate.userId];
            return (
              <div
                key={candidate.id}
                className="border-primary/20 bg-primary-50/20 flex flex-col rounded-lg border p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link
                      href={profileHref}
                      className="hover:text-primary font-medium text-[var(--text)] hover:underline"
                    >
                      {name}
                    </Link>
                    {candidate.anonymous && <AnonymousBadge className="ml-2" />}
                    {role ? (
                      <p className="truncate text-sm text-[var(--text-muted)]">{role}</p>
                    ) : null}
                    <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[var(--text-muted)]">
                      {candidate.experienceYears != null && (
                        <span>
                          {fresherLine(candidate) ?? `${candidate.experienceYears} yrs experience`}
                        </span>
                      )}
                      {candidate.currentLocation && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3 w-3" />
                          {candidate.currentLocation}
                        </span>
                      )}
                    </p>
                  </div>
                  {candidate.match ? (
                    <MatchBadge
                      score={candidate.match.score}
                      label={candidate.match.label}
                      reasons={candidate.match.reasons}
                      gaps={candidate.match.gaps}
                    />
                  ) : candidate.matchScore ? (
                    <span className="bg-primary/10 text-primary shrink-0 rounded-full px-2 py-0.5 text-xs font-medium">
                      {Math.round(candidate.matchScore)}% match
                    </span>
                  ) : null}
                </div>

                {/* Why they fit, and the job's skills they have or don't list */}
                {candidate.match ? (
                  <div className="mt-2">
                    <MatchDetails
                      match={{ ...candidate.match, gaps: candidate.match.gaps.slice(0, 1) }}
                      perspective="employer"
                      compact
                    />
                  </div>
                ) : candidate.skills?.length ? (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {candidate.skills.slice(0, 4).map((skill) => (
                      <span
                        key={skill}
                        className="rounded bg-[var(--bg-tertiary)] px-1.5 py-0.5 text-xs text-[var(--text-muted)]"
                      >
                        {skill}
                      </span>
                    ))}
                    {candidate.skills.length > 4 && (
                      <span className="text-xs text-[var(--text-muted)]">
                        +{candidate.skills.length - 4} more
                      </span>
                    )}
                  </div>
                ) : null}

                {contact && (
                  <div className="mt-3 space-y-0.5 text-sm text-green-900">
                    <a
                      href={`mailto:${contact.email}`}
                      className="flex items-center gap-1.5 break-all underline"
                    >
                      <Mail className="h-3.5 w-3.5 shrink-0" /> {contact.email}
                    </a>
                    {contact.phone && (
                      <a
                        href={`tel:${contact.phone}`}
                        className="flex items-center gap-1.5 underline"
                      >
                        <Phone className="h-3.5 w-3.5 shrink-0" /> {contact.phone}
                      </a>
                    )}
                  </div>
                )}

                <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
                  <Link
                    href={profileHref}
                    className="text-primary text-xs font-medium hover:underline"
                  >
                    View profile
                  </Link>
                  {candidate.contactUnlocked || contact ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2.5 py-1 text-xs font-semibold text-green-900">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Contact unlocked
                    </span>
                  ) : (
                    <UnlockContactButton
                      compact
                      candidateId={candidate.userId}
                      onUnlocked={(result) => onUnlocked(candidate.userId, result)}
                      anonymous={candidate.anonymous ?? null}
                      connect={candidate.connect ?? null}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {candidates.length > FIRST && (
        <div className="mt-3 text-center">
          <Button variant="ghost" size="sm" onClick={() => setShowAll(!showAll)}>
            {showAll ? 'Show fewer' : `Show all ${candidates.length}`}
          </Button>
        </div>
      )}
    </Card>
  );
}
