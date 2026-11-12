'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CheckCircle2 } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import RadioGroup from '@/components/ui/Radio';
import Textarea from '@/components/ui/Textarea';
import Turnstile from '@/components/auth/Turnstile';
import { useAuth } from '@/hooks/use-auth';
import { externalJobsService, type JobReportReason } from '@/services/external-jobs.service';
import type { ApiError } from '@/types/api';
import { errorCodeOf, formFailed, formSucceeded } from '@/lib/analytics/funnel';

/**
 * "Report this job" (external-jobs-free-routes-scope.md §3.11): a closed
 * posting, a dead link, a scam or a fee, a duplicate, wrong details, or the
 * employer asking for it to come down. Signed-in candidates report straight
 * away; guests leave an email address and pass the Turnstile check.
 */

const REASONS: Array<{ value: JobReportReason; label: string; description?: string }> = [
  { value: 'CLOSED', label: 'The job is closed or already filled' },
  { value: 'BROKEN_LINK', label: "The apply link doesn't work" },
  { value: 'SCAM', label: 'It looks like a scam' },
  {
    value: 'FEE_REQUESTED',
    label: 'I was asked to pay a fee',
    description: 'Genuine employers never charge to apply or to hire.',
  },
  { value: 'DUPLICATE', label: "It's listed more than once" },
  {
    value: 'WRONG_DETAILS',
    label: 'The details are wrong',
    description: 'Salary, location, company or job type.',
  },
  { value: 'RIGHTS_HOLDER', label: "I'm the employer and want it taken down" },
  { value: 'OTHER', label: 'Something else' },
];

interface Props {
  jobId: string;
  jobTitle: string;
  isOpen: boolean;
  onClose: () => void;
}

export default function ReportJobModal({ jobId, jobTitle, isOpen, onClose }: Props) {
  const { isAuthenticated } = useAuth();
  const [reason, setReason] = useState<JobReportReason | ''>('');
  const [note, setNote] = useState('');
  const [email, setEmail] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ hidden: boolean } | null>(null);

  const close = () => {
    onClose();
    // Start afresh next time, once the dialog has gone.
    if (done) {
      setDone(null);
      setReason('');
      setNote('');
    }
    setError(null);
  };

  const submit = async () => {
    if (!reason) {
      formFailed('report', 'VALIDATION', { about: 'job' });
      setError('Choose what is wrong with this job');
      return;
    }
    if (!isAuthenticated && !email.trim()) {
      formFailed('report', 'VALIDATION', { about: 'job' });
      setError('Give your email address so we can follow up');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await externalJobsService.report(
        jobId,
        {
          reason,
          note: note.trim() || undefined,
          reporterEmail: isAuthenticated ? undefined : email.trim(),
        },
        turnstileToken || undefined,
      );
      setDone({ hidden: result.hidden });
      formSucceeded('report', { about: 'job', reason });
    } catch (err) {
      formFailed('report', errorCodeOf(err), { about: 'job' });
      setError((err as ApiError)?.message ?? "We couldn't send your report. Please try again.");
      // Tokens are single-use: the widget challenges again before a retry.
      setTurnstileToken('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={close}
      title={done ? 'Thanks for telling us' : 'Report this job'}
      size="md"
      trackForm="report"
      footer={
        done ? (
          <Button onClick={close}>Close</Button>
        ) : (
          <>
            <Button variant="ghost" onClick={close} disabled={submitting}>
              Cancel
            </Button>
            <Button onClick={submit} isLoading={submitting} disabled={!reason}>
              Send report
            </Button>
          </>
        )
      }
    >
      {done ? (
        <div className="flex items-start gap-3">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[var(--success)]" />
          <div className="space-y-2 text-sm text-[var(--text-secondary)]">
            <p>
              {done.hidden
                ? "We've taken this job down while we check it."
                : 'Our team will check this job and act on it.'}
            </p>
            {reason === 'FEE_REQUESTED' || reason === 'SCAM' ? (
              <p>
                Don&apos;t pay anyone or share bank details for a job. Genuine employers never ask.
              </p>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-[var(--text-secondary)]">
            What&apos;s wrong with{' '}
            <span className="font-medium text-[var(--text)]">{jobTitle}</span>?
          </p>
          <RadioGroup
            name="report-reason"
            options={REASONS}
            value={reason}
            onChange={(v) => setReason(v as JobReportReason)}
          />
          {reason === 'RIGHTS_HOLDER' && (
            <p className="rounded-lg bg-[var(--bg-secondary)] p-3 text-xs text-[var(--text-secondary)]">
              To stop us listing any of your company&apos;s jobs, use the{' '}
              <Link href="/bot" className="text-primary font-medium hover:underline">
                employer opt-out form
              </Link>{' '}
              instead.
            </p>
          )}
          <Textarea
            label="Anything we should know? (optional)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={2000}
            rows={3}
            showCount
          />
          {!isAuthenticated && (
            <>
              <Input
                label="Your email address"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                helperText="Only to follow up on this report."
                required
              />
              <Turnstile
                onSuccess={setTurnstileToken}
                onError={() => setTurnstileToken('')}
                onExpire={() => setTurnstileToken('')}
              />
            </>
          )}
          {error && (
            <p className="text-error text-sm" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}
