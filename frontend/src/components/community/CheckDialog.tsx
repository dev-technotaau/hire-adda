'use client';

import Turnstile from '@/components/auth/Turnstile';
import Modal from '@/components/ui/Modal';

/**
 * A quick check that it's a person, after unusual use (docs/community-feed/
 * PLAN.md 8). What they were doing carries on once it passes.
 */
export default function CheckDialog({
  onPass,
  onClose,
}: {
  onPass: (token: string) => void;
  onClose: () => void;
}) {
  return (
    <Modal isOpen onClose={onClose} title="One quick check" size="sm">
      <p className="text-sm text-[var(--text-secondary)]">
        There has been a lot of activity from your network, so we need to check that you’re a
        person. It only takes a moment.
      </p>
      <div className="min-h-20">
        <Turnstile onSuccess={onPass} />
      </div>
    </Modal>
  );
}
