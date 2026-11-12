'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Textarea from '@/components/ui/Textarea';

/**
 * Switching a company's webhook URL off (Super Admin → Webhooks): the reason
 * is shown to the company, in its settings and in the email it gets, and the
 * company can't switch the URL back on.
 */
export default function DisableDialog({
  url,
  isOpen,
  onClose,
  onConfirm,
  isLoading,
}: {
  url: string;
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void;
  isLoading?: boolean;
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Switch this webhook off"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            isLoading={isLoading}
            onClick={() => {
              if (reason.trim().length < 3) {
                setError('Say why: the company is shown it');
                return;
              }
              onConfirm(reason.trim());
            }}
          >
            Switch off
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-[var(--text-secondary)]">
          Nothing more is sent to <span className="font-mono break-all">{url}</span>, what waits for
          it is cancelled, and the company can’t switch it back on. Its owner and Integrations
          members are told by email, with the reason.
        </p>
        <Textarea
          label="Why"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          error={error}
          rows={3}
          maxLength={500}
          placeholder="e.g. It points at a site the company doesn't own."
        />
      </div>
    </Modal>
  );
}
