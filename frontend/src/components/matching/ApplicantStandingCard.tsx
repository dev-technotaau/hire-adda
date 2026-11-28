'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Trophy } from 'lucide-react';
import Card from '@/components/ui/Card';
import PremiumTeaser from '@/components/matching/PremiumTeaser';
import { useEntitlements } from '@/hooks/use-entitlements';
import { recommendationService } from '@/services/recommendation.service';
import { QUERY_KEYS } from '@/constants/config';
import { FEATURE_KEYS } from '@/types/entitlement';
import { peerStandingText, standingText } from '@/lib/match-links';

/**
 * "How you compare" on an application (Candidate Premium, 20 Nov 2026):
 * where their match sits among the job's applicants, as a band (top 10%,
 * 25%, half, lower half), never a count. In the lower half, the way to the
 * job's Match Coach. Anyone else sees what it is.
 */
export default function ApplicantStandingCard({ jobId }: { jobId: string }) {
  const { hasFeature, isLoading } = useEntitlements();
  const premium = hasFeature(FEATURE_KEYS.CANDIDATE_APPLICANT_STANDING);
  const { data } = useQuery({
    queryKey: QUERY_KEYS.RECOMMENDATIONS.STANDING([jobId]),
    queryFn: () => recommendationService.getStandings([jobId]),
    enabled: premium && !!jobId,
    staleTime: 2 * 60 * 1000,
  });

  if (isLoading) return null;
  if (!premium) {
    return (
      <PremiumTeaser
        feature={FEATURE_KEYS.CANDIDATE_APPLICANT_STANDING}
        title="How you compare"
        text="See where your match sits among this job’s applicants: top 10%, top 25% or top half."
      />
    );
  }
  const standing = data?.[jobId];
  if (!standing) return null;

  return (
    <Card>
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--warning-light)] text-[var(--warning-dark)]">
          <Trophy className="h-4 w-4" aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-[var(--text)]">{standingText(standing)}</p>
          {/* Among applicants at their stage (the fresher and career-move toolkits, FP3/EP3) */}
          {standing.peers && peerStandingText(standing.peers) && (
            <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
              {peerStandingText(standing.peers)}
            </p>
          )}
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            Among this job’s applicants, by how well each fits it. Counts are never shown.
          </p>
          {standing.band === 'LOWER_HALF' && (
            <Link
              href={`/candidate/jobs/${jobId}`}
              className="text-primary mt-1 inline-block text-xs font-medium hover:underline"
            >
              See how to raise your match
            </Link>
          )}
        </div>
      </div>
    </Card>
  );
}
