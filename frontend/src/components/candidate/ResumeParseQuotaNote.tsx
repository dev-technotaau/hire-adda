'use client';

import { Crown, ScanText } from 'lucide-react';
import Button from '@/components/ui/Button';
import { useUpgradeModal } from '@/components/billing/UpgradeModal';
import { formatQuotaReset } from '@/lib/resume-parse';
import type { ResumeParseQuota } from '@/types/resume-parse';

interface ResumeParseQuotaNoteProps {
  quota: ResumeParseQuota | undefined;
  /**
   * `onboarding` swaps the upgrade button for a pointer to finish setup first,
   * since a plan can't be bought from inside onboarding.
   */
  context?: 'app' | 'onboarding';
}

/**
 * The AI resume parser's monthly counter: how many parses are left this month
 * and when they reset. Once a free-plan candidate has used theirs, it offers
 * the Candidate Premium upgrade, or, during onboarding, says to finish setup
 * and upgrade. Reads the shared quota query, so it updates as soon as a parse
 * starts.
 */
export default function ResumeParseQuotaNote({
  quota,
  context = 'app',
}: ResumeParseQuotaNoteProps) {
  const upgrade = useUpgradeModal();
  if (!quota) return null;

  const usedUp = quota.remaining === 0;
  const reset = formatQuotaReset(quota.resetsAt);

  return (
    <div
      className={`rounded-lg border p-3 ${
        usedUp
          ? 'border-[var(--warning)] bg-[var(--warning-light)]'
          : 'border-[var(--border)] bg-[var(--bg-secondary)]'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="flex items-center gap-2 text-sm text-[var(--text)]">
          <ScanText className="text-primary h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            AI resume parsing:{' '}
            <strong>
              {quota.remaining} of {quota.limit}
            </strong>{' '}
            left this month
            <span className="text-[var(--text-muted)]"> · resets {reset}</span>
          </span>
        </p>
        {usedUp && !quota.premium && context === 'app' && (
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

      {usedUp ? (
        <p className="mt-2 text-xs text-[var(--text-secondary)]">
          {quota.premium
            ? `You've used all ${quota.limit} AI parses for this month. They reset on ${reset}.`
            : context === 'onboarding'
              ? "You've used your free AI parse for this month. To get more parsing quota, finish the setup and upgrade to Premium."
              : `You've used your free AI parse for this month. It resets on ${reset}.`}
        </p>
      ) : (
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          A parse that fails doesn&apos;t count.
          {!quota.premium &&
            context === 'onboarding' &&
            ' Need more? Finish the setup and upgrade to Premium.'}
        </p>
      )}

      {upgrade.modal}
    </div>
  );
}
