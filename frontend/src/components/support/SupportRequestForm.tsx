'use client';

/**
 * The help desk form, shared by the /contact page, the contact modal (auth
 * pages, pricing, onboarding, dashboards) and the help centres.
 *
 *  · Signed in: the ticket goes on the account (it shows in the help
 *    centre); name and email come from the account.
 *  · Signed out: a guest ticket, behind Turnstile and a honeypot; the
 *    reply carries a link that opens the ticket without an account.
 *  · Every submission records the page it came from, the page before it
 *    and the browser (lib/support-context.ts).
 *  · Screenshots and files: upload, drop, paste or capture the screen.
 *  · While typing, matching FAQ answers appear first, so a question can
 *    be answered before a ticket exists.
 *  · Categories are the slice for the audience (a signed-in account gets
 *    its own role's topics); employer and role-neutral pages also offer
 *    "Hiring enquiry", which opens the hiring team's own form (never
 *    offered on candidate pages or to signed-in candidates).
 */

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Briefcase, CheckCircle2, ChevronDown, Lightbulb, PhoneCall, Send } from 'lucide-react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/Textarea';
import Turnstile from '@/components/auth/Turnstile';
import { showToast } from '@/components/ui/Toast';
import { useAuthStore } from '@/store/auth.store';
import { ticketService } from '@/services/ticket.service';
import { captureSupportContext } from '@/lib/support-context';
import { searchFaqs } from '@/lib/faq-search';
import { apiFieldErrors } from '@/lib/form-errors';
import { cn } from '@/lib/utils';
import { ROUTES } from '@/constants/routes';
import {
  CALLBACK_WINDOW_OPTIONS,
  categoryHint,
  categoryOptionsFor,
} from '@/constants/support-categories';
import SupportAttachmentInput, {
  GUEST_ATTACHMENT_LIMITS,
  SIGNED_IN_ATTACHMENT_LIMITS,
} from './SupportAttachmentInput';
import HiringEnquiryForm from './HiringEnquiryForm';
import type { FaqAudience } from '@/data/faqs';
import type { ApiError } from '@/types/api';
import { analytics } from '@/lib/analytics/track';
import { errorCodeOf, formFailed, formSucceeded } from '@/lib/analytics/funnel';
import type { CallbackWindow, PendingAttachment, TicketCategory } from '@/types/ticket';

const HIRING_OPTION = '__HIRING_ENQUIRY__';
const TURNSTILE_ON = Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);

export interface SubmittedTicket {
  ticketId: string | null;
  ticketNumber: string | null;
  trackUrl?: string;
}

interface SupportRequestFormProps {
  surface: 'contact-page' | 'contact-modal' | 'help-center';
  /** The page the form sits on: login-employer, pricing-candidate, dashboard-employer… */
  pageContext?: string;
  audience: 'candidate' | 'employer' | 'all';
  /** "callback": the phone number and a time to call come first and are required */
  mode?: 'contact' | 'callback';
  defaultCategory?: TicketCategory;
  /** Offer "Hiring enquiry" (employer and role-neutral pages only) */
  allowHiringEnquiry?: boolean;
  /** Handle "Hiring enquiry" yourself (the modal swaps views); otherwise it opens inline */
  onChooseHiringEnquiry?: () => void;
  onSubmitted?: (result: SubmittedTicket) => void;
  /** Hide a modal while the screen is captured */
  onCaptureStart?: () => void;
  onCaptureEnd?: () => void;
  onClose?: () => void;
  className?: string;
}

export default function SupportRequestForm({
  surface,
  pageContext,
  audience,
  mode = 'contact',
  defaultCategory = 'GENERAL',
  allowHiringEnquiry = false,
  onChooseHiringEnquiry,
  onSubmitted,
  onCaptureStart,
  onCaptureEnd,
  onClose,
  className,
}: SupportRequestFormProps) {
  const user = useAuthStore((s) => s.user);
  const signedIn = !!user;
  const formRef = useRef<HTMLFormElement>(null);
  const callback = mode === 'callback';

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState(callback ? 'Please call me back' : '');
  const [message, setMessage] = useState('');
  const [category, setCategory] = useState<TicketCategory>(defaultCategory);
  const [wantsCall, setWantsCall] = useState(callback);
  const [phone, setPhone] = useState('');
  const [callbackWindow, setCallbackWindow] = useState<CallbackWindow>('ANYTIME');
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [turnstileToken, setTurnstileToken] = useState('');
  // A token is spent once the API has checked it, even when the send then
  // fails: a new key mounts a fresh check instead of a ticked, dead one
  const [turnstileKey, setTurnstileKey] = useState(0);
  const [honeypot, setHoneypot] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<SubmittedTicket | null>(null);
  const [showEnquiry, setShowEnquiry] = useState(false);
  const [openFaq, setOpenFaq] = useState<string | null>(null);
  const [searchText, setSearchText] = useState('');

  // The account fills in who is asking; a session that appears after mount is picked up too
  useEffect(() => {
    if (!user) return;
    setName(`${user.firstName ?? ''} ${user.lastName ?? ''}`.trim());
    setEmail(user.email);
    if (user.mobileNumber) setPhone((p) => p || user.mobileNumber || '');
  }, [user]);

  // FAQ answers follow the text, a beat after typing stops
  useEffect(() => {
    const t = setTimeout(() => setSearchText(`${subject} ${message}`), 400);
    return () => clearTimeout(t);
  }, [subject, message]);

  // A signed-in account gets its own role's topics and answers, whatever page the form is on
  const topicAudience: 'candidate' | 'employer' | 'all' =
    user?.role === 'CANDIDATE' ? 'candidate' : user?.role === 'EMPLOYER' ? 'employer' : audience;
  const faqAudience: FaqAudience | 'any' = topicAudience === 'all' ? 'any' : topicAudience;
  const faqs = useMemo(
    () =>
      searchText.trim().length >= 8
        ? searchFaqs(searchText, { audience: faqAudience, limit: 3 })
        : [],
    [searchText, faqAudience],
  );

  const hiringAllowed =
    allowHiringEnquiry && audience !== 'candidate' && (!user || user.role === 'EMPLOYER');
  const options = useMemo(() => {
    const base = categoryOptionsFor(topicAudience, signedIn).map((c) => ({
      value: c.value,
      label: c.label,
    }));
    return hiringAllowed
      ? [{ value: HIRING_OPTION, label: 'Hiring enquiry: help me hire (employers)' }, ...base]
      : base;
  }, [topicAudience, signedIn, hiringAllowed]);

  const clearError = (key: string) => setErrors((e) => (e[key] ? { ...e, [key]: '' } : e));

  if (showEnquiry) {
    return (
      <HiringEnquiryForm
        surface="help-center"
        pageContext={pageContext}
        onBack={() => setShowEnquiry(false)}
        onClose={onClose}
        className={className}
      />
    );
  }

  const chooseCategory = (value: string) => {
    if (value === HIRING_OPTION) {
      if (onChooseHiringEnquiry) onChooseHiringEnquiry();
      else setShowEnquiry(true);
      return;
    }
    setCategory((value || 'GENERAL') as TicketCategory);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (!signedIn && name.trim().length < 2) next.name = 'Enter your name';
    if (!signedIn && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
      next.email = 'Enter a valid email';
    if (subject.trim().length < 3) next.subject = 'Add a subject of at least 3 characters';
    if (message.trim().length < 10) next.description = 'Describe it in at least 10 characters';
    if (wantsCall && !/^\+?[\d\s()-]{7,20}$/.test(phone.trim()))
      next.phone = 'Enter a number we can call';
    if (!signedIn && TURNSTILE_ON && !turnstileToken)
      next.turnstile = 'Please complete the check below';
    setErrors(next);
    // Conversion tracking: this form's id in the reports (src/tracking)
    const formId = callback
      ? 'callback_request'
      : surface === 'contact-page'
        ? 'contact'
        : 'support_ticket';
    if (Object.keys(next).length) {
      formFailed(formId, 'VALIDATION', { fields: Object.keys(next).length });
      return;
    }

    setSubmitting(true);
    const context = captureSupportContext({
      surface,
      context: pageContext,
      form: callback ? 'callback' : surface === 'help-center' ? 'help-center' : 'contact',
    });
    const payload = {
      subject: subject.trim(),
      description: message.trim(),
      category,
      phone: wantsCall ? phone.trim() : undefined,
      preferredContact: wantsCall ? ('PHONE' as const) : undefined,
      callbackWindow: wantsCall ? callbackWindow : undefined,
      context,
      attachments,
      website: honeypot || undefined,
    };
    try {
      let done: SubmittedTicket;
      if (signedIn) {
        const res = await ticketService.createTicket(payload);
        done = { ticketId: res.data?.id ?? null, ticketNumber: res.data?.ticketNumber ?? null };
      } else {
        const res = await ticketService.createGuestTicket({
          ...payload,
          name: name.trim(),
          email: email.trim(),
          turnstileToken: turnstileToken || undefined,
        });
        done = {
          ticketId: res.data?.id ?? null,
          ticketNumber: res.data?.ticketNumber ?? null,
          trackUrl: res.data?.trackUrl,
        };
      }
      setResult(done);
      setAttachments([]);
      formSucceeded(formId, { signedIn, category, callback: Boolean(callback || wantsCall) });
      // A guest writing in (or asking for a call) is a lead; the API records
      // it too, under the same key, so the ad platforms count it once
      if (!signedIn) {
        analytics.track(
          {
            name: 'generate_lead',
            props: { kind: 'support_ticket', category, callback: Boolean(callback || wantsCall) },
          },
          {
            subject: callback || wantsCall ? 'callback_request' : formId,
            ...(done.ticketId
              ? { dedupeKey: `generate_lead:support_ticket:${done.ticketId}` }
              : {}),
            userData: { email: email.trim(), phone: wantsCall ? phone.trim() : null },
          },
        );
      }
      onSubmitted?.(done);
      if (done.ticketNumber)
        showToast.success(`Ticket ${done.ticketNumber} created`, "We've emailed you a copy.");
    } catch (err) {
      formFailed(formId, errorCodeOf(err));
      const fields = apiFieldErrors(err);
      if (Object.keys(fields).length) setErrors(fields);
      showToast.error(
        (err as ApiError)?.message || "Your message couldn't be sent. Please try again.",
      );
      setTurnstileToken('');
      setTurnstileKey((k) => k + 1);
    } finally {
      setSubmitting(false);
    }
  };

  if (result) {
    const ticketHref =
      result.ticketId && user
        ? user.role === 'EMPLOYER'
          ? ROUTES.EMPLOYER.TICKET_DETAIL(result.ticketId)
          : user.role === 'CANDIDATE'
            ? ROUTES.CANDIDATE.TICKET_DETAIL(result.ticketId)
            : ROUTES.ADMIN.TICKET_DETAIL(result.ticketId)
        : null;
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
            <p className="font-semibold text-[var(--success)]">
              {callback ? "Got it. We'll call you back." : "Thanks, we've got your message."}
            </p>
            {result.ticketNumber ? (
              <p className="text-[var(--text-secondary)]">
                Your ticket number is{' '}
                <span className="font-mono font-bold text-[var(--text)]">
                  {result.ticketNumber}
                </span>
                . We reply within 24 hours on working days, by email{wantsCall ? ' or a call' : ''}.
              </p>
            ) : (
              <p className="text-[var(--text-secondary)]">We&apos;ll get back to you soon.</p>
            )}
            <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
              {ticketHref && (
                <Link
                  href={ticketHref}
                  onClick={onClose}
                  className="text-primary font-medium underline underline-offset-2"
                >
                  View your ticket
                </Link>
              )}
              {!ticketHref && result.trackUrl && (
                <a
                  href={result.trackUrl}
                  className="text-primary font-medium underline underline-offset-2"
                >
                  Track your ticket
                </a>
              )}
              <button
                type="button"
                onClick={() => {
                  setResult(null);
                  setSubject(callback ? 'Please call me back' : '');
                  setMessage('');
                  setTurnstileToken('');
                }}
                className="text-primary underline underline-offset-2"
              >
                Send another message
              </button>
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

  const hint = categoryHint(category);

  return (
    <form
      ref={formRef}
      onSubmit={submit}
      className={cn('space-y-4', className)}
      noValidate
      data-track-form={
        callback ? 'callback_request' : surface === 'contact-page' ? 'contact' : 'support_ticket'
      }
    >
      {/* Honeypot: hidden from people, filled by bots */}
      <input
        type="text"
        name="website"
        value={honeypot}
        onChange={(e) => setHoneypot(e.target.value)}
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        className="absolute -left-[9999px] h-0 w-0 opacity-0"
      />

      {!signedIn && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Full name"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              clearError('name');
            }}
            error={errors.name}
            placeholder="Your full name"
            autoComplete="name"
            required
          />
          <Input
            label="Email address"
            type="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              clearError('email');
            }}
            error={errors.email}
            placeholder="you@example.com"
            autoComplete="email"
            required
          />
        </div>
      )}
      {signedIn && (
        <p className="text-xs text-[var(--text-muted)]">
          Sending as <span className="font-medium text-[var(--text)]">{name || email}</span> (
          {email}). You&apos;ll find the ticket in your help centre.
        </p>
      )}

      {callback && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Phone number"
            type="tel"
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value);
              clearError('phone');
            }}
            error={errors.phone}
            placeholder="+91 98765 43210"
            autoComplete="tel"
            required
          />
          <Select
            label="Best time to call"
            options={CALLBACK_WINDOW_OPTIONS}
            value={callbackWindow}
            onChange={(v) => setCallbackWindow((v || 'ANYTIME') as CallbackWindow)}
            clearable={false}
          />
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          label="Subject"
          value={subject}
          onChange={(e) => {
            setSubject(e.target.value);
            clearError('subject');
          }}
          error={errors.subject}
          placeholder="Brief summary of your issue"
          maxLength={200}
          required
        />
        <div>
          <Select
            label="Topic"
            options={options}
            value={category}
            onChange={chooseCategory}
            searchable
            clearable={false}
          />
          {hint && <p className="mt-1 text-xs text-[var(--text-muted)]">{hint}</p>}
        </div>
      </div>

      {hiringAllowed && category === 'GENERAL' && !callback && (
        <button
          type="button"
          onClick={() => chooseCategory(HIRING_OPTION)}
          className="hover:border-primary flex w-full items-center gap-2 rounded-lg border border-dashed border-[var(--border)] px-3 py-2 text-left text-xs text-[var(--text-secondary)] transition-colors"
        >
          <Briefcase className="text-primary h-4 w-4 shrink-0" />
          <span>
            <span className="font-medium text-[var(--text)]">Hiring for your company?</span> Talk to
            our hiring team instead.
          </span>
        </button>
      )}

      <Textarea
        label={callback ? 'What would you like help with?' : 'Message'}
        rows={callback ? 3 : 5}
        value={message}
        onChange={(e) => {
          setMessage(e.target.value);
          clearError('description');
        }}
        error={errors.description}
        placeholder={
          callback
            ? 'A line or two so the right person calls you'
            : 'What happened, and what did you expect? Steps help us fix it faster.'
        }
        maxLength={5000}
        showCount
        required
      />

      {faqs.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-amber-900">
            <Lightbulb className="h-3.5 w-3.5" />
            These answers might help
          </p>
          <ul className="space-y-1">
            {faqs.map((f) => (
              <li key={f.id}>
                <button
                  type="button"
                  onClick={() => setOpenFaq(openFaq === f.id ? null : f.id)}
                  aria-expanded={openFaq === f.id}
                  className="flex w-full items-center justify-between gap-2 text-left text-xs font-medium text-[var(--text)] hover:underline"
                >
                  {f.question}
                  <ChevronDown
                    className={cn(
                      'h-3.5 w-3.5 shrink-0 transition-transform',
                      openFaq === f.id && 'rotate-180',
                    )}
                  />
                </button>
                {openFaq === f.id && (
                  <p className="mt-1 text-xs leading-relaxed whitespace-pre-line text-[var(--text-secondary)]">
                    {f.answer}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <SupportAttachmentInput
        value={attachments}
        onChange={setAttachments}
        limits={signedIn ? SIGNED_IN_ATTACHMENT_LIMITS : GUEST_ATTACHMENT_LIMITS}
        pasteTargetRef={formRef}
        onCaptureStart={onCaptureStart}
        onCaptureEnd={onCaptureEnd}
        disabled={submitting}
        compact
      />
      {errors.attachments && <p className="text-xs text-[var(--error)]">{errors.attachments}</p>}

      {!callback && (
        <div className="space-y-3">
          <label className="flex cursor-pointer items-center gap-2 text-sm text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={wantsCall}
              onChange={(e) => setWantsCall(e.target.checked)}
              className="accent-primary h-4 w-4"
            />
            <PhoneCall className="h-4 w-4 text-[var(--text-muted)]" />
            I&apos;d rather get a call back
          </label>
          {wantsCall && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Phone number"
                type="tel"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  clearError('phone');
                }}
                error={errors.phone}
                placeholder="+91 98765 43210"
                autoComplete="tel"
              />
              <Select
                label="Best time to call"
                options={CALLBACK_WINDOW_OPTIONS}
                value={callbackWindow}
                onChange={(v) => setCallbackWindow((v || 'ANYTIME') as CallbackWindow)}
                clearable={false}
              />
            </div>
          )}
        </div>
      )}

      {!signedIn && (
        <div>
          <Turnstile
            key={turnstileKey}
            onSuccess={(t) => {
              setTurnstileToken(t);
              clearError('turnstile');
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
          We include the page you&apos;re on and your browser, so we can see what you see.
        </p>
        <Button
          type="submit"
          isLoading={submitting}
          leftIcon={<Send className="h-4 w-4" />}
          tooltip="Send your message to our support team"
        >
          {callback ? 'Request a callback' : 'Send message'}
        </Button>
      </div>
    </form>
  );
}
