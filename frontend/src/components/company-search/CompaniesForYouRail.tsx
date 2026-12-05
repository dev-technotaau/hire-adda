'use client';

/**
 * "Companies hiring for you" (20 Nov 2026): for a signed-in candidate, the
 * companies whose open jobs fit them best (backend matching/engine.ts
 * companiesForCandidate, from their recommendations), each with how many of
 * its jobs fit and the best one. Above the companies search's first page;
 * nothing for anyone else, or while nothing fits.
 */

import { useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useQuery } from '@tanstack/react-query';
import { Building2, ChevronDown, Target } from 'lucide-react';
import Card from '@/components/ui/Card';
import Skeleton from '@/components/ui/Skeleton';
import MatchBadge from '@/components/matching/MatchBadge';
import { fitJobHref, fittingText } from './PublicCompanyCard';
import { recommendationService } from '@/services/recommendation.service';
import { useIsCandidate } from '@/hooks/use-recommendations';
import { QUERY_KEYS } from '@/constants/config';
import { isOptimisableImageHost } from '@/lib/image-host';
import { cn } from '@/lib/utils';

/** Shown at first; the rest behind "Show more". */
const FIRST = 4;

export default function CompaniesForYouRail({ className }: { className?: string }) {
  const isCandidate = useIsCandidate();
  const [all, setAll] = useState(false);
  const { data, isLoading } = useQuery({
    queryKey: QUERY_KEYS.RECOMMENDATIONS.COMPANIES,
    queryFn: () => recommendationService.companiesForYou(8),
    enabled: isCandidate,
    staleTime: 5 * 60 * 1000,
  });
  if (!isCandidate) return null;
  if (isLoading) {
    return (
      <div className={cn('grid gap-3 sm:grid-cols-2', className)}>
        {Array.from({ length: 2 }).map((_, i) => (
          <Skeleton key={i} className="h-24 w-full rounded-2xl" />
        ))}
      </div>
    );
  }
  const items = data ?? [];
  if (!items.length) return null;
  const shown = all ? items : items.slice(0, FIRST);

  return (
    <section aria-labelledby="companies-for-you" className={className}>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2
          id="companies-for-you"
          className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]"
        >
          <Target className="text-primary h-4 w-4" aria-hidden />
          Companies hiring for you
        </h2>
        <span className="text-xs text-[var(--text-muted)]">Their open jobs fit your profile</span>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2">
        {shown.map((company) => {
          const href = company.slug ? `/companies/${company.slug}` : `/company/${company.id}`;
          return (
            <li key={company.id} className="min-w-0">
              <Card
                padding="sm"
                className="hover:border-primary/20 h-full transition-all hover:shadow-sm"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-tertiary)]">
                    {company.logo ? (
                      <Image
                        src={company.logo}
                        // Beside the company's name: the name says it (lib/image-alt.ts)
                        alt=""
                        width={36}
                        height={36}
                        sizes="36px"
                        loading="lazy"
                        unoptimized={!isOptimisableImageHost(company.logo)}
                        className="h-9 w-9 rounded-md object-contain"
                      />
                    ) : (
                      <Building2 className="h-5 w-5 text-[var(--text-muted)]" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <Link
                      href={href}
                      className="hover:text-primary block truncate text-sm font-semibold text-[var(--text)] transition-colors"
                    >
                      {company.companyName}
                    </Link>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                      <MatchBadge score={company.fit.score} label={company.fit.label} size="xs" />
                      <span className="font-medium text-[var(--text-secondary)]">
                        {fittingText(company.fit)}
                      </span>
                    </div>
                    <Link
                      href={fitJobHref(company.fit)}
                      className="hover:text-primary mt-1 block truncate text-xs text-[var(--text-muted)] transition-colors"
                    >
                      Best fit: {company.fit.job.title}
                    </Link>
                  </div>
                </div>
              </Card>
            </li>
          );
        })}
      </ul>
      {items.length > FIRST && (
        <button
          type="button"
          onClick={() => setAll((v) => !v)}
          aria-expanded={all}
          className="text-primary mt-2 inline-flex items-center gap-1 text-xs font-medium hover:underline"
        >
          {all ? 'Show fewer' : `Show ${items.length - FIRST} more`}
          <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', all && 'rotate-180')} />
        </button>
      )}
    </section>
  );
}
