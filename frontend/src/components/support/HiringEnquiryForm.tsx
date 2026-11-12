'use client';

/**
 * Hiring enquiry form: an employer asking Hire Adda to help them hire.
 *
 * Used by the contact modal on employer and role-neutral pages, the
 * /hiring-enquiry page and the employer help centre. It is never offered
 * on candidate pages, and a signed-in candidate sees a note instead (the
 * API refuses candidates too). Submissions go to the hiring team's own
 * pipeline, not the support queue (helpdesk-implementation-plan.md D6).
 */

import { useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowLeft, Briefcase, CheckCircle2, Send } from 'lucide-react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/Textarea';
import Turnstile from '@/components/auth/Turnstile';
import { showToast } from '@/components/ui/Toast';
import { useAuthStore } from '@/store/auth.store';
import { hiringEnquiryService } from '@/services/hiring-enquiry.service';
import { captureSupportContext } from '@/lib/support-context';
import { cn } from '@/lib/utils';
import { apiFieldErrors } from '@/lib/form-errors';
import { ROUTES } from '@/constants/routes';
import { CALLBACK_WINDOW_OPTIONS } from '@/constants/support-categories';
import {
  COMPANY_SIZE_OPTIONS,
  ENQUIRY_SERVICE_OPTIONS,
  ENQUIRY_TIMELINE_OPTIONS,
  type EnquiryService,
  type EnquiryTimeline,
} from '@/types/hiring-enquiry';
import type { ApiError } from '@/types/api';
import { analytics } from '@/lib/analytics/track';
import { errorCodeOf, formFailed, formSucceeded } from '@/lib/analytics/funnel';

const FREE_MAIL =
  /@(gmail|googlemail|yahoo|ymail|outlook|hotmail|live|msn|icloud|aol|proton|protonmail|zoho|rediffmail|yandex|gmx)\./i;

const TURNSTILE_ON = Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);

type FieldErrors = Partial<Record<string, string>>;

interface HiringEnquiryFormProps {
  surface: 'hiring-enquiry-page' | 'hiring-enquiry-modal' | 'help-center';
  pageContext?: string;
  /** "Request a callback" wording: the phone and time come first */
  callbackFocus?: boolean;
  /** In the modal: back to the support form */
  onBack?: () => void;
  onSubmitted?: (enquiryNumber: string | null) => void;
  onClose?: () => void;
  className?: string;
}

export default function HiringEnquiryForm({
  surface,
  pageContext,
  callbackFocus,
  onBack,
  onSubmitted,
  onClose,
  className,
}: HiringEnquiryFormProps) {
  const user = useAuthStore((s) => s.user);
  const isEmployer = user?.role === 'EMPLOYER';
  const [form, setForm] = useState(() => ({
    contactName: user ? `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim() : '',
    email: user?.email ?? '',
    phone: user?.mobileNumber ?? '',
    designation: '',
    companyName:
      isEmployer &&
      user?.companyProfile?.companyName &&
      user.companyProfile.companyName !== 'My Company'
        ? user.companyProfile.companyName
        : '',
    companyWebsite: '',
    companySize: '',
    hiringFor: '',
    positions: '',
    locations: '',
    timeline: '' as '' | EnquiryTimeline,
    services: [] as EnquiryService[],
    message: '',
    callbackWindow: callbackFocus ? 'ANYTIME' : '',
    website: '',
  }));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  // A token is spent once the API has checked it, even when the send then
  // fails: a new key mounts a fresh check instead of a ticked, dead one
  const [turnstileKey, setTurnstileKey] = useState(0);
  const [done, setDone] = useState<{ number: string | null } | null>(null);

  const personalEmail = useMemo(() => FREE_MAIL.test(form.email), [form.email]);
  const set = (key: keyof typeof form, value: string | EnquiryService[]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  if (user && !isEmployer && user.role === 'CANDIDATE') {
    return (
      <div
        className={cn(
          'rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-4 text-sm',
          className,
        )}
      >
        Hiring enquiries are for employers. If you&apos;re hiring for a company, sign in with an
        employer account.
      </div>
    );
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const next: FieldErrors = {};
    if (form.contactName.trim().length < 2) next.contactName = 'Enter your name';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) next.email = 'Enter a valid email';
    if (!/^\+?[\d\s()-]{7,20}$/.test(form.phone.trim())) next.phone = 'Enter a valid phone number';
    if (form.companyName.trim().length < 2) next.companyName = 'Enter your company name';
    if (form.hiringFor.trim().length < 3) next.hiringFor = 'Tell us which roles you are hiring for';
    const positions = form.positions ? Number(form.positions) : undefined;
    if (positions !== undefined && (!Number.isInteger(positions) || positions < 1)) {
      next.positions = 'Enter a whole number';
    }
    if (!user && TURNSTILE_ON && !turnstileToken)
      next.turnstile = 'Please complete the check below';
    setErrors(next);
    if (Object.keys(next).length) {
      formFailed('hiring_enquiry', 'VALIDATION', { fields: Object.keys(next).length });
      return;
    }

    setSubmitting(true);
    try {
      const res = await hiringEnquiryService.create({
        contactName: form.contactName.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        designation: form.designation.trim() || undefined,
        companyName: form.companyName.trim(),
        companyWebsite: form.companyWebsite.trim() || undefined,
        companySize: form.companySize || undefined,
        hiringFor: form.hiringFor.trim(),
        positions,
        locations: form.locations
          .split(',')
          .map((l) => l.trim())
          .filter(Boolean)
          .slice(0, 10),
        timeline: form.timeline || undefined,
        services: form.services,
        message: form.message.trim() || undefined,
        preferredContact: 'PHONE',
        callbackWindow: (form.callbackWindow || undefined) as
          | 'MORNING'
          | 'AFTERNOON'
          | 'EVENING'
          | 'ANYTIME'
          | undefined,
        context: captureSupportContext({
          surface,
          context: pageContext,
          form: 'hiring-enquiry',
        }),
        website: form.website || undefined,
        ...(turnstileToken ? { 'cf-turnstile-response': turnstileToken } : {}),
      });
      setDone({ number: res.data.enquiryNumber });
      // Conversion: a hiring lead (the API records it too, same key)
      formSucceeded('hiring_enquiry');
      const enquiryId = (res.data as { id?: string | null }).id;
      analytics.track(
        {
          name: 'generate_lead',
          props: {
            kind: 'hiring_enquiry',
            ...(form.companySize ? { companySize: form.companySize } : {}),
            ...(positions ? { positions } : {}),
          },
        },
        {
          subject: 'hiring_enquiry',
          ...(enquiryId ? { dedupeKey: `generate_lead:hiring_enquiry:${enquiryId}` } : {}),
          userData: { email: form.email.trim(), phone: form.phone.trim() },
        },
      );
      onSubmitted?.(res.data.enquiryNumber);
    } catch (err) {
      formFailed('hiring_enquiry', errorCodeOf(err));
      const fields = apiFieldErrors(err);
      if (Object.keys(fields).length) setErrors(fields);
      showToast.error(
        (err as ApiError)?.message || "Your enquiry couldn't be sent. Please try again.",
      );
      setTurnstileToken('');
      setTurnstileKey((k) => k + 1);
    } finally {
      setSubmitting(false);
    }
  };

  if (done) {
    return (
      <div
        className={cn(
          'rounded-xl border border-[var(--success)] bg-[var(--success-light)] p-5',
          className,
        )}
      >
        <div className="flex items-start gap-3">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[var(--success)]" />
          <div className="space-y-2 text-sm">
            <p className="font-semibold text-[var(--success)]">Thanks, our hiring team has it.</p>
            {done.number && (
              <p className="text-[var(--text-secondary)]">
                Your reference is{' '}
                <span className="font-mono font-bold text-[var(--text)]">{done.number}</span>.
                We&apos;ve emailed you a copy.
              </p>
            )}
            <p className="text-[var(--text-secondary)]">
              A hiring specialist will call you
              {form.callbackWindow && form.callbackWindow !== 'ANYTIME'
                ? ` in the ${form.callbackWindow.toLowerCase()}`
                : ''}{' '}
              to understand the roles and suggest the fastest way to fill them.
            </p>
            <div className="flex flex-wrap gap-3 pt-1 text-xs">
              <Link
                href={ROUTES.BILLING.PRICING_EMPLOYER}
                className="text-primary underline underline-offset-2"
              >
                See employer plans
              </Link>
              {isEmployer && (
                <Link
                  href={ROUTES.EMPLOYER.POST_JOB}
                  className="text-primary underline underline-offset-2"
                >
                  Post a job now
                </Link>
              )}
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="text-[var(--text-muted)] hover:text-[var(--text)]"
                >
                  Close
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={submit}
      className={cn('space-y-4', className)}
      noValidate
      data-track-form="hiring_enquiry"
    >
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)] hover:text-[var(--text)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to support
        </button>
      )}
      <div className="bg-primary-light/50 flex items-start gap-3 rounded-lg p-3">
        <Briefcase className="text-primary mt-0.5 h-5 w-5 shrink-0" />
        <p className="text-sm text-[var(--text-secondary)]">
          {callbackFocus
            ? "Leave your number and what you're hiring for, and a hiring specialist will call you back."
            : 'Tell us about the roles. A hiring specialist will call you with the fastest way to fill them.'}
        </p>
      </div>

      {/* Honeypot: hidden from people, filled by bots */}
      <input
        type="text"
        name="website"
        value={form.website}
        onChange={(e) => set('website', e.target.value)}
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        className="absolute -left-[9999px] h-0 w-0 opacity-0"
      />

      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          label="Your name"
          value={form.contactName}
          onChange={(e) => set('contactName', e.target.value)}
          error={errors.contactName}
          required
          autoComplete="name"
        />
        <Input
          label="Phone"
          type="tel"
          value={form.phone}
          onChange={(e) => set('phone', e.target.value)}
          error={errors.phone}
          placeholder="+91 98765 43210"
          required
          autoComplete="tel"
        />
        <Input
          label="Work email"
          type="email"
          value={form.email}
          onChange={(e) => set('email', e.target.value)}
          error={errors.email}
          helperText={
            !errors.email && personalEmail
              ? 'A work email helps us recognise your company faster.'
              : undefined
          }
          required
          autoComplete="email"
          disabled={!!user}
        />
        <Input
          label="Your role (optional)"
          value={form.designation}
          onChange={(e) => set('designation', e.target.value)}
          placeholder="HR manager, founder…"
          autoComplete="organization-title"
        />
        <Input
          label="Company"
          value={form.companyName}
          onChange={(e) => set('companyName', e.target.value)}
          error={errors.companyName}
          required
          autoComplete="organization"
        />
        <Input
          label="Company website (optional)"
          value={form.companyWebsite}
          onChange={(e) => set('companyWebsite', e.target.value)}
          error={errors.companyWebsite}
          placeholder="acme.in"
        />
      </div>

      <Textarea
        label="Which roles are you hiring for?"
        rows={2}
        value={form.hiringFor}
        onChange={(e) => set('hiringFor', e.target.value)}
        error={errors.hiringFor}
        placeholder="e.g. 10 sales executives and 2 team leads"
        maxLength={500}
        required
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <Input
          label="Openings"
          type="number"
          min={1}
          value={form.positions}
          onChange={(e) => set('positions', e.target.value)}
          error={errors.positions}
          placeholder="12"
        />
        <Select
          label="When do you need them?"
          options={ENQUIRY_TIMELINE_OPTIONS}
          value={form.timeline}
          onChange={(v) => set('timeline', v)}
          placeholder="Choose"
        />
        <Select
          label="Company size"
          options={COMPANY_SIZE_OPTIONS}
          value={form.companySize}
          onChange={(v) => set('companySize', v)}
          placeholder="Choose"
        />
      </div>

      <Input
        label="Locations (optional)"
        value={form.locations}
        onChange={(e) => set('locations', e.target.value)}
        placeholder="Pune, Mumbai, remote"
        helperText="Separate cities with commas."
      />

      <div>
        <span className="mb-1.5 block text-sm font-medium text-[var(--text)]">
          What could help? (optional)
        </span>
        <div className="flex flex-wrap gap-2">
          {ENQUIRY_SERVICE_OPTIONS.map((s) => {
            const on = form.services.includes(s.value);
            return (
              <button
                key={s.value}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  set(
                    'services',
                    on ? form.services.filter((v) => v !== s.value) : [...form.services, s.value],
                  )
                }
                className={cn(
                  'rounded-full border px-3 py-1 text-xs transition-colors',
                  on
                    ? 'border-primary bg-primary text-white'
                    : 'hover:border-primary border-[var(--border)] bg-white text-[var(--text-secondary)]',
                )}
              >
                {s.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label="Best time to call"
          options={CALLBACK_WINDOW_OPTIONS}
          value={form.callbackWindow}
          onChange={(v) => set('callbackWindow', v)}
          placeholder="Any time"
        />
      </div>

      <Textarea
        label="Anything else? (optional)"
        rows={3}
        value={form.message}
        onChange={(e) => set('message', e.target.value)}
        maxLength={3000}
        placeholder="Budget, salary range, how you hire today…"
      />

      {!user && (
        <div>
          <Turnstile
            key={turnstileKey}
            onSuccess={(t) => {
              setTurnstileToken(t);
              setErrors((e) => ({ ...e, turnstile: undefined }));
            }}
            onExpire={() => setTurnstileToken('')}
            onError={() => setTurnstileToken('')}
          />
          {errors.turnstile && (
            <p className="mt-1 text-center text-xs text-[var(--error)]">{errors.turnstile}</p>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-4">
        <p className="text-xs text-[var(--text-muted)]">
          We&apos;ll only use these details to talk to you about hiring.
        </p>
        <Button type="submit" isLoading={submitting} leftIcon={<Send className="h-4 w-4" />}>
          {callbackFocus ? 'Request a callback' : 'Send enquiry'}
        </Button>
      </div>
    </form>
  );
}
