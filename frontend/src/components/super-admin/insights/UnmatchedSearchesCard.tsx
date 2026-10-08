'use client';

import { useQuery } from '@tanstack/react-query';
import { SearchX } from 'lucide-react';
import Card from '@/components/ui/Card';
import { superAdminInsightsService } from '@/services/super-admin-insights.service';
import { InsightHeader, InsightStatus } from './parts';

/**
 * Keyword job searches people made in the last 7 days that matched no open
 * jobs, most-searched first: demand the platform isn't meeting yet, i.e. the
 * roles and places to bring employers in for.
 */
export default function UnmatchedSearchesCard() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['super-admin', 'insights', 'unmatched-searches'],
    queryFn: () => superAdminInsightsService.unmatchedSearches(),
    refetchInterval: 5 * 60_000,
  });

  return (
    <Card
      header={
        <InsightHeader
          icon={SearchX}
          iconClassName="text-[var(--error)]"
          title="Searches That Found Nothing"
          aside={`Last ${data?.days ?? 7} days`}
        />
      }
    >
      <InsightStatus isLoading={isLoading} isError={isError} />
      {data &&
        (data.items.length === 0 ? (
          <p className="text-sm text-[var(--text-muted)]">
            None so far. Job searches that match no open jobs will show here, with how many people
            made them.
          </p>
        ) : (
          <div className="space-y-2">
            {data.items.map((s, i) => (
              <div
                key={`${s.query}|${s.location ?? ''}`}
                className="flex items-center justify-between gap-3 rounded-lg bg-[var(--bg-secondary)] px-3 py-2"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="text-xs font-bold text-[var(--text-muted)]">#{i + 1}</span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-[var(--text)]">{s.query}</p>
                    {s.location && (
                      <p className="truncate text-xs text-[var(--text-muted)]">in {s.location}</p>
                    )}
                  </div>
                </div>
                <span className="shrink-0 text-xs text-[var(--text-muted)]">
                  {s.people} {s.people === 1 ? 'person' : 'people'}
                </span>
              </div>
            ))}
          </div>
        ))}
    </Card>
  );
}
