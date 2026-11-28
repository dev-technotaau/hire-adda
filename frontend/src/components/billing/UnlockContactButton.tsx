'use client';

import { useState } from 'react';
import { Mail, Phone, Lock, Crown, CheckCircle2, LockOpen } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { showToast } from '@/components/ui/Toast';
import { cvUnlockService, type UnlockResult } from '@/services/cv-unlock.service';
import { useEntitlements } from '@/hooks/use-entitlements';
import { useTeamContext } from '@/hooks/use-team-context';
import { useUpgradeModal } from '@/components/billing/UpgradeModal';
import type { ApiError } from '@/types/api';
import Tooltip from '@/components/ui/Tooltip';
import ConnectRequestButton from '@/components/candidate-search/ConnectRequestButton';
import { ANONYMOUS_CODE, type AnonymousMark, type ConnectStatus } from '@/types/anonymous-profile';

interface UnlockContactButtonProps {
  candidateId: string;
  /** When the button is rendered next to existing locked-state placeholders. */
  className?: string;
  /**
   * Compact mode for toolbars and list cards — a small inline button
   * instead of the full-width button + caption, and a slim "Unlocked"
   * chip after success instead of the contact reveal card (the parent
   * displays the contacts via `onUnlocked`).
   */
  compact?: boolean;
  /** Fired with the unlock result (also on cached re-unlocks). */
  onUnlocked?: (result: UnlockResult) => void;
  /**
   * The candidate is anonymous to this employer (the row's `anonymous`):
   * they're asked to connect instead (STAGE-FEATURES EP4), no unlock
   */
  anonymous?: AnonymousMark | null;
  /** The company's request to connect so far (the row's `connect`) */
  connect?: ConnectStatus | null;
}

/**
 * Reveals candidate email + phone after consuming 1 CV_UNLOCK quota unit.
 *
 * Behaviour:
 *   - When `feature.cv_db_access` not present → "Unlock contact" button that
 *     opens the upgrade modal pre-filled for `feature.contact_details`.
 *   - When CV_UNLOCK remaining = 0 → similar locked button → upgrade modal
 *     pre-filled for `feature.cv_db_access` (top-up via a CV plan), unless
 *     the plan has `feature.cv_unlock_unlimited`.
 *   - Else: button → backend POST → reveals contact (cached if already unlocked).
 *
 * Backend dedup: server returns `cached: true` if this employer has
 * unlocked this candidate before (or they applied) — no quota consumed.
 */
export default function UnlockContactButton({
  candidateId,
  className,
  compact = false,
  onUnlocked,
  anonymous = null,
  connect = null,
}: UnlockContactButtonProps) {
  const { hasFeature, remaining, refetch } = useEntitlements();
  const upgrade = useUpgradeModal();
  // On a team, spending the company's CV unlocks is "Unlock contacts"
  const canUnlock = useTeamContext().can('candidates.unlock');
  const [revealed, setRevealed] = useState<UnlockResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The server said they're anonymous (turned on since the page loaded)
  const [anonymousHit, setAnonymousHit] = useState(false);

  // An anonymous candidate: ask to connect, never unlock (STAGE-FEATURES EP4)
  if ((anonymous || anonymousHit) && !revealed) {
    return (
      <ConnectRequestButton
        candidateId={candidateId}
        label={anonymous?.label ?? null}
        status={connect}
        compact={compact}
        className={className}
      />
    );
  }

  if (!canUnlock && !revealed) {
    return (
      <Tooltip
        content="Your role doesn't include unlocking contacts. Ask the company's owner or an admin."
        inline={compact}
      >
        <span className={className}>
          <Button
            variant="outline"
            size="sm"
            className={compact ? 'whitespace-nowrap' : 'w-full whitespace-nowrap'}
            disabled
          >
            <Lock className="mr-1.5 h-3.5 w-3.5 flex-none" /> Unlock not in your role
          </Button>
        </span>
      </Tooltip>
    );
  }

  const noFeature = !hasFeature('feature.cv_db_access') && !hasFeature('feature.contact_details');
  // Unlimited unlocks (CV Enterprise) spend no credits and may have no pool
  const unlimited = hasFeature('feature.cv_unlock_unlimited');
  const noQuota = !unlimited && remaining('CV_UNLOCK') === 0 && !revealed;
  const cost = unlimited
    ? 'Included in your plan'
    : `Uses 1 CV unlock · ${remaining('CV_UNLOCK')} left`;

  if (noFeature || noQuota) {
    const featureForModal = noFeature ? 'feature.contact_details' : 'feature.cv_db_access';
    if (compact) {
      return (
        <span className={className}>
          <Button
            variant="primary"
            size="sm"
            className="whitespace-nowrap"
            onClick={() => upgrade.open({ feature: featureForModal })}
            tooltip={noFeature ? 'Upgrade required' : 'Quota exhausted — top up to continue'}
          >
            <Crown className="mr-1.5 h-3.5 w-3.5 flex-none" /> Unlock
          </Button>
          {upgrade.modal}
        </span>
      );
    }
    return (
      <div className={className}>
        <Button
          variant="primary"
          className="w-full whitespace-nowrap"
          onClick={() => upgrade.open({ feature: featureForModal })}
        >
          <Crown className="mr-2 h-4 w-4 flex-none" /> Unlock contact
        </Button>
        <p className="mt-1.5 text-center text-xs text-[var(--text-muted)]">
          {noFeature ? 'Upgrade required' : 'Quota exhausted — top up to continue'}
        </p>
        {upgrade.modal}
      </div>
    );
  }

  if (revealed) {
    if (compact) {
      return (
        <span
          className={`inline-flex items-center gap-1 rounded-full bg-green-100 px-2.5 py-1 text-xs font-semibold text-green-900 ${className ?? ''}`}
        >
          <CheckCircle2 className="h-3.5 w-3.5" /> Unlocked
        </span>
      );
    }
    return (
      <Card padding="md" className={`border-green-300 bg-green-50 ${className ?? ''}`}>
        <div className="flex items-start gap-2">
          <LockOpen className="mt-0.5 h-4 w-4 flex-none text-green-700" />
          <div className="text-sm">
            <p className="font-semibold text-green-900">
              Contact unlocked{revealed.cached ? ' (already used)' : ''}
            </p>
            <p className="mt-1 inline-flex items-center gap-1 text-green-900">
              <Mail className="h-3 w-3" />{' '}
              <a href={`mailto:${revealed.email}`} className="underline">
                {revealed.email}
              </a>
            </p>
            {revealed.phone && (
              <p className="mt-0.5 inline-flex items-center gap-1 text-green-900">
                <Phone className="h-3 w-3" />{' '}
                <a href={`tel:${revealed.phone}`} className="underline">
                  {revealed.phone}
                </a>
              </p>
            )}
          </div>
        </div>
      </Card>
    );
  }

  async function unlock() {
    setBusy(true);
    setError(null);
    try {
      const result = await cvUnlockService.unlock(candidateId);
      setRevealed(result);
      onUnlocked?.(result);
      if (compact) {
        showToast.success(
          result.cached
            ? 'Already unlocked — no credit used'
            : unlimited
              ? 'Contact unlocked'
              : 'Contact unlocked (1 CV unlock)',
        );
      }
      // Refresh entitlements snapshot so quota indicators update without waiting for socket
      void refetch();
    } catch (err) {
      const apiErr = err as unknown as ApiError;
      if (apiErr?.code === ANONYMOUS_CODE) {
        // They turned on their anonymous profile: ask to connect instead
        setAnonymousHit(true);
        showToast.info(
          'This candidate is anonymous. Ask to connect: nothing is spent unless they accept.',
        );
        return;
      }
      const message = apiErr?.message ?? 'Failed to unlock';
      setError(message);
      if (compact) showToast.error(message);
    } finally {
      setBusy(false);
    }
  }

  if (compact) {
    return (
      <span className={className}>
        <Button
          variant="primary"
          size="sm"
          className="whitespace-nowrap"
          onClick={() => void unlock()}
          isLoading={busy}
          disabled={busy}
          tooltip={cost}
        >
          <Lock className="mr-1.5 h-3.5 w-3.5 flex-none" /> Unlock
        </Button>
      </span>
    );
  }

  return (
    <div className={className}>
      <Button
        variant="primary"
        className="w-full whitespace-nowrap"
        onClick={() => void unlock()}
        isLoading={busy}
        disabled={busy}
      >
        <Lock className="mr-2 h-4 w-4 flex-none" /> Unlock contact
      </Button>
      <p className="mt-1.5 text-center text-xs text-[var(--text-muted)]">{cost}</p>
      {error && (
        <p className="mt-2 text-xs text-[var(--error)]" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
