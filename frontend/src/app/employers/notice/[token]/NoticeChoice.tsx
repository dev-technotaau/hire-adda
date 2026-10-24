'use client';

import { useState, type ReactNode } from 'react';
import { CheckCircle2, ThumbsUp, XCircle } from 'lucide-react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/Textarea';
import { cn } from '@/lib/utils';
import { externalJobsService, type NoticeSummary } from '@/services/external-jobs.service';
import type { ApiError } from '@/types/api';

/**
 * The employer's two answers to a notice (§3.7). The email's
 * one-click links open this page with the answer chosen; it still takes a
 * click here, so a mail scanner that opens links can't answer for them.
 */

type Choice = 'opt-out' | 'consent';

interface Props {
  token: string;
  summary: NoticeSummary;
  preselected: Choice | null;
}

export default function NoticeChoice({ token, summary, preselected }: Props) {
  const [status, setStatus] = useState(summary.status);
  const [focus, setFocus] = useState<Choice | null>(preselected);
  const [name, setName] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState<Choice | null>(null);
  const [error, setError] = useState<string | null>(null);

  const choose = async (choice: Choice) => {
    setBusy(choice);
    setError(null);
    try {
      const result = await externalJobsService.noticeChoice(token, {
        choice,
        name: name.trim() || undefined,
        reason: reason.trim() || undefined,
      });
      setStatus(result.status);
    } catch (err) {
      setError((err as ApiError)?.message ?? 'We couldn’t record your answer. Please try again.');
    } finally {
      setBusy(null);
    }
  };

  if (status === 'opted_out') {
    return (
      <Outcome
        icon={<XCircle className="h-6 w-6 text-[var(--text-muted)]" />}
        title="You’ve opted out"
      >
        We&apos;ve removed {summary.company}&apos;s jobs and company page from Hire Adda and
        won&apos;t list new jobs. Changed your mind? Write to{' '}
        <a href="mailto:takedown@hireadda.in" className="text-primary font-medium hover:underline">
          takedown@hireadda.in
        </a>
        .
      </Outcome>
    );
  }
  if (status === 'consented') {
    return (
      <Outcome icon={<CheckCircle2 className="h-6 w-6 text-[var(--success)]" />} title="Thank you">
        {summary.company}&apos;s jobs are listed with your consent, with full details: candidates
        apply on your own site, and the jobs can appear in Google&apos;s job search results. You can
        opt out at any time from this page.
        <div className="mt-4">
          <Button
            variant="outline"
            size="sm"
            isLoading={busy === 'opt-out'}
            onClick={() => choose('opt-out')}
          >
            Opt out instead
          </Button>
        </div>
        {error && (
          <p className="text-error mt-2 text-sm" role="alert">
            {error}
          </p>
        )}
      </Outcome>
    );
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-4 md:grid-cols-2">
        <section
          className={cn(
            'rounded-xl border p-5 transition-colors',
            focus === 'opt-out'
              ? 'border-primary ring-primary/20 ring-2'
              : 'border-[var(--border)]',
          )}
          onFocusCapture={() => setFocus('opt-out')}
        >
          <XCircle className="h-5 w-5 text-[var(--text-muted)]" />
          <h2 className="mt-2 font-semibold text-[var(--text)]">Don&apos;t list our jobs</h2>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            We remove your jobs and your company page from Hire Adda, and keep new jobs off, from
            every source.
          </p>
          <Button
            className="mt-4"
            variant={focus === 'opt-out' ? 'primary' : 'outline'}
            isLoading={busy === 'opt-out'}
            disabled={busy !== null}
            onClick={() => choose('opt-out')}
          >
            Opt out
          </Button>
        </section>
        <section
          className={cn(
            'rounded-xl border p-5 transition-colors',
            focus === 'consent'
              ? 'border-primary ring-primary/20 ring-2'
              : 'border-[var(--border)]',
          )}
          onFocusCapture={() => setFocus('consent')}
        >
          <ThumbsUp className="text-primary h-5 w-5" />
          <h2 className="mt-2 font-semibold text-[var(--text)]">Yes, list our jobs</h2>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Your jobs show full details and can appear in Google&apos;s job search results.
            Candidates still apply on your own site.
          </p>
          <Button
            className="mt-4"
            variant={focus === 'consent' ? 'primary' : 'outline'}
            isLoading={busy === 'consent'}
            disabled={busy !== null}
            onClick={() => choose('consent')}
          >
            I agree
          </Button>
        </section>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Input
          label="Your name (optional)"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={200}
          autoComplete="name"
        />
        <Textarea
          label="Anything you'd like us to know (optional)"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={1000}
          rows={2}
        />
      </div>
      {error && (
        <p className="text-error text-sm" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function Outcome({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-5">
      <span className="mt-0.5 shrink-0">{icon}</span>
      <div className="text-sm text-[var(--text-secondary)]">
        <p className="font-semibold text-[var(--text)]">{title}</p>
        <div className="mt-1">{children}</div>
      </div>
    </div>
  );
}
