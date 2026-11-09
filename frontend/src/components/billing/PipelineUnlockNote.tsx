'use client';

import { Lock } from 'lucide-react';
import Button from '@/components/ui/Button';
import { useEntitlements } from '@/hooks/use-entitlements';
import { useTeamContext } from '@/hooks/use-team-context';
import type { ApiError, ApiResponse } from '@/types/api';
import type { PipelineResult } from '@/services/employer.service';
import type { UnlockResult } from '@/services/cv-unlock.service';

/**
 * Adding a candidate from the CV database to a job (Shortlist or Select)
 * gives the company their contact, so it uses 1 CV unlock when the company
 * can't see the contact yet, as the Unlock button does (9 Nov 2026). It's
 * free when it can: already unlocked, they applied to one of its jobs, or
 * an unlimited-unlock plan. The server decides (cv-unlock.service
 * unlockForPipeline); this says so in the job picker.
 */

/** The job picker's note on what adding this candidate takes. Nothing when it's free. */
export function PipelineUnlockNote({
  locked,
  onBuy,
}: {
  /** The company can't see this candidate's contact yet */
  locked: boolean;
  /** Opens the way to buy CV unlocks (the upgrade modal) */
  onBuy: () => void;
}) {
  const { hasFeature, remaining } = useEntitlements();
  const team = useTeamContext();
  if (!locked || hasFeature('feature.cv_unlock_unlimited')) return null;

  const left = remaining('CV_UNLOCK');
  const box = 'mb-3 flex items-start gap-2 rounded-lg border p-3 text-xs';

  if (!team.can('candidates.unlock')) {
    return (
      <div className={`${box} border-amber-200 bg-amber-50 text-amber-900`}>
        <Lock className="mt-0.5 h-3.5 w-3.5 flex-none" aria-hidden />
        <p>
          Adding them to a job uses a CV unlock, and your role doesn&apos;t include &quot;Unlock
          contacts&quot;. Ask the company&apos;s owner or an admin.
        </p>
      </div>
    );
  }

  if (left <= 0) {
    return (
      <div className={`${box} border-red-200 bg-red-50 text-red-900`}>
        <Lock className="mt-0.5 h-3.5 w-3.5 flex-none" aria-hidden />
        <div className="flex-1">
          <p>Adding them to a job uses 1 CV unlock, and you have none left.</p>
          <Button variant="primary" size="sm" className="mt-2" onClick={onBuy}>
            Buy CV unlocks
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className={`${box} border-amber-200 bg-amber-50 text-amber-900`}>
      <Lock className="mt-0.5 h-3.5 w-3.5 flex-none" aria-hidden />
      <p>Adding them to a job uses 1 CV unlock ({left} left) and unlocks their contact details.</p>
    </div>
  );
}

/** The server's "no CV unlocks available" for adding a candidate to a job. */
export function isOutOfCvUnlocks(err: unknown): boolean {
  return (err as ApiError | undefined)?.code === 'CV_UNLOCK_REQUIRED';
}

/** After adding a candidate to a job: the message, and the contact it unlocked (if it did). */
export function pipelineOutcome(
  res: ApiResponse<PipelineResult> | undefined,
  action: 'shortlist' | 'select',
): { message: string; contact: UnlockResult | null; usedUnlock: boolean } {
  const unlock = res?.data?.cvUnlock;
  const done = action === 'shortlist' ? 'shortlisted' : 'selected';
  return {
    message: unlock?.used
      ? `Candidate ${done}. 1 CV unlock used: their contact details are unlocked.`
      : `Candidate ${done}!`,
    contact: unlock?.contact ?? null,
    usedUnlock: Boolean(unlock?.used),
  };
}
