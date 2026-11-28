'use client';

import { fresherLine } from '@/lib/career-stage';
import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { MapPin, Users } from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Skeleton from '@/components/ui/Skeleton';
import MatchBadge from '@/components/matching/MatchBadge';
import AnonymousBadge from '@/components/candidate-search/AnonymousBadge';
import { useEntitlements } from '@/hooks/use-entitlements';
import { useTeamContext } from '@/hooks/use-team-context';
import { employerService } from '@/services/employer.service';
import { ROUTES } from '@/constants/routes';

/**
 * Candidates like this one, on an employer's candidate page (20 Nov 2026):
 * people with similar skills and roles from the CV database, each with their
 * best match among the company's live jobs. Shown when asked for (each new
 * candidate shown uses a search result), for plans with the CV database.
 */
export default function SimilarCandidatesPanel({ profileId }: { profileId: string }) {
  const { hasFeature } = useEntitlements();
  const canSearch = useTeamContext().can('candidates.search');
  const [asked, setAsked] = useState(false);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['employer', 'similar-candidates', profileId],
    queryFn: () => employerService.getSimilarCandidates(profileId, 6),
    enabled: asked && !!profileId,
    staleTime: 5 * 60 * 1000,
  });

  if (!hasFeature('feature.cv_db_access') || !canSearch) return null;
  const similar = data?.data ?? [];

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Users className="text-primary h-5 w-5" />
          <h2 className="text-base font-semibold text-[var(--text)]">Similar candidates</h2>
        </div>
        {!asked && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setAsked(true)}
            tooltip="Each new candidate shown uses a search result"
          >
            Show similar candidates
          </Button>
        )}
      </div>
      <p className="mt-1 text-xs text-[var(--text-muted)]">
        People with skills and roles like this candidate&apos;s, with how each fits your open jobs.
      </p>

      {asked && (
        <div className="mt-4">
          {isLoading ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} variant="rect" height={84} />
              ))}
            </div>
          ) : isError ? (
            <p className="text-sm text-[var(--text-muted)]">
              Couldn&apos;t load similar candidates right now. Please try again later.
            </p>
          ) : similar.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)]">No similar candidates found yet.</p>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {similar.map((c) => {
                const name =
                  [c.user?.firstName, c.user?.lastName].filter(Boolean).join(' ') || 'Candidate';
                const role =
                  c.headline || [c.currentRole, c.currentCompany].filter(Boolean).join(' at ');
                return (
                  <li
                    key={c.id}
                    className="flex min-w-0 flex-col gap-1 rounded-lg border border-[var(--border)] p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <Link
                          href={ROUTES.EMPLOYER.CANDIDATE_DETAIL(c.userId)}
                          className="hover:text-primary min-w-0 truncate font-medium text-[var(--text)] hover:underline"
                        >
                          {name}
                        </Link>
                        {c.anonymous && <AnonymousBadge />}
                      </span>
                      {c.match && (
                        <MatchBadge
                          size="xs"
                          score={c.match.score}
                          label={c.match.label}
                          reasons={[
                            ...(c.matchedJob ? [`For ${c.matchedJob.title}`] : []),
                            ...c.match.reasons,
                          ]}
                          gaps={c.match.gaps}
                        />
                      )}
                    </div>
                    {role ? (
                      <p className="truncate text-sm text-[var(--text-muted)]">{role}</p>
                    ) : null}
                    <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[var(--text-muted)]">
                      {c.experienceYears != null && (
                        <span>{fresherLine(c) ?? `${c.experienceYears} yrs experience`}</span>
                      )}
                      {c.currentLocation && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3 w-3" />
                          {c.currentLocation}
                        </span>
                      )}
                      {c.matchedJob && (
                        <span className="min-w-0 truncate">for {c.matchedJob.title}</span>
                      )}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </Card>
  );
}
