'use client';

/**
 * "Claim this company" — the claim form (signed out only).
 *
 * Four steps: you, the company, its documents, then review and send. The
 * documents go to the server once, with the details, on the last step; it
 * re-checks everything (the same rules as here) and keeps the files privately.
 * A reviewer then decides; the claimant hears back by email at every step.
 */

import { useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useForm, useWatch, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Building2,
  CheckCircle2,
  FileText,
  Mail,
  ShieldCheck,
  User,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/Textarea';
import PhoneInput from '@/components/ui/PhoneInput';
import GstinInput from '@/components/ui/GstinInput';
import PanInput from '@/components/ui/PanInput';
import CinInput from '@/components/ui/CinInput';
import LlpinInput from '@/components/ui/LlpinInput';
import FileUpload from '@/components/ui/FileUpload';
import Spinner from '@/components/ui/Spinner';
import { showToast } from '@/components/ui/Toast';
import Turnstile from '@/components/auth/Turnstile';
import LegalModal from '@/components/common/LegalModal';
import { INDIAN_STATES } from '@/constants/suggestions';
import { ROUTES } from '@/constants/routes';
import { CIN_REGEX, GSTIN_REGEX, LLPIN_REGEX, PAN_REGEX, gstinEmbedsPan } from '@/lib/legal-ids';
import { firstInvalidField, saveErrorMessage } from '@/lib/form-fields';
import { cn } from '@/lib/utils';
import { emailSchema, nameSchema } from '@/utils/validation';
import { companyClaimService } from '@/services/company-claim.service';
import { useAuthStore } from '@/store/auth.store';
import {
  CLAIM_RELATIONSHIP_LABEL,
  type ClaimContext,
  type ClaimRelationship,
  type SubmitClaimResult,
} from '@/types/company-claim';
import type { ApiError } from '@/types/api';
import { CLAIM_ACCEPT, PLAIN, SignedInNotice, fileProblem, formatMb } from './claim-utils';
import { analytics } from '@/lib/analytics/track';
import {
  errorCodeOf,
  formFailed,
  formSucceeded,
  trackFunnelStep,
  useFunnelStep,
} from '@/lib/analytics/funnel';
import { PRIVATE } from '@/lib/analytics/privacy';

type Step = 'you' | 'company' | 'documents' | 'review';
const STEPS: Array<{ key: Step; label: string; icon: typeof User }> = [
  { key: 'you', label: 'You', icon: User },
  { key: 'company', label: 'Company', icon: Building2 },
  { key: 'documents', label: 'Documents', icon: FileText },
  { key: 'review', label: 'Review', icon: ShieldCheck },
];

const RELATIONSHIPS = Object.keys(CLAIM_RELATIONSHIP_LABEL) as ClaimRelationship[];
/** Roles that must show a letter authorising them (the server enforces the same). */
const NEEDS_AUTHORISATION: ClaimRelationship[] = ['AUTHORISED_SIGNATORY', 'HR_TALENT', 'EMPLOYEE'];

const isHttpUrl = (v: string) => {
  try {
    const u = new URL(v);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
};

const plainText = (min: number, max: number, label: string) =>
  z
    .string()
    .trim()
    .min(min, min <= 1 ? `${label} is required` : `${label} must be at least ${min} characters`)
    .max(max, `${label} must be at most ${max} characters`)
    .regex(PLAIN, `${label} can't contain < or >`);

const optionalPlain = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} must be at most ${max} characters`)
    .regex(PLAIN, `${label} can't contain < or >`);

const schema = z
  .object({
    firstName: nameSchema.max(50, 'First name must be at most 50 characters'),
    lastName: nameSchema.max(50, 'Last name must be at most 50 characters'),
    email: emailSchema.max(254, 'Email must be at most 254 characters'),
    mobileNumber: z
      .string()
      .min(1, 'Mobile number is required')
      .regex(/^\+[1-9][0-9]{7,14}$/, 'Enter a valid mobile number'),
    designation: plainText(2, 100, 'Designation'),
    relationship: z.string().min(1, 'Choose your role at the company'),
    linkedinUrl: z
      .string()
      .trim()
      .max(300, 'LinkedIn profile must be at most 300 characters')
      .refine(
        (v) => !v || (isHttpUrl(v) && /(^|\.)linkedin\.com$/i.test(new URL(v).hostname)),
        'Enter a LinkedIn profile address (linkedin.com/in/…)',
      ),
    legalName: plainText(2, 200, 'Registered company name'),
    hasGst: z.boolean(),
    gstNumber: z.string(),
    noGstReason: optionalPlain(500, 'Reason'),
    panNumber: z.string().regex(PAN_REGEX, 'Enter a valid PAN, e.g. AAAAA1234A'),
    cinNumber: z.string().refine((v) => !v || CIN_REGEX.test(v), 'Enter a valid 21-character CIN'),
    llpinNumber: z
      .string()
      .refine((v) => !v || LLPIN_REGEX.test(v), 'Enter a valid LLPIN, e.g. AAB-1234'),
    website: z
      .string()
      .trim()
      .max(300, 'Website must be at most 300 characters')
      .refine((v) => !v || isHttpUrl(v), 'Enter a full web address, e.g. https://example.com'),
    addressLine1: plainText(3, 200, 'Address'),
    addressLine2: optionalPlain(200, 'Address line 2'),
    city: plainText(2, 100, 'City'),
    state: z.string().min(1, 'Choose the state'),
    pincode: z.string().regex(/^[1-9][0-9]{5}$/, 'Enter a valid 6-digit PIN code'),
    message: optionalPlain(2000, 'Message'),
    declaration: z
      .boolean()
      .refine((v) => v, 'Confirm that you are authorised to act for the company'),
    acceptTerms: z.boolean().refine((v) => v, 'Agree to the Terms of Service and Privacy Policy'),
  })
  .superRefine((v, ctx) => {
    if (v.hasGst && !GSTIN_REGEX.test(v.gstNumber)) {
      ctx.addIssue({
        code: 'custom',
        path: ['gstNumber'],
        message: 'Enter a valid 15-character GSTIN, e.g. 22AAAAA0000A1Z5',
      });
    }
    if (!v.hasGst && v.noGstReason.trim().length < 10) {
      ctx.addIssue({
        code: 'custom',
        path: ['noGstReason'],
        message: 'Tell us why the company has no GST registration (at least 10 characters)',
      });
    }
    if (
      v.hasGst &&
      GSTIN_REGEX.test(v.gstNumber) &&
      PAN_REGEX.test(v.panNumber) &&
      !gstinEmbedsPan(v.gstNumber, v.panNumber)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['panNumber'],
        message: "The PAN doesn't match the one inside the GSTIN",
      });
    }
  });

type FormData = z.infer<typeof schema>;

const STEP_FIELDS: Record<Step, Array<keyof FormData>> = {
  you: [
    'firstName',
    'lastName',
    'email',
    'mobileNumber',
    'designation',
    'relationship',
    'linkedinUrl',
  ],
  company: [
    'legalName',
    'hasGst',
    'gstNumber',
    'noGstReason',
    'panNumber',
    'cinNumber',
    'llpinNumber',
    'website',
    'addressLine1',
    'addressLine2',
    'city',
    'state',
    'pincode',
  ],
  documents: [],
  review: ['message', 'declaration', 'acceptTerms'],
};

type DocKey =
  | 'gstCertificate'
  | 'companyPan'
  | 'authorisationLetter'
  | 'idProof'
  | 'incorporationCertificate';

const DOC_FIELDS: Array<{ key: DocKey; label: string; hint: string }> = [
  {
    key: 'gstCertificate',
    label: 'GST registration certificate (Form REG-06)',
    hint: 'Downloadable from the GST portal. It must show the GSTIN you entered.',
  },
  {
    key: 'companyPan',
    label: "Company's PAN card",
    hint: 'The PAN of the company (or the proprietor, for a sole proprietorship).',
  },
  {
    key: 'incorporationCertificate',
    label: 'Certificate of incorporation or registration',
    hint: 'MCA certificate, partnership deed, Udyam / shop and establishment registration…',
  },
  {
    key: 'authorisationLetter',
    label: 'Authorisation letter',
    hint: 'On company letterhead, signed by a director, partner or the owner, naming you and saying you may act for the company on Hire Adda.',
  },
  {
    key: 'idProof',
    label: 'Your proof of identity',
    hint: 'PAN card, passport, driving licence or masked Aadhaar (only the last 4 digits visible).',
  },
];

const STEP_OF_FIELD: Record<string, Step> = {
  ...Object.fromEntries(STEP_FIELDS.you.map((f) => [f, 'you'])),
  ...Object.fromEntries(STEP_FIELDS.company.map((f) => [f, 'company'])),
  ...Object.fromEntries(DOC_FIELDS.map((d) => [d.key, 'documents'])),
  otherDocuments: 'documents',
  documents: 'documents',
  message: 'review',
  declaration: 'review',
  acceptTerms: 'review',
};

export default function ClaimCompanyForm({ slug }: { slug: string }) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const isHydrated = useAuthStore((s) => s.isHydrated);
  const {
    data: context,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['company-claim', 'context', slug],
    queryFn: () => companyClaimService.context(slug),
    retry: false,
  });

  if (isLoading) {
    return (
      <div className="flex justify-center py-20">
        <Spinner />
      </div>
    );
  }
  if (error || !context) {
    const status = (error as ApiError | null)?.statusCode;
    return (
      <Message
        title={status === 404 ? 'Company not found' : 'This page could not be loaded'}
        body={
          status === 404
            ? 'Check the link, or find the company from the companies directory.'
            : 'Please try again in a few minutes.'
        }
        action={
          <Link href={ROUTES.PUBLIC.COMPANIES} className="text-primary font-medium hover:underline">
            Browse companies
          </Link>
        }
      />
    );
  }
  return (
    <div className="space-y-6">
      <CompanyHeader context={context} />
      {!context.claimable ? (
        <Message
          title="This company can't be claimed"
          body={context.reason ?? "This company can't be claimed online."}
          action={
            context.company.slug ? (
              <Link
                href={ROUTES.PUBLIC.COMPANY_PUBLIC(context.company.slug)}
                className="text-primary font-medium hover:underline"
              >
                Back to the company page
              </Link>
            ) : null
          }
        />
      ) : isHydrated && isAuthenticated ? (
        <SignedInNotice
          what="A company claim"
          extra="Already registered this company on Hire Adda under another page? Write to support@hireadda.in and we'll merge this page into yours instead."
        />
      ) : (
        <ClaimWizard context={context} />
      )}
    </div>
  );
}

function CompanyHeader({ context }: { context: ClaimContext }) {
  const c = context.company;
  return (
    <div className="flex items-start gap-4">
      <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--border)] bg-white">
        {c.logo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={c.logo} alt="" className="h-full w-full object-contain" />
        ) : (
          <Building2 className="h-7 w-7 text-[var(--text-muted)]" />
        )}
      </div>
      <div className="min-w-0">
        <h1 className="text-2xl font-bold text-[var(--text)] sm:text-3xl">Claim {c.companyName}</h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          {context.subject === 'REGISTERED_ACCOUNT'
            ? 'This company is registered on Hire Adda but not verified. Prove you represent it and its account becomes yours, verified: we set it up with your email, mobile number and password.'
            : 'Prove you represent this company and its page becomes yours, verified: post jobs, reply to reviews and manage your profile.'}
        </p>
      </div>
    </div>
  );
}

function Message({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="rounded-xl border border-[var(--border)] bg-white p-6">
      <h2 className="text-lg font-semibold text-[var(--text)]">{title}</h2>
      <p className="mt-1 text-sm text-[var(--text-secondary)]">{body}</p>
      {action && <div className="mt-4 text-sm">{action}</div>}
    </div>
  );
}

function ClaimWizard({ context }: { context: ClaimContext }) {
  const [step, setStep] = useState<Step>('you');
  // Conversion tracking: each step of the claim, and where employers leave
  useFunnelStep('company_claim', step, { index: STEPS.findIndex((s) => s.key === step) });
  const [docs, setDocs] = useState<Partial<Record<DocKey, File>>>({});
  const [others, setOthers] = useState<File[]>([]);
  const [docErrors, setDocErrors] = useState<
    Partial<Record<DocKey | 'otherDocuments' | 'documents', string>>
  >({});
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileKey, setTurnstileKey] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [legalModal, setLegalModal] = useState<'terms' | 'privacy' | null>(null);
  const [done, setDone] = useState<SubmitClaimResult | null>(null);

  const {
    register,
    control,
    trigger,
    setError,
    getValues,
    formState: { errors },
  } = useForm<FormData>({
    resolver: zodResolver(schema),
    mode: 'onTouched',
    defaultValues: {
      firstName: '',
      lastName: '',
      email: '',
      mobileNumber: '',
      designation: '',
      relationship: '',
      linkedinUrl: '',
      legalName: context.company.companyName,
      hasGst: true,
      gstNumber: '',
      noGstReason: '',
      panNumber: '',
      cinNumber: '',
      llpinNumber: '',
      website: context.company.website ?? '',
      addressLine1: '',
      addressLine2: '',
      city: context.company.city ?? '',
      state:
        context.company.state &&
        (INDIAN_STATES as readonly string[]).includes(context.company.state)
          ? context.company.state
          : '',
      pincode: '',
      message: '',
      declaration: false,
      acceptTerms: false,
    },
  });

  // Subscriptions, never `watch()` while drawing: React Compiler may keep a
  // `watch()` result from the first draw (3 Dec 2026)
  const [hasGst, relationshipValue] = useWatch({ control, name: ['hasGst', 'relationship'] });
  const relationship = relationshipValue as ClaimRelationship | '';
  const limits = context.limits;

  const required: Record<DocKey, boolean> = {
    gstCertificate: hasGst,
    companyPan: true,
    incorporationCertificate: !hasGst,
    authorisationLetter: !!relationship && NEEDS_AUTHORISATION.includes(relationship),
    idProof: true,
  };
  const visibleDocs = DOC_FIELDS.filter((d) => (d.key === 'gstCertificate' ? hasGst : true));
  // The files this claim sends: a GST certificate only while it has a GSTIN.
  const allFiles = useMemo(
    () => [
      ...DOC_FIELDS.filter((d) => d.key !== 'gstCertificate' || hasGst).flatMap((d) =>
        docs[d.key] ? [docs[d.key] as File] : [],
      ),
      ...others,
    ],
    [docs, others, hasGst],
  );
  const totalBytes = allFiles.reduce((sum, f) => sum + f.size, 0);

  const pickDoc = (key: DocKey, files: File[]) => {
    const file = files[0];
    if (!file) return;
    const problem = fileProblem(file, limits.maxFileBytes);
    setDocErrors((e) => ({ ...e, [key]: problem ?? undefined, documents: undefined }));
    if (!problem) setDocs((d) => ({ ...d, [key]: file }));
  };
  const pickOthers = (files: File[]) => {
    const next = [...others];
    for (const file of files) {
      const problem = fileProblem(file, limits.maxFileBytes);
      if (problem) {
        setDocErrors((e) => ({ ...e, otherDocuments: problem }));
        return;
      }
      if (next.length >= 2) {
        setDocErrors((e) => ({ ...e, otherDocuments: 'Add at most 2 other documents' }));
        return;
      }
      next.push(file);
    }
    setDocErrors((e) => ({ ...e, otherDocuments: undefined, documents: undefined }));
    setOthers(next);
  };

  const checkDocuments = (): boolean => {
    const next: typeof docErrors = {};
    for (const d of DOC_FIELDS) {
      if (required[d.key] && !docs[d.key]) next[d.key] = `Upload: ${d.label}`;
    }
    if (totalBytes > limits.maxTotalBytes) {
      next.documents = `Your documents add up to ${formatMb(totalBytes)}; the limit is ${formatMb(limits.maxTotalBytes)} in all`;
    }
    setDocErrors(next);
    return Object.keys(next).length === 0;
  };

  const go = async (to: Step) => {
    const order = STEPS.map((s) => s.key);
    const forward = order.indexOf(to) > order.indexOf(step);
    if (forward) {
      for (const s of order.slice(0, order.indexOf(to))) {
        if (s === 'documents') {
          if (!checkDocuments()) {
            setStep('documents');
            return;
          }
          continue;
        }
        if (!(await trigger(STEP_FIELDS[s]))) {
          setStep(s);
          return;
        }
      }
    }
    setStep(to);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const submit = async () => {
    for (const s of ['you', 'company'] as Step[]) {
      if (!(await trigger(STEP_FIELDS[s]))) {
        setStep(s);
        return;
      }
    }
    if (!checkDocuments()) {
      setStep('documents');
      return;
    }
    if (!(await trigger(STEP_FIELDS.review))) return;
    const v = getValues();
    const form = new window.FormData();
    form.append('companyId', context.company.id);
    form.append('firstName', v.firstName.trim());
    form.append('lastName', v.lastName.trim());
    form.append('email', v.email.trim());
    form.append('mobileNumber', v.mobileNumber);
    form.append('designation', v.designation.trim());
    form.append('relationship', v.relationship);
    form.append('linkedinUrl', v.linkedinUrl.trim());
    form.append('legalName', v.legalName.trim());
    form.append('hasGst', String(v.hasGst));
    form.append('gstNumber', v.hasGst ? v.gstNumber : '');
    form.append('noGstReason', v.hasGst ? '' : v.noGstReason.trim());
    form.append('panNumber', v.panNumber);
    form.append('cinNumber', v.cinNumber);
    form.append('llpinNumber', v.llpinNumber);
    form.append('website', v.website.trim());
    form.append('addressLine1', v.addressLine1.trim());
    form.append('addressLine2', v.addressLine2.trim());
    form.append('city', v.city.trim());
    form.append('state', v.state);
    form.append('pincode', v.pincode);
    form.append('message', v.message.trim());
    form.append('declaration', String(v.declaration));
    form.append('acceptTerms', String(v.acceptTerms));
    for (const d of DOC_FIELDS) {
      const file = docs[d.key];
      // Only the documents this claim uses (a GST certificate only with a GSTIN).
      if (file && (d.key !== 'gstCertificate' || v.hasGst)) form.append(d.key, file);
    }
    for (const file of others) form.append('otherDocuments', file);

    setSubmitting(true);
    try {
      const result = await companyClaimService.submit(form, turnstileToken || undefined);
      setDone(result);
      // Conversion: an employer lead (the API records it too, same key)
      trackFunnelStep('company_claim', 'submitted');
      formSucceeded('company_claim');
      analytics.track(
        { name: 'generate_lead', props: { kind: 'company_claim' } },
        {
          subject: 'company_claim',
          ...(result?.id ? { dedupeKey: `generate_lead:company_claim:${result.id}` } : {}),
        },
      );
      if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      formFailed('company_claim', errorCodeOf(err), { step: 'review' });
      const invalid = firstInvalidField(err);
      if (invalid?.field) {
        const field = invalid.field.split('.')[0];
        const target = STEP_OF_FIELD[field];
        if (target === 'documents') {
          setDocErrors((e) => ({ ...e, [field]: invalid.message }));
        } else if (field in getValues()) {
          setError(field as keyof FormData, { message: invalid.message });
        }
        if (target) setStep(target);
      }
      showToast.error(saveErrorMessage(err, 'Your claim could not be sent. Please try again.'));
      // A Turnstile token works once: get a fresh one for the next try.
      setTurnstileToken('');
      setTurnstileKey((k) => k + 1);
    } finally {
      setSubmitting(false);
    }
  };

  if (done) {
    return (
      <div className="rounded-2xl border border-[var(--border)] bg-white p-5 text-center sm:p-8">
        <div className="bg-success-light mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full">
          <CheckCircle2 className="text-success h-8 w-8" />
        </div>
        <h2 className="text-xl font-bold text-[var(--text)]">Your claim is in</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-[var(--text-secondary)]">
          We sent a confirmation to{' '}
          <span className="font-medium text-[var(--text)]">{done.email}</span>. Our team checks your
          documents, usually within 1–3 working days, and emails you the decision, or if we need
          anything else.
        </p>
        <p className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[var(--bg-secondary)] px-4 py-2 text-sm">
          Claim reference{' '}
          <span className="font-mono font-semibold text-[var(--text)]">{done.reference}</span>
        </p>
        {context.company.slug && (
          <div className="mt-6">
            <Link
              href={ROUTES.PUBLIC.COMPANY_PUBLIC(context.company.slug)}
              className="text-primary text-sm font-medium hover:underline"
            >
              Back to {context.company.companyName}
            </Link>
          </div>
        )}
      </div>
    );
  }

  const stepIndex = STEPS.findIndex((s) => s.key === step);
  const slide = {
    enter: { x: 20, opacity: 0 },
    center: { x: 0, opacity: 1 },
    exit: { x: -20, opacity: 0 },
  };

  return (
    <>
      <div className="rounded-2xl border border-[var(--border)] bg-white p-5 shadow-sm sm:p-8">
        {/* Steps */}
        <ol className="mb-8 flex items-center justify-between gap-2">
          {STEPS.map((s, i) => {
            const Icon = s.icon;
            const state = i < stepIndex ? 'done' : i === stepIndex ? 'current' : 'todo';
            return (
              <li key={s.key} className="flex flex-1 items-center gap-2">
                <button
                  type="button"
                  onClick={() => go(s.key)}
                  className="flex items-center gap-2 text-left"
                  aria-current={state === 'current' ? 'step' : undefined}
                >
                  <span
                    className={cn(
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                      state === 'current' && 'bg-primary text-white',
                      state === 'done' && 'bg-success-dark text-white',
                      state === 'todo' && 'bg-[var(--bg-tertiary)] text-[var(--text-muted)]',
                    )}
                  >
                    {state === 'done' ? (
                      <CheckCircle2 className="h-4 w-4" />
                    ) : (
                      <Icon className="h-4 w-4" />
                    )}
                  </span>
                  <span
                    className={cn(
                      'hidden text-sm font-medium sm:inline',
                      state === 'current' ? 'text-[var(--text)]' : 'text-[var(--text-muted)]',
                    )}
                  >
                    {s.label}
                  </span>
                </button>
                {i < STEPS.length - 1 && (
                  <span
                    className={cn(
                      'h-0.5 flex-1 rounded',
                      i < stepIndex ? 'bg-success' : 'bg-[var(--border)]',
                    )}
                  />
                )}
              </li>
            );
          })}
        </ol>

        <form
          noValidate
          data-track-form="company_claim"
          {...PRIVATE}
          onSubmit={(e) => {
            e.preventDefault();
            if (step === 'review') void submit();
            else void go(STEPS[stepIndex + 1].key);
          }}
        >
          <AnimatePresence mode="wait">
            <motion.div
              key={step}
              variants={slide}
              initial="enter"
              animate="center"
              exit="exit"
              transition={{ duration: 0.2 }}
              className="space-y-5"
            >
              {step === 'you' && (
                <>
                  <StepTitle
                    title="About you"
                    text="The person who represents the company. We email you at every step."
                  />
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Input
                      label="First name"
                      required
                      autoFocus
                      error={errors.firstName?.message}
                      {...register('firstName')}
                    />
                    <Input
                      label="Last name"
                      required
                      error={errors.lastName?.message}
                      {...register('lastName')}
                    />
                  </div>
                  <Input
                    label="Work email"
                    type="email"
                    required
                    leftIcon={<Mail className="h-4 w-4" />}
                    helperText="Ideally on the company's own domain: it speeds up the review."
                    error={errors.email?.message}
                    {...register('email')}
                  />
                  <Controller
                    control={control}
                    name="mobileNumber"
                    render={({ field }) => (
                      <PhoneInput
                        label="Mobile number"
                        required
                        value={field.value}
                        onValueChange={(v) => field.onChange(/^\+\d{1,4}$/.test(v) ? '' : v)}
                        onBlur={field.onBlur}
                        error={errors.mobileNumber?.message}
                      />
                    )}
                  />
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Input
                      label="Designation"
                      required
                      placeholder="e.g. Director, HR Manager"
                      error={errors.designation?.message}
                      {...register('designation')}
                    />
                    <Controller
                      control={control}
                      name="relationship"
                      render={({ field }) => (
                        <Select
                          label="Your role at the company"
                          required
                          placeholder="Choose"
                          options={RELATIONSHIPS.map((r) => ({
                            value: r,
                            label: CLAIM_RELATIONSHIP_LABEL[r],
                          }))}
                          value={field.value}
                          onChange={field.onChange}
                          error={errors.relationship?.message}
                        />
                      )}
                    />
                  </div>
                  <Input
                    label="LinkedIn profile (optional)"
                    placeholder="https://www.linkedin.com/in/…"
                    error={errors.linkedinUrl?.message}
                    {...register('linkedinUrl')}
                  />
                </>
              )}

              {step === 'company' && (
                <>
                  <StepTitle
                    title="The company"
                    text="As on its registration documents. We check these against the documents you upload next."
                  />
                  <Input
                    label="Registered company name"
                    required
                    helperText="Exactly as on the GST or incorporation certificate."
                    error={errors.legalName?.message}
                    {...register('legalName')}
                  />
                  <Controller
                    control={control}
                    name="hasGst"
                    render={({ field }) => (
                      <fieldset>
                        <legend className="mb-2 text-sm font-medium text-[var(--text)]">
                          Is the company registered for GST?
                        </legend>
                        <div className="flex flex-wrap gap-3">
                          {[
                            { v: true, label: 'Yes, it has a GSTIN' },
                            { v: false, label: 'No GST registration' },
                          ].map((o) => (
                            <label
                              key={String(o.v)}
                              className={cn(
                                'flex cursor-pointer items-center gap-2 rounded-lg border px-4 py-2.5 text-sm',
                                field.value === o.v
                                  ? 'border-primary bg-primary/5 text-[var(--text)]'
                                  : 'border-[var(--border)] text-[var(--text-secondary)]',
                              )}
                            >
                              <input
                                type="radio"
                                className="accent-primary"
                                checked={field.value === o.v}
                                onChange={() => field.onChange(o.v)}
                              />
                              {o.label}
                            </label>
                          ))}
                        </div>
                      </fieldset>
                    )}
                  />
                  {hasGst ? (
                    <Controller
                      control={control}
                      name="gstNumber"
                      render={({ field }) => (
                        <GstinInput
                          label="GSTIN"
                          required
                          value={field.value}
                          onChange={field.onChange}
                          error={errors.gstNumber?.message}
                        />
                      )}
                    />
                  ) : (
                    <Textarea
                      label="Why is there no GST registration?"
                      required
                      rows={2}
                      maxLength={500}
                      helperText="e.g. turnover below the threshold, exempt services."
                      error={errors.noGstReason?.message}
                      {...register('noGstReason')}
                    />
                  )}
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Controller
                      control={control}
                      name="panNumber"
                      render={({ field }) => (
                        <PanInput
                          label="Company PAN"
                          required
                          value={field.value}
                          onChange={field.onChange}
                          error={errors.panNumber?.message}
                          helperText={hasGst ? 'Characters 3–12 of the GSTIN.' : undefined}
                        />
                      )}
                    />
                    <Input
                      label="Company website (optional)"
                      placeholder="https://example.com"
                      error={errors.website?.message}
                      {...register('website')}
                    />
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Controller
                      control={control}
                      name="cinNumber"
                      render={({ field }) => (
                        <CinInput
                          label="CIN (optional)"
                          value={field.value}
                          onChange={field.onChange}
                          error={errors.cinNumber?.message}
                        />
                      )}
                    />
                    <Controller
                      control={control}
                      name="llpinNumber"
                      render={({ field }) => (
                        <LlpinInput
                          label="LLPIN (optional)"
                          value={field.value}
                          onChange={field.onChange}
                          error={errors.llpinNumber?.message}
                        />
                      )}
                    />
                  </div>
                  <Input
                    label="Registered address"
                    required
                    placeholder="Building, street"
                    error={errors.addressLine1?.message}
                    {...register('addressLine1')}
                  />
                  <Input
                    label="Address line 2 (optional)"
                    placeholder="Area, landmark"
                    error={errors.addressLine2?.message}
                    {...register('addressLine2')}
                  />
                  <div className="grid gap-4 sm:grid-cols-3">
                    <Input
                      label="City"
                      required
                      error={errors.city?.message}
                      {...register('city')}
                    />
                    <Controller
                      control={control}
                      name="state"
                      render={({ field }) => (
                        <Select
                          label="State"
                          required
                          searchable
                          placeholder="Choose"
                          options={INDIAN_STATES.map((s) => ({ value: s, label: s }))}
                          value={field.value}
                          onChange={field.onChange}
                          error={errors.state?.message}
                        />
                      )}
                    />
                    <Input
                      label="PIN code"
                      required
                      inputMode="numeric"
                      maxLength={6}
                      error={errors.pincode?.message}
                      {...register('pincode')}
                    />
                  </div>
                </>
              )}

              {step === 'documents' && (
                <>
                  <StepTitle
                    title="Documents"
                    text={`PDF, JPG, PNG or WebP, up to ${formatMb(limits.maxFileBytes)} each and ${formatMb(limits.maxTotalBytes)} in all. They are stored privately and only our verification team sees them.`}
                  />
                  {visibleDocs.map((d) => (
                    <DocumentPicker
                      key={d.key}
                      label={d.label}
                      hint={d.hint}
                      required={required[d.key]}
                      file={docs[d.key]}
                      error={docErrors[d.key]}
                      onPick={(files) => pickDoc(d.key, files)}
                      onRemove={() => {
                        setDocs((x) => {
                          const next = { ...x };
                          delete next[d.key];
                          return next;
                        });
                        setDocErrors((e) => ({ ...e, [d.key]: undefined }));
                      }}
                    />
                  ))}
                  <div>
                    <p className="mb-1 text-sm font-medium text-[var(--text)]">
                      Anything else that helps (optional, up to 2)
                    </p>
                    <p className="mb-2 text-xs text-[var(--text-muted)]">
                      e.g. a board resolution, a letter from the company&apos;s domain email, an MCA
                      master data printout.
                    </p>
                    <FileUpload
                      accept={CLAIM_ACCEPT}
                      multiple
                      files={others}
                      onDrop={pickOthers}
                      onRemove={(i) => setOthers((o) => o.filter((_, idx) => idx !== i))}
                      error={docErrors.otherDocuments}
                      disabled={others.length >= 2}
                    />
                    {docErrors.otherDocuments && (
                      <p className="text-error mt-1 text-sm">{docErrors.otherDocuments}</p>
                    )}
                  </div>
                  <p
                    className={cn(
                      'text-xs',
                      totalBytes > limits.maxTotalBytes
                        ? 'text-error font-medium'
                        : 'text-[var(--text-muted)]',
                    )}
                  >
                    {formatMb(totalBytes)} of {formatMb(limits.maxTotalBytes)} used
                  </p>
                  {docErrors.documents && (
                    <p className="text-error text-sm">{docErrors.documents}</p>
                  )}
                </>
              )}

              {step === 'review' && (
                <>
                  <StepTitle
                    title="Review and send"
                    text="Check your details. You can go back to any step."
                  />
                  <ReviewList
                    rows={[
                      ['Your name', `${getValues('firstName')} ${getValues('lastName')}`],
                      ['Work email', getValues('email')],
                      ['Mobile', getValues('mobileNumber')],
                      [
                        'Role',
                        `${getValues('designation')} · ${
                          relationship ? CLAIM_RELATIONSHIP_LABEL[relationship] : ''
                        }`,
                      ],
                      ['Registered name', getValues('legalName')],
                      ['GSTIN', hasGst ? getValues('gstNumber') : 'No GST registration'],
                      ['PAN', getValues('panNumber')],
                      [
                        'Address',
                        [
                          getValues('addressLine1'),
                          getValues('addressLine2'),
                          getValues('city'),
                          getValues('state'),
                          getValues('pincode'),
                        ]
                          .filter(Boolean)
                          .join(', '),
                      ],
                      ['Documents', `${allFiles.length} file(s), ${formatMb(totalBytes)}`],
                    ]}
                  />
                  <Textarea
                    label="Anything else we should know? (optional)"
                    rows={3}
                    maxLength={2000}
                    showCount
                    error={errors.message?.message}
                    {...register('message')}
                  />
                  <label className="flex items-start gap-2 text-sm text-[var(--text-secondary)]">
                    <input
                      type="checkbox"
                      className="accent-primary mt-1 h-4 w-4"
                      {...register('declaration')}
                    />
                    <span>
                      I confirm that I am authorised to act for{' '}
                      <span className="font-medium text-[var(--text)]">
                        {context.company.companyName}
                      </span>
                      , and that the details and documents I sent are true. A false claim may be
                      reported to the authorities.
                    </span>
                  </label>
                  {errors.declaration && (
                    <p className="text-error text-sm">{errors.declaration.message}</p>
                  )}
                  <label className="flex items-start gap-2 text-sm text-[var(--text-secondary)]">
                    <input
                      type="checkbox"
                      className="accent-primary mt-1 h-4 w-4"
                      {...register('acceptTerms')}
                    />
                    <span>
                      I agree to the{' '}
                      <button
                        type="button"
                        className="text-primary underline underline-offset-2"
                        onClick={() => setLegalModal('terms')}
                      >
                        Terms of Service
                      </button>{' '}
                      and{' '}
                      <button
                        type="button"
                        className="text-primary underline underline-offset-2"
                        onClick={() => setLegalModal('privacy')}
                      >
                        Privacy Policy
                      </button>
                      .
                    </span>
                  </label>
                  {errors.acceptTerms && (
                    <p className="text-error text-sm">{errors.acceptTerms.message}</p>
                  )}
                  <Turnstile
                    key={turnstileKey}
                    onSuccess={setTurnstileToken}
                    onExpire={() => setTurnstileToken('')}
                  />
                </>
              )}
            </motion.div>
          </AnimatePresence>

          <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
            {stepIndex > 0 ? (
              <Button
                type="button"
                variant="outline"
                leftIcon={<ArrowLeft className="h-4 w-4" />}
                onClick={() => setStep(STEPS[stepIndex - 1].key)}
              >
                Back
              </Button>
            ) : (
              <span />
            )}
            {step === 'review' ? (
              <Button
                type="submit"
                isLoading={submitting}
                leftIcon={<BadgeCheck className="h-4 w-4" />}
              >
                Send claim
              </Button>
            ) : (
              <Button type="submit" leftIcon={<ArrowRight className="h-4 w-4" />}>
                Continue
              </Button>
            )}
          </div>
        </form>
      </div>
      <LegalModal
        isOpen={legalModal !== null}
        onClose={() => setLegalModal(null)}
        type={legalModal ?? 'terms'}
      />
    </>
  );
}

function StepTitle({ title, text }: { title: string; text: string }) {
  return (
    <div>
      <h2 className="text-lg font-semibold text-[var(--text)]">{title}</h2>
      <p className="mt-0.5 text-sm text-[var(--text-secondary)]">{text}</p>
    </div>
  );
}

function ReviewList({ rows }: { rows: Array<[string, string]> }) {
  return (
    <dl className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
      {rows.map(([k, v]) => (
        <div key={k} className="grid gap-1 px-4 py-2.5 text-sm sm:grid-cols-3">
          <dt className="text-[var(--text-secondary)]">{k}</dt>
          <dd className="break-words text-[var(--text)] sm:col-span-2">{v || '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

function DocumentPicker({
  label,
  hint,
  required,
  file,
  error,
  onPick,
  onRemove,
}: {
  label: string;
  hint: string;
  required: boolean;
  file: File | undefined;
  error?: string;
  onPick: (files: File[]) => void;
  onRemove: () => void;
}) {
  return (
    <div>
      <p className="text-sm font-medium text-[var(--text)]">
        {label}{' '}
        {required ? (
          <span className="text-error">*</span>
        ) : (
          <span className="text-xs font-normal text-[var(--text-muted)]">(optional)</span>
        )}
      </p>
      <p className="mb-2 text-xs text-[var(--text-muted)]">{hint}</p>
      <FileUpload
        accept={CLAIM_ACCEPT}
        files={file ? [file] : []}
        onDrop={onPick}
        onRemove={onRemove}
        error={error}
      />
      {error && <p className="text-error mt-1 text-sm">{error}</p>}
    </div>
  );
}
