'use client';

import { fresherShort } from '@/lib/career-stage';
import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Footprints, Mail, MapPin, Phone } from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import UnlockContactButton from '@/components/billing/UnlockContactButton';
import AnonymousBadge from '@/components/candidate-search/AnonymousBadge';
import { Lift } from '@/components/matching/RequirementChecks';
import EmployerPlanTeaser from '@/components/matching/employer/EmployerPlanTeaser';
import { recommendationService } from '@/services/recommendation.service';
import { QUERY_KEYS } from '@/constants/config';
import { ROUTES } from '@/constants/routes';
import { FEATURE_KEYS } from '@/types/entitlement';
import type { UnlockResult } from '@/services/cv-unlock.service';
import type { CloseFitCandidate, CloseFitsData } from '@/types/match';

/** Groups shown before "Show all" */
const FIRST = 4;

/**
 * Close fits on a live job's page (the employer Premium plan, 20 Nov 2026;
 * backend matching/employer-coach.ts): people the job fits a little whom
 * one change to it would make a good match, grouped by that change, each
 * with the score they'd reach. Contacts unlock as the matched candidates'
 * do. Without the plan: how many there are, and the way to them.
 */
export default function CloseFitsPanel({ jobId }: { jobId: string }) {
  const queryClient = useQueryClient();
  const [showAll, setShowAll] = useState(false);
  const [revealed, setRevealed] = useState<Record<string, UnlockResult>>({});
  const { data } = useQuery({
    queryKey: QUERY_KEYS.RECOMMENDATIONS.EMPLOYER_CLOSE_FITS(jobId),
    queryFn: () => recommendationService.getCloseFits(jobId),
    staleTime: 2 * 60 * 1000,
    retry: false,
  });
  if (!data || data.total === 0) return null;

  if (data.locked) {
    return (
      <EmployerPlanTeaser
        feature={FEATURE_KEYS.CLOSE_FITS}
        title={`${data.total} ${data.total === 1 ? 'person is' : 'people are'} one change from a good match`}
        text="See who they are and the one change to the job (a wider experience range, a skill made nice to have, another city) that would make each a good match."
      />
    );
  }

  // Grouped by the change that lifts them, the group with the most first
  const groups = new Map<string, { title: string; items: CloseFitCandidate[] }>();
  for (const item of data.items) {
    const group = groups.get(item.change.id);
    if (group) group.items.push(item);
    else groups.set(item.change.id, { title: item.change.title, items: [item] });
  }
  const ordered = [...groups.entries()].sort((a, b) => b[1].items.length - a[1].items.length);
  const shown = showAll ? ordered : ordered.slice(0, FIRST);

  const onUnlocked = (userId: string, result: UnlockResult) => {
    setRevealed((prev) => ({ ...prev, [userId]: result }));
    queryClient.setQueryData<CloseFitsData>(
      QUERY_KEYS.RECOMMENDATIONS.EMPLOYER_CLOSE_FITS(jobId),
      (old) =>
        old && {
          ...old,
          items: old.items.map((c) => (c.userId === userId ? { ...c, contactUnlocked: true } : c)),
        },
    );
  };

  return (
    <Card>
      <div className="mb-1 flex items-center gap-2">
        <Footprints className="text-primary h-5 w-5" aria-hidden />
        <h2 className="text-base font-semibold text-[var(--text)]">Close fits</h2>
        <span className="text-xs text-[var(--text-muted)]">{data.total}</span>
      </div>
      <p className="mb-4 text-xs text-[var(--text-muted)]">
        People this job fits a little, each one change to it from a good match. Make a change only
        if it suits the role.
      </p>
      <div className="space-y-4">
        {shown.map(([id, group]) => (
          <section key={id} aria-label={group.title}>
            <h3 className="mb-2 text-sm font-semibold text-[var(--text)]">
              If you {group.title.charAt(0).toLowerCase() + group.title.slice(1)}
              <span className="ml-1.5 text-xs font-normal text-[var(--text-muted)]">
                · {group.items.length} {group.items.length === 1 ? 'person' : 'people'}
              </span>
            </h3>
            <ul className="grid gap-2 sm:grid-cols-2">
              {group.items.map((candidate) => {
                const name =
                  [candidate.user?.firstName, candidate.user?.lastName].filter(Boolean).join(' ') ||
                  'Candidate';
                const role =
                  candidate.headline ||
                  [candidate.currentRole, candidate.currentCompany].filter(Boolean).join(' at ');
                const contact = revealed[candidate.userId];
                const profileHref = `${ROUTES.EMPLOYER.CANDIDATE_DETAIL(candidate.userId)}?forJob=${jobId}`;
                return (
                  <li
                    key={candidate.id}
                    className="flex flex-col rounded-lg border border-[var(--border)] p-3"
                  >
                    <div className="flex flex-wrap items-start gap-2">
                      <div className="min-w-0 flex-1 basis-36">
                        <Link
                          href={profileHref}
                          className="hover:text-primary text-sm font-medium text-[var(--text)] hover:underline"
                        >
                          {name}
                        </Link>
                        {candidate.anonymous && <AnonymousBadge className="ml-2" />}
                        {role && (
                          <p className="truncate text-xs text-[var(--text-muted)]">{role}</p>
                        )}
                        <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-[var(--text-muted)]">
                          {candidate.experienceYears != null && (
                            <span>
                              {fresherShort(candidate) ?? `${candidate.experienceYears} yrs`}
                            </span>
                          )}
                          {candidate.currentLocation && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="h-3 w-3" aria-hidden />
                              {candidate.currentLocation}
                            </span>
                          )}
                        </p>
                      </div>
                      <span className="ml-auto">
                        <Lift from={candidate.matchScore} to={candidate.projected} />
                      </span>
                    </div>
                    {contact && (
                      <div className="mt-2 space-y-0.5 text-xs text-green-900">
                        <a
                          href={`mailto:${contact.email}`}
                          className="flex items-center gap-1.5 break-all underline"
                        >
                          <Mail className="h-3 w-3 shrink-0" /> {contact.email}
                        </a>
                        {contact.phone && (
                          <a
                            href={`tel:${contact.phone}`}
                            className="flex items-center gap-1.5 underline"
                          >
                            <Phone className="h-3 w-3 shrink-0" /> {contact.phone}
                          </a>
                        )}
                      </div>
                    )}
                    <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-2">
                      <Link
                        href={profileHref}
                        className="text-primary text-xs font-medium hover:underline"
                      >
                        View profile
                      </Link>
                      {candidate.contactUnlocked || contact ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2 py-0.5 text-xs font-semibold text-green-900">
                          <CheckCircle2 className="h-3 w-3" /> Contact unlocked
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
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      {ordered.length > FIRST && (
        <div className="mt-3 text-center">
          <Button variant="ghost" size="sm" onClick={() => setShowAll(!showAll)}>
            {showAll ? 'Show fewer' : `Show all ${ordered.length} changes`}
          </Button>
        </div>
      )}
    </Card>
  );
}
