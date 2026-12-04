'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, ExternalLink, ShieldAlert } from 'lucide-react';
import Button, { buttonVariants } from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Textarea from '@/components/ui/Textarea';
import { ROUTES } from '@/constants/routes';
import { errorMessage } from '@/lib/api';
import { postNumber } from '@/lib/community/format';
import { exactTime, shortDate } from '@/lib/community/india-time';
import type { PostChecks, PostIssue, PostStatus } from '@/types/community-admin';
import { ShareKit } from '../ShareKit';

/** The windows between pressing Post and the post going out (PLAN.md 6.2). */

const STATUS: Record<PostStatus, string> = {
  DRAFT: 'draft',
  SCHEDULED: 'scheduled',
  PUBLISHED: 'live',
  ARCHIVED: 'archived',
  TRASHED: 'in Trash',
};

/** What to look at before it goes out. None of these stop it. */
export function WarningsDialog({
  checks,
  confirmLabel,
  onConfirm,
  onClose,
}: {
  checks: PostChecks;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { duplicates } = checks;
  const others = checks.warnings.filter((w) => w.code !== 'DUPLICATE');
  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Check these first"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Go back
          </Button>
          <Button onClick={onConfirm}>{confirmLabel}</Button>
        </div>
      }
    >
      <div className="space-y-4 text-sm text-[var(--text)]">
        {duplicates.length > 0 && (
          <div className="rounded-lg bg-amber-50 p-3 text-amber-950">
            <p className="flex items-start gap-2 font-semibold">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              This looks like{' '}
              {duplicates.length === 1 ? 'an earlier post' : `${duplicates.length} earlier posts`}
            </p>
            <ul className="mt-2 space-y-1.5">
              {duplicates.map((post) => (
                <li key={post.id}>
                  <a
                    href={ROUTES.SUPER_ADMIN.COMMUNITY.POST(post.id)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium underline underline-offset-2"
                  >
                    {postNumber(post.number)}:{' '}
                    <span dir="auto" className="[overflow-wrap:anywhere]">
                      {post.headline}
                    </span>
                    <ExternalLink className="ml-1 inline h-3.5 w-3.5" aria-hidden="true" />
                    <span className="sr-only">(opens in a new tab)</span>
                  </a>{' '}
                  ({STATUS[post.status]}
                  {post.publishedAt ? `, posted ${shortDate(post.publishedAt)}` : ''})
                </li>
              ))}
            </ul>
          </div>
        )}
        {others.length > 0 && (
          <ul className="space-y-2">
            {others.map((warning) => (
              <li key={`${warning.code}-${warning.field}`} className="flex items-start gap-2">
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
                  aria-hidden="true"
                />
                <span className="[overflow-wrap:anywhere]">{warning.message}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}

/** A super admin publishes past the money or ID check, with a reason that's kept (D9). */
export function OverrideDialog({
  issues,
  confirmLabel,
  onConfirm,
  onClose,
}: {
  issues: PostIssue[];
  confirmLabel: string;
  /** The window stays open if it fails, with the reason */
  onConfirm: (reason: string) => Promise<void>;
  onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    if (reason.trim().length < 10) {
      setProblem('Write at least 10 characters.');
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      await onConfirm(reason.trim());
    } catch (err) {
      setProblem(errorMessage(err, 'It couldn’t be posted. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="This post is blocked"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Go back
          </Button>
          <Button variant="destructive" isLoading={busy} onClick={() => void confirm()}>
            {confirmLabel}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <ul className="space-y-2 rounded-lg bg-red-50 p-3 text-sm text-red-950">
          {issues.map((issue) => (
            <li key={issue.code} className="flex items-start gap-2">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="[overflow-wrap:anywhere]">{issue.message}</span>
            </li>
          ))}
        </ul>
        <p className="text-sm text-[var(--text-secondary)]">
          Posts that ask candidates for money, ID or bank details are usually scams. Only publish it
          if the check is wrong. Your name and reason are kept in the post’s history and the audit
          log, so don’t write anyone’s details here.
        </p>
        <Textarea
          label="Why is it safe to publish?"
          required
          rows={3}
          maxLength={500}
          showCount
          value={reason}
          error={problem ?? undefined}
          onChange={(e) => setReason(e.target.value)}
        />
      </div>
    </Modal>
  );
}

export interface Sent {
  kind: 'posted' | 'scheduled';
  id: string;
  number: number;
  scheduledAt: string | null;
  /** It should have been pinned, but three already are */
  pinFull: boolean;
}

/** It's out, or it's scheduled: what to do next. */
export function SentDialog({
  sent,
  pageOn,
  onNew,
  onClose,
}: {
  sent: Sent;
  pageOn: boolean;
  onNew: () => void;
  onClose: () => void;
}) {
  const posted = sent.kind === 'posted';
  const list = posted
    ? { href: ROUTES.SUPER_ADMIN.COMMUNITY.FEED, label: 'Go to Feed' }
    : { href: ROUTES.SUPER_ADMIN.COMMUNITY.SCHEDULED, label: 'Go to Scheduled' };
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={posted ? 'Your post is published' : 'Your post is scheduled'}
      size="lg"
      footer={
        <div className="flex justify-end gap-2">
          <Link href={list.href} className={buttonVariants({ variant: 'outline' })}>
            {list.label}
          </Link>
          <Button onClick={onNew}>Create another post</Button>
        </div>
      }
    >
      <div className="space-y-5">
        <div className="flex items-start gap-3 text-sm text-[var(--text)]" role="status">
          <CheckCircle2 className="h-6 w-6 shrink-0 text-emerald-700" aria-hidden="true" />
          <div className="space-y-1">
            <p>
              {posted
                ? pageOn
                  ? `${postNumber(sent.number)} is live on the Community Feed.`
                  : `${postNumber(sent.number)} is published, but the Community Feed is off. Visitors will see it once the feed is switched on.`
                : `${postNumber(sent.number)} will go out on ${
                    sent.scheduledAt ? exactTime(sent.scheduledAt) : 'the time you chose'
                  }.`}
            </p>
            {sent.pinFull && (
              <p className="text-amber-900">
                It isn’t pinned, because 3 posts already are. Unpin one on the Feed page first.
              </p>
            )}
          </div>
        </div>
        {posted && <ShareKit id={sent.id} number={sent.number} />}
      </div>
    </Modal>
  );
}
