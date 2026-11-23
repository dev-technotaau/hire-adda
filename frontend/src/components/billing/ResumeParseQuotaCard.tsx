'use client';

import { Crown, ScanText } from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import { QuotaMeter } from '@/components/billing/plan-detail-parts';
import { useUpgradeModal } from '@/components/billing/UpgradeModal';
import { useResumeParseQuota } from '@/hooks/use-resume-parse-quota';
import { formatQuotaReset } from '@/lib/resume-parse';
import { useAuthStore } from '@/store/auth.store';

/**
 * The AI resume-parsing allowance on the plan quota pages: this month's parses
 * used and left (1 a month free, 5 on Candidate Premium) and, once a free
 * candidate has used theirs, the upgrade. Renders nothing for other roles:
 * the quota endpoint is candidate-only.
 */
export default function ResumeParseQuotaCard({ className }: { className?: string }) {
  const isCandidate = useAuthStore((s) => s.user?.role === 'CANDIDATE');
  const { quota } = useResumeParseQuota(isCandidate);
  const upgrade = useUpgradeModal();
  if (!isCandidate || !quota) return null;

  const usedUp = quota.remaining === 0;
  return (
    <Card padding="lg" className={className}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-[var(--text)]">
            <ScanText className="text-primary h-4 w-4" aria-hidden="true" /> AI resume parsing
          </h2>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            {quota.premium ? 'Your plan' : 'Free plan'}: {quota.limit} parse
            {quota.limit === 1 ? '' : 's'} a month · resets {formatQuotaReset(quota.resetsAt)}
          </p>
        </div>
        {usedUp && !quota.premium && (
          <Button
            variant="highlight"
            size="sm"
            leftIcon={<Crown className="h-4 w-4" />}
            onClick={() => upgrade.open({ feature: 'feature.resume_parse' })}
          >
            Upgrade to get more parsing quota
          </Button>
        )}
      </div>
      <div className="mt-4">
        <QuotaMeter
          label="Parses this month"
          remaining={quota.remaining}
          total={quota.limit}
          consumed={quota.used}
        />
      </div>
      {upgrade.modal}
    </Card>
  );
}
