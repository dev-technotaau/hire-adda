'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Clock, ShieldCheck } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { useCandidateBadge } from '@/hooks/use-candidate-badge';
import { BADGE_WAITING_COPY, ID_CHECK_HREF } from '@/lib/candidate-badge';

/**
 * Right after a candidate buys a plan with the Verified badge: when their ID
 * isn't verified, the badge waits on the ID check, so say so and lead the
 * way there (lib/candidate-badge.ts). Once per order in this browser tab.
 */
export default function BadgeIdCheckModal({
  orderId,
  enabled,
}: {
  orderId: string;
  /** A paid order of a plan with the badge, just bought */
  enabled: boolean;
}) {
  const badge = useCandidateBadge();
  const storageKey = `badge-id-check-prompt:${orderId}`;
  const [closed, setClosed] = useState(() => {
    try {
      return sessionStorage.getItem(storageKey) === '1';
    } catch {
      return false;
    }
  });

  const close = () => {
    setClosed(true);
    try {
      sessionStorage.setItem(storageKey, '1');
    } catch {
      /* the prompt may then show again on reload */
    }
  };

  // The plan, not the live snapshot, decides: the entitlement may arrive a
  // moment after the order page
  const open =
    enabled && !closed && badge.isCandidate && !badge.isLoading && badge.idCheck !== 'verified';
  if (!open || badge.idCheck === 'verified') return null;

  const copy = BADGE_WAITING_COPY[badge.idCheck];
  const Icon = badge.idCheck === 'in_review' ? Clock : ShieldCheck;

  return (
    <Modal
      isOpen
      onClose={close}
      title={copy.title}
      size="sm"
      footer={
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="outline" onClick={close}>
            Later
          </Button>
          <Link
            href={badge.idCheck === 'none' ? ID_CHECK_HREF : '/candidate/verification'}
            onClick={close}
          >
            <Button>{copy.cta}</Button>
          </Link>
        </div>
      }
    >
      <div className="flex items-start gap-3">
        <Icon className="mt-0.5 h-6 w-6 shrink-0 text-[var(--primary)]" />
        <div className="space-y-2 text-sm text-[var(--text-secondary)]">
          <p className="font-medium text-[var(--text)]">Candidate Premium is active.</p>
          <p>{copy.body}</p>
        </div>
      </div>
    </Modal>
  );
}
