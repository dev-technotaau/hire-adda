'use client';

import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import { useAccountDeletion, useKeepAccount } from '@/hooks/use-account-deletion';
import { useAuth } from '@/hooks/use-auth';
import { formatDate } from '@/lib/utils';

/**
 * On every dashboard page of an account that is to be deleted: when, and
 * "Keep my account" (23 Dec 2026). Signing in is how they change their mind,
 * so it's the first thing they see.
 */
export default function AccountDeletionBanner() {
  const { user } = useAuth();
  const asked = Boolean(user?.deletionRequestedAt);
  const { data } = useAccountDeletion(asked);
  const keep = useKeepAccount();
  const [now] = useState(() => Date.now());

  if (!asked) return null;
  const deletesAt = data?.data?.deletesAt;
  // Past the day it is being deleted, and can't be kept any more
  const started = Boolean(deletesAt && new Date(deletesAt).getTime() <= now);

  return (
    <div
      role="region"
      aria-label="Your account will be deleted"
      className="mb-6 flex flex-col gap-3 rounded-xl border border-[var(--error)]/30 bg-[var(--error-light)] p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex min-w-0 items-start gap-3">
        <Trash2 className="text-error mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
        <div className="min-w-0">
          <p className="font-semibold text-[var(--text)]">
            {started
              ? 'Your account is being deleted now'
              : deletesAt
                ? `Your account will be deleted on ${formatDate(deletesAt, 'd MMM yyyy')}`
                : 'Your account will be deleted'}
          </p>
          {!started && (
            <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
              {user?.role === 'EMPLOYER'
                ? 'You can keep it until then. Jobs that were closed stay closed until you open them again.'
                : 'You can keep it until then. Employers can’t find you in the candidate search for now.'}
            </p>
          )}
        </div>
      </div>
      {!started && (
        <Button
          size="sm"
          className="shrink-0 self-start sm:self-auto"
          isLoading={keep.isPending}
          onClick={() => keep.mutate()}
        >
          Keep my account
        </Button>
      )}
    </div>
  );
}
