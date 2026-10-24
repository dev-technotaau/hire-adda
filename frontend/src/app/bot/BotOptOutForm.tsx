'use client';

import { useState, type FormEvent } from 'react';
import { MailCheck } from 'lucide-react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import RadioGroup from '@/components/ui/Radio';
import Textarea from '@/components/ui/Textarea';
import Turnstile from '@/components/auth/Turnstile';
import { externalJobsService } from '@/services/external-jobs.service';
import type { ApiError } from '@/types/api';

/**
 * The /bot opt-out form (external-jobs-free-routes-scope.md §3.7). The
 * requester confirms their address by email first, so nobody can take down
 * another employer's jobs; a confirmed request from the company's own domain
 * is carried out at once, anything else within 24 hours.
 */

const NEEDS_CAPTCHA = Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);

const KINDS = [
  {
    value: 'OPT_OUT',
    label: 'Stop listing all our jobs',
    description: 'Removes every job from your company and keeps new ones off Hire Adda.',
  },
  {
    value: 'TAKEDOWN',
    label: 'Take down one job',
    description: 'Paste the job’s Hire Adda link in the message below.',
  },
];

export default function BotOptOutForm() {
  const [kind, setKind] = useState<'OPT_OUT' | 'TAKEDOWN'>('OPT_OUT');
  const [companyName, setCompanyName] = useState('');
  const [website, setWebsite] = useState('');
  const [requesterName, setRequesterName] = useState('');
  const [requesterEmail, setRequesterEmail] = useState('');
  const [message, setMessage] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (companyName.trim().length < 2) {
      setError('Give your company’s name');
      return;
    }
    if (!requesterEmail.trim()) {
      setError('Give your work email address');
      return;
    }
    if (NEEDS_CAPTCHA && !turnstileToken) {
      setError('Complete the check above the button');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await externalJobsService.botOptOut(
        {
          kind,
          companyName: companyName.trim(),
          website: website.trim() || undefined,
          requesterName: requesterName.trim() || undefined,
          requesterEmail: requesterEmail.trim(),
          message: message.trim() || undefined,
        },
        turnstileToken || undefined,
      );
      setSentTo(requesterEmail.trim());
    } catch (err) {
      setError((err as ApiError)?.message ?? 'We couldn’t send your request. Please try again.');
      // Tokens are single-use: the widget challenges again before a retry.
      setTurnstileToken('');
    } finally {
      setSubmitting(false);
    }
  };

  if (sentTo) {
    return (
      <div className="flex items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-5">
        <MailCheck className="mt-0.5 h-6 w-6 shrink-0 text-[var(--success)]" />
        <div className="space-y-1 text-sm text-[var(--text-secondary)]">
          <p className="font-semibold text-[var(--text)]">Check your inbox</p>
          <p>
            If <span className="font-medium text-[var(--text)]">{sentTo}</span> can receive mail, a
            confirmation link is on its way. It works for 7 days.
          </p>
          <p>
            Confirmed requests from your company&apos;s own domain take effect at once. Others are
            checked by our team within 24 hours.
          </p>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <RadioGroup
        name="optout-kind"
        options={KINDS}
        value={kind}
        onChange={(v) => setKind(v as 'OPT_OUT' | 'TAKEDOWN')}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="Company name"
          value={companyName}
          onChange={(e) => setCompanyName(e.target.value)}
          maxLength={200}
          required
        />
        <Input
          label="Company website (optional)"
          value={website}
          onChange={(e) => setWebsite(e.target.value)}
          placeholder="acme.com"
          maxLength={500}
          inputMode="url"
        />
        <Input
          label="Your name (optional)"
          value={requesterName}
          onChange={(e) => setRequesterName(e.target.value)}
          maxLength={200}
          autoComplete="name"
        />
        <Input
          label="Your work email"
          type="email"
          value={requesterEmail}
          onChange={(e) => setRequesterEmail(e.target.value)}
          maxLength={200}
          autoComplete="email"
          helperText="An address on your company's domain is acted on fastest."
          required
        />
      </div>
      <Textarea
        label={kind === 'TAKEDOWN' ? 'Which job, and why' : 'Anything else (optional)'}
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        maxLength={5000}
        rows={4}
        showCount
      />
      <Turnstile
        onSuccess={setTurnstileToken}
        onError={() => setTurnstileToken('')}
        onExpire={() => setTurnstileToken('')}
      />
      {error && (
        <p className="text-error text-sm" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" isLoading={submitting}>
        Send request
      </Button>
    </form>
  );
}
