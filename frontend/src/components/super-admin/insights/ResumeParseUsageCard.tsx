'use client';

import { useQuery } from '@tanstack/react-query';
import { ScanText } from 'lucide-react';
import Card from '@/components/ui/Card';
import { formatQuotaReset } from '@/lib/resume-parse';
import { superAdminInsightsService } from '@/services/super-admin-insights.service';
import { InsightHeader, InsightStat, InsightStatus } from './parts';

/**
 * This month's AI resume parsing: how much ran, how much failed, and how many
 * candidates have used up their monthly allowance (by plan). Keeps an eye on
 * AI cost and on demand for more parses.
 */
export default function ResumeParseUsageCard() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['super-admin', 'insights', 'resume-parse-usage'],
    queryFn: () => superAdminInsightsService.resumeParseUsage(),
    refetchInterval: 5 * 60_000,
  });

  return (
    <Card
      header={
        <InsightHeader
          icon={ScanText}
          iconClassName="text-primary"
          title="AI Resume Parsing"
          aside="This month"
        />
      }
    >
      <InsightStatus isLoading={isLoading} isError={isError} />
      {data && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <InsightStat label="Parsed" value={data.succeeded} />
            <InsightStat label="Failed" value={data.failed} warn={data.failed > 0} />
            <InsightStat label="Running now" value={data.running} />
            <InsightStat label="Candidates who used it" value={data.candidates} />
            <InsightStat label="Out of parses (free)" value={data.atLimit.free} />
            <InsightStat label="Out of parses (Premium)" value={data.atLimit.premium} />
          </div>
          <p className="mt-3 text-xs text-[var(--text-muted)]">
            Monthly allowances reset on {formatQuotaReset(data.resetsAt)}.
          </p>
        </>
      )}
    </Card>
  );
}
