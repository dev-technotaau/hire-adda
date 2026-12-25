'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import ReauthFields, { useReauthProof } from '@/components/auth/ReauthFields';
import { showToast } from '@/components/ui/Toast';
import { useAuth } from '@/hooks/use-auth';
import { settingsCardHref } from '@/lib/account-links';
import { formatDate } from '@/lib/utils';
import { accountService } from '@/services/account.service';
import type { ApiError } from '@/types/api';
import type { AccountDeletion } from '@/types/auth';

interface DeleteAccountDialogProps {
  isOpen: boolean;
  onClose: () => void;
  deletion: AccountDeletion;
  employer: boolean;
}

/** "Acme", "Acme and Zenith", "Acme, Zenith and Orbit" */
const listed = (names: string[]) =>
  names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** What stops the moment they confirm. */
function whatStops({ openJobs, teams, autopay }: AccountDeletion, employer: boolean): string[] {
  return [
    'You’re signed out on all your devices.',
    ...(employer ? [] : ['Employers can’t find you in the candidate search any more.']),
    ...(openJobs > 0
      ? [openJobs === 1 ? 'Your open job closes.' : `Your ${openJobs} open jobs close.`]
      : []),
    ...(teams.length > 0
      ? [`You leave the team at ${listed(teams)}. The company’s jobs and data stay with it.`]
      : []),
    ...(autopay ? ['Autopay stops, so nothing more is charged.'] : []),
  ];
}

/** What is deleted on the day. */
function whatGoes({ teams, companyPageStays }: AccountDeletion, employer: boolean): string {
  if (!employer) return 'Your profile, photo, resumes, applications, saved jobs and messages.';
  if (teams.length > 0) return 'Your account and your details.';
  if (companyPageStays) {
    return 'Your account, your job posts with the applications to them, and your messages. Your company page was on Hire Adda before you claimed it: it stays, as a page nobody has claimed.';
  }
  return 'Your account, your company page, your job posts with the applications to them, and your messages.';
}

/**
 * Deleting the account, confirmed with the password or a two-factor code (an
 * account with neither gets a code by email), as ending the other sessions
 * is: someone at a computer left open can't do it. It says what stops now,
 * what is deleted when, and what the law has us keep.
 */
export default function DeleteAccountDialog({
  isOpen,
  onClose,
  deletion,
  employer,
}: DeleteAccountDialogProps) {
  const { logout } = useAuth();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reauth = useReauthProof({
    enabled: isOpen,
    sendEmailCode: () => accountService.sendDeletionCode(),
    onAction: () => setError(null),
  });
  const { proof } = reauth;
  const day = formatDate(deletion.deletesAt, 'd MMM yyyy');

  const close = () => {
    if (submitting) return;
    reauth.reset();
    setError(null);
    onClose();
  };

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!proof || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await accountService.requestDeletion(proof);
      const on = formatDate(res.data?.deletesAt ?? deletion.deletesAt, 'd MMM yyyy');
      showToast.success(`Your account will be deleted on ${on}. Sign in before then to keep it.`);
      // Every session has ended, this one too: leave the signed-in pages
      await logout();
    } catch (err) {
      setError((err as ApiError).message || 'Your account could not be deleted. Please try again.');
      setSubmitting(false);
    }
  };

  const shownError = error ?? reauth.sendError;

  return (
    <Modal
      isOpen={isOpen}
      onClose={close}
      title="Delete Account"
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
          >
            Delete My Account
          </Button>
        </div>
      }
    >
      <form onSubmit={submit} className="space-y-4 text-sm text-[var(--text-secondary)]">
        <p>
          Your account will be deleted on <strong className="text-[var(--text)]">{day}</strong>.
          Until then you can sign in and keep it. After that it can&apos;t be brought back.
        </p>

        <div>
          <p className="font-medium text-[var(--text)]">What happens now</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {whatStops(deletion, employer).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>

        <div>
          <p className="font-medium text-[var(--text)]">What is deleted on {day}</p>
          <p className="mt-1">
            {whatGoes(deletion, employer)} The law has us keep any invoices and payment records, and
            a sealed copy of your registration details for 180 days.
          </p>
        </div>

        <p>
          Want a copy first?{' '}
          <Link
            href={settingsCardHref(employer ? 'EMPLOYER' : 'CANDIDATE', 'downloadData')}
            onClick={close}
            className="text-primary font-medium hover:underline"
          >
            Download your data
          </Link>
          .
        </p>

        <p>To confirm it&apos;s you, {reauth.prompt}.</p>
        <ReauthFields reauth={reauth} autoFocus={false} />

        {shownError && (
          <p role="alert" className="text-error">
            {shownError}
          </p>
        )}
      </form>
    </Modal>
  );
}
