'use client';

import { Lock } from 'lucide-react';
import Button from '@/components/ui/Button';
import { useEntitlements } from '@/hooks/use-entitlements';
import { useTeamContext } from '@/hooks/use-team-context';
import type { ApiError, ApiResponse } from '@/types/api';
import { employerService, type PipelineResult } from '@/services/employer.service';
import type { UnlockResult } from '@/services/cv-unlock.service';
import { ANONYMOUS_CODE } from '@/types/anonymous-profile';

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
  lockedCount = 1,
}: {
  /** The company can't see this candidate's contact yet */
  locked: boolean;
  /** Opens the way to buy CV unlocks (the upgrade modal) */
  onBuy: () => void;
  /** Adding several from a bulk bar: how many of them have locked contacts */
  lockedCount?: number;
}) {
  const { hasFeature, remaining } = useEntitlements();
  const team = useTeamContext();
  if (!locked || lockedCount < 1 || hasFeature('feature.cv_unlock_unlimited')) return null;

  const left = remaining('CV_UNLOCK');
  const box = 'mb-3 flex items-start gap-2 rounded-lg border p-3 text-xs';
  const many = lockedCount > 1;
  const uses = many
    ? `${lockedCount} of them have locked contacts: adding them uses ${lockedCount} CV unlocks, one each`
    : 'Adding them to a job uses 1 CV unlock';

  if (!team.can('candidates.unlock')) {
    return (
      <div className={`${box} border-amber-200 bg-amber-50 text-amber-900`}>
        <Lock className="mt-0.5 h-3.5 w-3.5 flex-none" aria-hidden />
        <p>
          {many
            ? `${lockedCount} of them have locked contacts, and adding those uses CV unlocks`
            : 'Adding them to a job uses a CV unlock'}
          , and your role doesn&apos;t include &quot;Unlock contacts&quot;. Ask the company&apos;s
          owner or an admin.
        </p>
      </div>
    );
  }

  if (left < lockedCount) {
    return (
      <div className={`${box} border-red-200 bg-red-50 text-red-900`}>
        <Lock className="mt-0.5 h-3.5 w-3.5 flex-none" aria-hidden />
        <div className="flex-1">
          <p>
            {uses}, and you have {left <= 0 ? 'none' : `only ${left}`} left.
            {many && left > 0 ? ' The ones past that aren’t added.' : ''}
          </p>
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
      <p>
        {uses} ({left} left), and unlocks {many ? 'those contact details' : 'their contact details'}
        .
      </p>
    </div>
  );
}

/** What adding several candidates to one job came to (addCandidatesToJob). */
export interface BulkPipelineResult {
  /** The candidates added, by the ids sent */
  added: string[];
  /** CV unlocks spent */
  unlocksUsed: number;
  /** Contacts it unlocked, by the ids sent */
  contacts: Record<string, UnlockResult>;
  /** Not added: no CV unlocks left for a locked contact */
  outOfUnlocks: number;
  /** Not added: anonymous to the company (ask each to connect first) */
  anonymous: number;
  /** Not added for another reason (the first reason is in `firstError`) */
  failed: number;
  firstError: string | null;
}

/**
 * Adding several candidates to one job from a bulk bar: one at a time, as
 * each card's Shortlist or Select would, so each gets the same checks and
 * the same CV unlock rule. One refused doesn't stop the rest.
 */
export async function addCandidatesToJob(
  candidateIds: string[],
  jobId: string,
  action: 'shortlist' | 'select',
): Promise<BulkPipelineResult> {
  const out: BulkPipelineResult = {
    added: [],
    unlocksUsed: 0,
    contacts: {},
    outOfUnlocks: 0,
    anonymous: 0,
    failed: 0,
    firstError: null,
  };
  for (const id of candidateIds) {
    try {
      const res =
        action === 'shortlist'
          ? await employerService.shortlistCandidateForJob(id, jobId)
          : await employerService.selectCandidateForJob(id, jobId);
      out.added.push(id);
      const unlock = res?.data?.cvUnlock;
      if (unlock?.used) out.unlocksUsed += 1;
      if (unlock?.contact) out.contacts[id] = unlock.contact;
    } catch (err) {
      if (isOutOfCvUnlocks(err)) {
        out.outOfUnlocks += 1;
      } else if ((err as ApiError | undefined)?.code === ANONYMOUS_CODE) {
        out.anonymous += 1;
      } else {
        out.failed += 1;
        out.firstError ??= (err as ApiError | undefined)?.message || null;
      }
    }
  }
  return out;
}

/** The message after adding several candidates to a job. */
export function bulkPipelineMessage(
  r: BulkPipelineResult,
  action: 'shortlist' | 'select',
): { text: string; ok: boolean } {
  const done = action === 'shortlist' ? 'shortlisted' : 'selected';
  const n = r.added.length;
  const parts: string[] = [];
  if (n > 0) {
    parts.push(
      `${n} candidate${n === 1 ? '' : 's'} ${done}` +
        (r.unlocksUsed > 0
          ? ` (${r.unlocksUsed} CV unlock${r.unlocksUsed === 1 ? '' : 's'} used)`
          : ''),
    );
  }
  if (r.outOfUnlocks > 0) {
    parts.push(`${r.outOfUnlocks} not added: no CV unlocks left for their locked contacts`);
  }
  if (r.anonymous > 0) {
    parts.push(
      `${r.anonymous} not added: anonymous, so ask ${r.anonymous === 1 ? 'them' : 'each'} to connect first`,
    );
  }
  if (r.failed > 0) {
    parts.push(`${r.failed} not added${r.firstError ? `: ${r.firstError}` : ''}`);
  }
  return { text: parts.join('. ') || 'Nothing changed', ok: n > 0 };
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
