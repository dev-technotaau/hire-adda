'use client';

import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Skeleton from '@/components/ui/Skeleton';
import DeleteAccountDialog from '@/components/settings/DeleteAccountDialog';
import { useAccountDeletion, useKeepAccount } from '@/hooks/use-account-deletion';
import { useAuth } from '@/hooks/use-auth';
import { useScrollIntoViewIfTargeted } from '@/hooks/use-scroll-into-view-if-targeted';
import { SETTINGS_CARD_IDS } from '@/lib/account-links';
import { formatDate } from '@/lib/utils';

/**
 * Settings → Account → Danger Zone, for candidates and employers (one
 * component since 23 Dec 2026; the two pages had copies whose button only
 * said deletion wasn't available yet). Asking deletes the account 29 days
 * later; until then signing in and "Keep my account" takes it back. The
 * emails about it open this card (lib/account-links).
 */
export default function DeleteAccountCard() {
  const { user } = useAuth();
  const { data, isLoading, isError, refetch } = useAccountDeletion();
  const keep = useKeepAccount();
  const [asking, setAsking] = useState(false);
  useScrollIntoViewIfTargeted(SETTINGS_CARD_IDS.deleteAccount);

  const deletion = data?.data;
  const employer = user?.role === 'EMPLOYER';
  const whatGoes = !employer
    ? 'Deletes your account, profile, resumes and applications for good.'
    : deletion?.teams.length
      ? 'Deletes your account for good. The company’s jobs and data stay with it.'
      : deletion?.companyPageStays
        ? 'Deletes your account and your job posts for good. Your company page goes back to unclaimed.'
        : 'Deletes your account, your company page and your job posts for good.';
  // Past the day it is being deleted, and can't be kept any more
  const [now] = useState(() => Date.now());
  const started = Boolean(deletion?.requestedAt && new Date(deletion.deletesAt).getTime() <= now);

  return (
    <Card
      id={SETTINGS_CARD_IDS.deleteAccount}
      variant="bordered"
      className="border-opacity-30 scroll-mt-24 border-[var(--error)]"
    >
      <div className="mb-4 flex items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--error-light)]">
          <Trash2 className="text-error h-5 w-5" aria-hidden="true" />
        </div>
        <div>
          <h2 className="text-error text-lg font-semibold">Danger Zone</h2>
          <p className="text-sm text-[var(--text-secondary)]">
            Deleting your account, and everything in it
          </p>
        </div>
      </div>

      <div className="border-opacity-30 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--error)] p-4">
        {isLoading ? (
          <Skeleton className="h-10 w-full" />
        ) : isError || !deletion ? (
          <p className="text-sm text-[var(--text-secondary)]">
            Couldn&apos;t load this.{' '}
            <button
              type="button"
              onClick={() => void refetch()}
              className="text-primary hover:text-primary-hover cursor-pointer underline"
            >
              Try again
            </button>
          </p>
        ) : started ? (
          <p className="text-sm font-medium text-[var(--text)]">
            Your account is being deleted now.
          </p>
        ) : deletion.requestedAt ? (
          <>
            <div className="min-w-0 flex-1 basis-64">
              <p className="font-medium text-[var(--text)]">
                Your account will be deleted on {formatDate(deletion.deletesAt, 'd MMM yyyy')}
              </p>
              <p className="text-sm text-[var(--text-secondary)]">
                It can&apos;t be brought back after that. Changed your mind? Keep it.
              </p>
            </div>
            <Button size="sm" isLoading={keep.isPending} onClick={() => keep.mutate()}>
              Keep my account
            </Button>
          </>
        ) : (
          <>
            <div className="min-w-0 flex-1 basis-64">
              <p className="font-medium text-[var(--text)]">Delete Account</p>
              <p className="text-sm text-[var(--text-secondary)]">
                {whatGoes} If you ask today, you can change your mind until{' '}
                {formatDate(deletion.deletesAt, 'd MMM yyyy')}.
              </p>
              {deletion.blocked && (
                <p className="mt-1 text-sm text-amber-700">{deletion.blocked}</p>
              )}
            </div>
            <Button
              variant="destructive"
              size="sm"
              leftIcon={<Trash2 className="h-4 w-4" />}
              onClick={() => setAsking(true)}
              disabled={Boolean(deletion.blocked)}
            >
              Delete Account
            </Button>
          </>
        )}
      </div>

      {deletion && !deletion.requestedAt && (
        <DeleteAccountDialog
          isOpen={asking}
          onClose={() => setAsking(false)}
          deletion={deletion}
          employer={employer}
        />
      )}
    </Card>
  );
}
