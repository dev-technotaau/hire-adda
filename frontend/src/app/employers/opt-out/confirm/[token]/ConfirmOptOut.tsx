'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Clock, Info } from 'lucide-react';
import Button from '@/components/ui/Button';
import { externalJobsService } from '@/services/external-jobs.service';
import type { ApiError } from '@/types/api';

/**
 * Confirming a /bot opt-out request from the emailed link. It takes a click,
 * so a mail scanner that opens links can't confirm a request on its own.
 */

type Result = { status: string; boards: number };

export default function ConfirmOptOut({ token }: { token: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      setResult(await externalJobsService.confirmOptOut(token));
    } catch (err) {
      setError((err as ApiError)?.message ?? 'We couldn’t confirm your request. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  if (result) {
    const { icon, title, body } = describe(result);
    return (
      <div className="flex items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-5">
        <span className="mt-0.5 shrink-0">{icon}</span>
        <div className="space-y-1 text-sm text-[var(--text-secondary)]">
          <p className="font-semibold text-[var(--text)]">{title}</p>
          <p>{body}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-[var(--text-secondary)]">
        Confirm that you asked Hire Adda to stop listing your company&apos;s jobs (or to take one
        down). If you didn&apos;t ask, close this page and nothing happens.
      </p>
      <Button onClick={confirm} isLoading={busy}>
        Confirm my request
      </Button>
      {error && (
        <p className="text-error text-sm" role="alert">
          {error}{' '}
          <Link href="/bot#opt-out" className="text-primary font-medium hover:underline">
            Send a new request
          </Link>
        </p>
      )}
    </div>
  );
}

function describe(result: Result) {
  switch (result.status) {
    case 'ACTIONED':
      return {
        icon: <CheckCircle2 className="h-6 w-6 text-[var(--success)]" />,
        title: 'Done',
        body:
          result.boards > 0
            ? `We’ve removed your company’s jobs (${result.boards} ${result.boards === 1 ? 'job board' : 'job boards'}) and will keep new ones off Hire Adda.`
            : 'None of your jobs were listed. We’ve blocked your domain so none will be.',
      };
    case 'OPEN':
      return {
        icon: <Clock className="text-primary h-6 w-6" />,
        title: 'Confirmed',
        body: 'Our team will check your request and act on it within 24 hours.',
      };
    default:
      return {
        icon: <Info className="h-6 w-6 text-[var(--text-muted)]" />,
        title: 'This request is closed',
        body: 'It was already handled. Write to takedown@hireadda.in if you still need help.',
      };
  }
}
