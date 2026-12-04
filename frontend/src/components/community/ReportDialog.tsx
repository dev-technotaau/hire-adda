'use client';

import { useId, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import Turnstile from '@/components/auth/Turnstile';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import Textarea from '@/components/ui/Textarea';
import { formFailed, formSucceeded } from '@/lib/analytics/funnel';
import { communityApi, CommunityError } from '@/lib/community/api';
import { postNumber } from '@/lib/community/format';
import type { CommunityPost, ReportReason } from '@/lib/community/types';
import { newVisitorCode } from '@/lib/community/visitor';

/**
 * Report a post, or ask for your details to be removed from it (docs/
 * community-feed/PLAN.md 6.9). Nobody needs an account. A removal request
 * needs an email address, so staff can reply.
 */

export const REPORT_REASONS: Array<{ value: ReportReason; label: string }> = [
  { value: 'ASKS_FOR_MONEY', label: 'It asks for money' },
  { value: 'LOOKS_FAKE', label: 'It looks fake' },
  { value: 'WRONG_DETAILS', label: 'The details are wrong' },
  { value: 'ALREADY_FILLED', label: 'The job is already filled' },
  { value: 'OFFENSIVE', label: 'It’s offensive' },
  { value: 'REMOVE_DETAILS', label: 'It has my details, and I want them removed' },
  { value: 'OTHER', label: 'Something else' },
];

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Its name in the form reports (backend tracking/catalog.ts) */
const FORM = 'community_report';

/** Whether Cloudflare's check is set up here (it isn't on a developer's computer) */
const HAS_CHECK = Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);

export default function ReportDialog({
  post,
  reason: first,
  onClose,
}: {
  post: CommunityPost;
  /** Already chosen: "Ask to remove my details", or "Looks fake" */
  reason: ReportReason | null;
  onClose: () => void;
}) {
  const group = useId();
  const errorId = useId();
  const [reason, setReason] = useState<ReportReason | null>(first);
  const [details, setDetails] = useState('');
  const [email, setEmail] = useState('');
  const [check, setCheck] = useState('');
  const [checkKey, setCheckKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const removal = reason === 'REMOVE_DETAILS';

  const submit = async () => {
    const mail = email.trim();
    if (!reason) return setProblem('Choose what’s wrong with the post.');
    if (removal && !details.trim()) {
      return setProblem('Say which details to remove, so we can find them.');
    }
    if (removal && !mail) return setProblem('Enter your email, so we can reply to you.');
    if (mail && !EMAIL.test(mail)) return setProblem('Check your email address.');
    if (HAS_CHECK && !check) return setProblem('Wait for the check below to finish.');
    setProblem(null);
    setBusy(true);
    try {
      await communityApi.report(
        post.id,
        { visitor: newVisitorCode(), reason, details: details.trim(), email: mail },
        check,
      );
      formSucceeded(FORM, { reason });
      setSent(true);
    } catch (err) {
      formFailed(FORM, (err instanceof CommunityError && err.code) || 'FAILED');
      setProblem((err as Error).message);
      // Each check can be used only once
      setCheck('');
      setCheckKey((key) => key + 1);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={
        sent ? 'Thank you' : first === 'REMOVE_DETAILS' ? 'Remove my details' : 'Report this post'
      }
      trackForm={FORM}
      footer={
        <div className="flex justify-end gap-2">
          {sent ? (
            <Button onClick={onClose}>Close</Button>
          ) : (
            <>
              <Button variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button isLoading={busy} onClick={() => void submit()}>
                {removal ? 'Send request' : 'Send report'}
              </Button>
            </>
          )}
        </div>
      }
    >
      {sent ? (
        <div className="flex gap-3 text-sm text-[var(--text-secondary)]" role="status">
          <CheckCircle2 className="h-6 w-6 shrink-0 text-emerald-700" aria-hidden="true" />
          <div className="space-y-2">
            <p>
              {removal
                ? 'We’ve got your request. We’ll check it, then reply by email.'
                : 'We’ve got your report, and our team will look into it.'}
            </p>
            {!removal && <p>If anyone asks you to pay for a job, don’t pay them.</p>}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-[var(--text-secondary)]">
            <span className="font-semibold text-[var(--text)]">{postNumber(post.number)}</span>:{' '}
            <span dir="auto" className="[overflow-wrap:anywhere]">
              {post.title}
            </span>
          </p>
          <fieldset>
            <legend className="mb-1 text-sm font-medium text-[var(--text)]">
              What’s wrong with it?
            </legend>
            {REPORT_REASONS.map((r) => (
              <label
                key={r.value}
                className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-1 text-sm text-[var(--text)] hover:bg-[var(--bg-secondary)] sm:pointer-fine:min-h-9"
              >
                <input
                  type="radio"
                  name={group}
                  className="accent-primary h-4 w-4 shrink-0"
                  checked={reason === r.value}
                  onChange={() => {
                    setReason(r.value);
                    setProblem(null);
                  }}
                />
                {r.label}
              </label>
            ))}
          </fieldset>
          <Textarea
            label={removal ? 'Which details should we remove?' : 'More details (optional)'}
            required={removal}
            value={details}
            maxLength={1_000}
            showCount
            rows={3}
            onChange={(e) => setDetails(e.target.value)}
          />
          <Input
            label={removal ? 'Your email' : 'Your email (optional)'}
            type="email"
            autoComplete="email"
            required={removal}
            value={email}
            maxLength={160}
            helperText={
              removal
                ? 'We’ll use it only to reply to this request.'
                : 'Only if you’d like us to reply.'
            }
            onChange={(e) => setEmail(e.target.value)}
          />
          <Turnstile key={checkKey} onSuccess={setCheck} onExpire={() => setCheck('')} />
          <p id={errorId} role="alert" className="text-error text-sm empty:hidden">
            {problem}
          </p>
        </div>
      )}
    </Modal>
  );
}
