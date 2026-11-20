'use client';

import { useQuery } from '@tanstack/react-query';
import { Scale } from 'lucide-react';
import Card from '@/components/ui/Card';
import Skeleton from '@/components/ui/Skeleton';
import EmployerPlanTeaser from '@/components/matching/employer/EmployerPlanTeaser';
import { recommendationService } from '@/services/recommendation.service';
import { QUERY_KEYS } from '@/constants/config';
import { FEATURE_KEYS } from '@/types/entitlement';
import { cn } from '@/lib/utils';
import type { BenchmarkBand, BenchmarkMeasure } from '@/types/match';

/** A band in words: where it sits (pay, quality, interest), or how much it asks. */
const BAND_TEXT: Record<BenchmarkMeasure['reads'], Record<BenchmarkBand, string>> = {
  higher: { TOP_10: 'Top 10%', TOP_25: 'Top 25%', TOP_50: 'Top half', LOWER_HALF: 'Lower half' },
  demanding: {
    TOP_10: 'Asks the most',
    TOP_25: 'Asks more',
    TOP_50: 'About usual',
    LOWER_HALF: 'Asks less',
  },
};

/**
 * A band's colour: for pay, applicant quality and interest higher is better;
 * for experience and skills asked, higher means asking more than most.
 */
function bandTone(m: BenchmarkMeasure): string {
  if (!m.band) return 'bg-[var(--bg-tertiary)] text-[var(--text-muted)]';
  const high = m.band === 'TOP_10' || m.band === 'TOP_25';
  if (m.reads === 'higher') {
    return high
      ? 'bg-[var(--success-light)] text-[var(--success-dark)]'
      : m.band === 'LOWER_HALF'
        ? 'bg-[var(--warning-light)] text-[var(--warning-dark)]'
        : 'bg-[var(--info-light)] text-blue-700 dark:text-blue-300';
  }
  return high
    ? 'bg-[var(--warning-light)] text-[var(--warning-dark)]'
    : 'bg-[var(--bg-tertiary)] text-[var(--text-secondary)]';
}

const SIMILAR_TEXT = {
  FEW: 'few similar jobs',
  SOME: 'some similar jobs',
  MANY: 'many similar jobs',
} as const;

/**
 * "How your job compares" (the employer Premium plan, 20 Nov 2026; backend
 * matching/benchmark.ts): its pay, the experience and skills it asks, its
 * applicants' fit and interest, beside similar live jobs at other companies.
 * Bands, never counts or names.
 */
export default function JobBenchmarkCard({ jobId }: { jobId: string }) {
  const { data, isLoading } = useQuery({
    queryKey: QUERY_KEYS.RECOMMENDATIONS.EMPLOYER_BENCHMARK(jobId),
    queryFn: () => recommendationService.getJobBenchmark(jobId),
    staleTime: 10 * 60 * 1000,
    retry: false,
  });

  if (data?.meta?.locked) {
    return (
      <EmployerPlanTeaser
        feature={FEATURE_KEYS.JOB_BENCHMARK}
        title="See how this job compares"
        text="Its pay, the experience and skills it asks, and its applicants' fit and interest, beside similar jobs at other companies. Bands only, never names."
      />
    );
  }
  const benchmark = data?.data;
  if (!isLoading && !benchmark) return null;

  return (
    <Card>
      <div className="mb-1 flex items-center gap-2">
        <Scale className="text-primary h-5 w-5" aria-hidden />
        <h2 className="text-base font-semibold text-[var(--text)]">How this job compares</h2>
      </div>
      {isLoading || !benchmark ? (
        <div className="mt-3 space-y-2">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : (
        <>
          <p className="mb-3 text-xs text-[var(--text-muted)]">
            Beside {SIMILAR_TEXT[benchmark.similar]} at other companies ({benchmark.where}). Bands
            only, never counts or names.
          </p>
          <ul className="divide-y divide-[var(--border)]">
            {benchmark.measures.map((m) => (
              <li key={m.key} className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2.5">
                <div className="min-w-0 flex-1 basis-40">
                  <p className="text-xs font-semibold text-[var(--text-secondary)]">{m.label}</p>
                  <p className="text-sm text-[var(--text)]">{m.text}</p>
                  {m.typical && <p className="text-xs text-[var(--text-muted)]">{m.typical}</p>}
                  {m.tip && <p className="text-primary mt-0.5 text-xs">{m.tip}</p>}
                </div>
                <span
                  className={cn(
                    'ml-auto shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold',
                    bandTone(m),
                  )}
                >
                  {m.band ? BAND_TEXT[m.reads][m.band] : m.tooFew ? 'Too few yet' : 'Not compared'}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}
