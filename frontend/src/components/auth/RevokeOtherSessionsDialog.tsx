'use client';

import { useState, type FormEvent } from 'react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import ReauthFields, { useReauthProof } from '@/components/auth/ReauthFields';
import { sessionService } from '@/services/session.service';
import type { ApiError } from '@/types/api';

interface RevokeOtherSessionsDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /** Called once the other sessions are revoked (the dialog has reset itself). */
  onRevoked: () => void;
}

/**
 * "Revoke All Other Sessions", confirmed with the password or a two-factor
 * code (an account with neither gets a code by email): someone who has taken
 * over one session mustn't be able to sign the owner out everywhere else.
 * The proof's inputs are components/auth/ReauthFields, shared with adding or
 * changing the mobile number.
 */
export default function RevokeOtherSessionsDialog({
  isOpen,
  onClose,
  onRevoked,
}: RevokeOtherSessionsDialogProps) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reauth = useReauthProof({
    enabled: isOpen,
    sendEmailCode: () => sessionService.sendReauthEmailCode(),
    onAction: () => setError(null),
  });
  const { proof } = reauth;

  const reset = () => {
    reauth.reset();
    setError(null);
  };

  const close = () => {
    if (submitting) return;
    reset();
    onClose();
  };

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!proof || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await sessionService.revokeAllSessions(proof);
      reset();
      onRevoked();
    } catch (err) {
      setError((err as ApiError).message || 'Could not revoke your other sessions.');
    } finally {
      setSubmitting(false);
    }
  };

  const shownError = error ?? reauth.sendError;

  return (
    <Modal
      isOpen={isOpen}
      onClose={close}
      title="Revoke All Other Sessions"
      size="sm"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={close} disabled={submitting}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={() => void submit()}
            isLoading={submitting}
            disabled={!proof}
            tooltip="Sign out every other device"
          >
            Revoke All
          </Button>
        </div>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-[var(--text-secondary)]">
          All your other devices will be signed out immediately. To confirm it&apos;s you,{' '}
          {reauth.prompt}.
        </p>

        <ReauthFields reauth={reauth} />

        {shownError && <p className="text-error text-sm">{shownError}</p>}
      </form>
    </Modal>
  );
}
