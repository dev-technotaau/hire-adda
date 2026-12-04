'use client';

import { useEffect, useState, type ChangeEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useFieldArray, useForm, useFormState, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import {
  ArrowLeft,
  CheckCircle2,
  Handshake,
  Mail,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import PageHeader from '@/components/layout/PageHeader';
import PublicLayout from '@/components/layout/PublicLayout';
import Breadcrumbs from '@/components/common/Breadcrumbs';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import PhoneInput from '@/components/ui/PhoneInput';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/Textarea';
import Spinner from '@/components/ui/Spinner';
import ServerAutoSuggest from '@/components/ui/ServerAutoSuggest';
import ServerSuggestionInput from '@/components/ui/ServerSuggestionInput';
import Turnstile from '@/components/auth/Turnstile';
import LevelCheck from '@/components/assisted-hiring/LevelCheck';
import { quoteService, type MyQuoteRequest } from '@/services/quote.service';
import { QUOTE_STATUS_LABELS_FOR_CUSTOMER } from '@/constants/quotes';
import { employerService } from '@/services/employer.service';
import { useAuth } from '@/hooks/use-auth';
import { useTeamContext } from '@/hooks/use-team-context';
import { usePricingHref } from '@/lib/pricing-href';
import type { ApiError } from '@/types/api';
import { analytics } from '@/lib/analytics/track';
import { errorCodeOf, formFailed, formSucceeded } from '@/lib/analytics/funnel';
import {
  CTC_BANDS,
  EMPLOYMENT_TYPES,
  EMPLOYMENT_TYPE_LABEL,
  HIRING_TIMELINES,
  HIRING_TIMELINE_LABEL,
  LEVELS,
  LEVEL_HINT,
  LEVEL_LABEL,
  MAX_ROLES,
  MAX_VACANCIES,
  WORK_MODES,
  WORK_MODE_LABEL,
  levelAfterBand,
  plural,
  suggestedProfiles,
  type AssistedHiringLevel,
  type CtcBandKey,
  type EmploymentType,
  type HiringTimeline,
  type ProfileRule,
  type WorkMode,
} from '@/constants/assisted-hiring-roles';

/**
 * The Assisted Hiring quote form (27 Nov 2026; docs/assisted-hiring-quotes/PLAN.md)
 *
 * Instead of one fixed plan, the employer says what they are hiring for:
 * their company and contact details (pre-filled when signed in), each role
 * with its vacancies, level and CTC band (the band suggests the level, and a
 * pair that rarely goes together asks for a second look), where and how,
 * experience and skills, and when they need people. Each role says how many
 * candidates we usually put forward, from the settings (30 Nov 2026). Hire
 * Adda prices it as an offer, and once paid each role's brief starts from
 * what was given here. Guests and signed-in employers alike, behind
 * Turnstile as the CV Enterprise form (QuoteRequestForm).
 */

/** The most a budget for the service can be: ₹100 crore (the server's limit too) */
const MAX_BUDGET_RUPEES = 1_000_000_000;

/** A budget field's amount in rupees: its digits */
const rupeesOf = (text: string) => Number(text.replace(/\D/g, '') || '0');

/** What the budget field shows for what's typed: its digits, grouped as in India ("2,50,000") */
const groupedRupees = (text: string): string => {
  const digits = text
    .replace(/\D/g, '')
    .replace(/^0+(?=\d)/, '')
    .slice(0, 10);
  return digits ? Number(digits).toLocaleString('en-IN') : '';
};

/** An optional whole number from a number field ('' is none) */
const optionalInt = (min: number, max: number) =>
  z.preprocess(
    (v) => (v === '' || v === null || v === undefined || Number.isNaN(v) ? undefined : Number(v)),
    z.number().int().min(min).max(max).optional(),
  );

const roleSchema = z
  .object({
    title: z.string().trim().min(2, 'Name the role').max(160),
    vacancies: z.coerce
      .number({ error: 'How many people?' })
      .int()
      .min(1, 'At least 1')
      .max(MAX_VACANCIES, `At most ${MAX_VACANCIES}`),
    ctcBand: z.enum(CTC_BANDS.map((b) => b.key) as [CtcBandKey, ...CtcBandKey[]], {
      error: 'Choose the salary range',
    }),
    level: z.enum(LEVELS as [AssistedHiringLevel, ...AssistedHiringLevel[]], {
      error: 'Choose the level',
    }),
    // As the server takes them (27 Nov 2026: sized to the form's body limit)
    locations: z.array(z.string().trim().max(100, 'Keep each place under 100 letters')).max(10),
    workMode: z.enum(WORK_MODES as [WorkMode, ...WorkMode[]]).optional(),
    employmentType: z.enum(EMPLOYMENT_TYPES as [EmploymentType, ...EmploymentType[]]).optional(),
    experienceMin: optionalInt(0, 50),
    experienceMax: optionalInt(0, 60),
    skills: z.array(z.string().trim().max(60, 'Keep each skill under 60 letters')).max(30),
    notes: z.string().trim().max(1000).optional(),
  })
  .refine(
    (r) =>
      r.experienceMin === undefined ||
      r.experienceMax === undefined ||
      r.experienceMin <= r.experienceMax,
    { message: 'At least the lower figure', path: ['experienceMax'] },
  );

const schema = z.object({
  companyName: z.string().trim().min(2, 'Required').max(160),
  contactPerson: z.string().trim().min(2, 'Required').max(160),
  designation: z.string().trim().max(120).optional(),
  email: z.string().trim().email('Enter a valid email').max(255),
  phone: z.string().min(6, 'Enter a phone number').max(20),
  employeeRange: z.string().max(60).optional(),
  industry: z.string().trim().max(120).optional(),
  companyCity: z.string().trim().max(120).optional(),
  companyWebsite: z.string().trim().max(300).optional(),
  roles: z.array(roleSchema).min(1, 'Add at least one role').max(MAX_ROLES),
  hiringTimeline: z.enum(HIRING_TIMELINES as [HiringTimeline, ...HiringTimeline[]], {
    error: 'When do you need them?',
  }),
  // An amount in whole rupees (3 Dec 2026): the field takes digits only and
  // shows them grouped as in India ("2,50,000"); the server keeps "₹2,50,000"
  budgetRange: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || /^\d[\d,]*$/.test(v), 'Enter the budget in rupees, digits only')
    .refine((v) => !v || rupeesOf(v) >= 1, 'Enter a budget of at least ₹1')
    .refine((v) => !v || rupeesOf(v) <= MAX_BUDGET_RUPEES, 'Enter a budget up to ₹100 crore'),
  additionalNotes: z.string().trim().max(2000).optional(),
});

type FormValues = z.output<typeof schema>;
type FormInput = z.input<typeof schema>;

const EMPLOYEE_RANGES = ['1-50', '51-200', '201-500', '501-1000', '1000+'];

// CompanyProfile.companySize buckets → the form's ranges (as QuoteRequestForm)
const COMPANY_SIZE_TO_RANGE: Record<string, string> = {
  '1-10': '1-50',
  '11-50': '1-50',
  '51-200': '51-200',
  '201-500': '201-500',
  '501-1000': '501-1000',
  '1001-5000': '1000+',
  '5001-10000': '1000+',
  '10000+': '1000+',
};

const NEW_ROLE = {
  title: '',
  vacancies: 1,
  ctcBand: undefined,
  level: undefined,
  locations: [],
  workMode: undefined,
  employmentType: undefined,
  experienceMin: undefined,
  experienceMax: undefined,
  skills: [],
  notes: '',
} as unknown as FormInput['roles'][number];

/** Optional text sent only when there is some */
const text = (v: string | undefined) => (v && v.trim() ? v.trim() : undefined);

const ASSISTED_QUOTE_INTRO =
  'Tell us the roles you are hiring for. A Hire Adda specialist prices it to your need, usually within 24 hours, then sources and screens matched candidates for every role and delivers them on Hire Adda. No job post needed.';

export default function AssistedHiringQuoteForm() {
  const router = useRouter();
  const { user, isAuthenticated, isLoading: isAuthLoading } = useAuth();
  const pricingHref = usePricingHref();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [existing, setExisting] = useState<MyQuoteRequest[] | null>(null);
  const [guestEmail, setGuestEmail] = useState<string | null>(null);
  // A team member without billing access can't open the company's quote page:
  // they see the confirmation here instead (the quote is on the owner's account)
  const team = useTeamContext();
  const seesQuotes = !(user?.role === 'EMPLOYER' && team.isMember) || team.can('billing.view');
  const [sentForTeam, setSentForTeam] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  // A new widget after a failed send: its solved token was used up
  const [turnstileKey, setTurnstileKey] = useState(0);

  const form = useForm<FormInput, unknown, FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { email: user?.email ?? '', roles: [NEW_ROLE] },
  });
  const { register, handleSubmit, setValue, getValues, control, formState } = form;
  const { errors } = formState;
  const roles = useFieldArray({ control, name: 'roles' });
  // What the fields hold, as subscriptions (`useWatch`), never `watch()` while
  // drawing: React Compiler may keep a `watch()` result from the first draw.
  // It did in the roles (3 Dec 2026): opened from Pricing, the first role was
  // drawn before the form had mounted and kept its first, empty values for
  // good, so nothing typed or chosen in it showed (RoleCard).
  const watchedRoles = useWatch({ control, name: 'roles' });
  const [phone, employeeRange, industry, companyCity, hiringTimeline, budget] = useWatch({
    control,
    name: ['phone', 'employeeRange', 'industry', 'companyCity', 'hiringTimeline', 'budgetRange'],
  });

  // The budget takes digits only, shown grouped as in India ("2,50,000"); the
  // caret stays after the digit it followed as the commas come and go
  const onBudgetChange = (e: ChangeEvent<HTMLInputElement>) => {
    const el = e.target;
    const caret = el.selectionStart ?? el.value.length;
    const digitsBefore = el.value.slice(0, caret).replace(/\D/g, '').length;
    setValue('budgetRange', groupedRupees(el.value), {
      shouldValidate: formState.isSubmitted,
      shouldDirty: true,
    });
    requestAnimationFrame(() => {
      if (document.activeElement !== el) return;
      let pos = 0;
      for (let seen = 0; pos < el.value.length && seen < digitsBefore; pos++) {
        if (/\d/.test(el.value[pos])) seen++;
      }
      el.setSelectionRange(pos, pos);
    });
  };

  // A signed-in employer's company and contact details, filling only what is
  // still empty (as QuoteRequestForm)
  useEffect(() => {
    if (isAuthLoading || !isAuthenticated || user?.role !== 'EMPLOYER') return;
    let active = true;
    employerService
      .getCompany()
      .then((res) => {
        if (!active) return;
        const company = res?.data;
        if (!company) return;
        const fill = (
          field:
            | 'companyName'
            | 'contactPerson'
            | 'designation'
            | 'email'
            | 'phone'
            | 'employeeRange'
            | 'industry'
            | 'companyWebsite',
          value?: string | null,
        ) => {
          if (value && !getValues(field)) setValue(field, value);
        };
        fill('companyName', company.companyName);
        fill('contactPerson', company.contactPersonName);
        fill('designation', company.contactPersonDesignation);
        fill('email', user?.email);
        fill('phone', user?.mobileNumber || company.contactPhone);
        fill('industry', company.industry);
        fill('companyWebsite', company.website);
        if (company.companySize) fill('employeeRange', COMPANY_SIZE_TO_RANGE[company.companySize]);
      })
      .catch(() => {
        // No company profile yet: the form stays blank
      });
    return () => {
      active = false;
    };
  }, [isAuthLoading, isAuthenticated, user, getValues, setValue]);

  // How many candidates a role gets, as Settings say (30 Nov 2026: the form
  // had its own figures). Until they arrive, or if they can't, it gives none
  const { data: profileRule } = useQuery({
    queryKey: ['assisted-hiring-quote', 'candidates'],
    queryFn: () => quoteService.assistedHiringCandidates(),
  });

  // Their Assisted Hiring quotes so far (signed in only)
  useEffect(() => {
    if (isAuthLoading) return;
    if (!isAuthenticated) {
      setExisting([]);
      return;
    }
    let active = true;
    quoteService
      .list('ASSISTED_HIRING')
      .then((res) => active && setExisting(res))
      .catch(() => active && setExisting([]));
    return () => {
      active = false;
    };
  }, [isAuthLoading, isAuthenticated]);

  async function onSubmit(values: FormValues) {
    setSubmitting(true);
    setError(null);
    try {
      const result = await quoteService.submitAssistedHiring(
        {
          companyName: values.companyName,
          contactPerson: values.contactPerson,
          designation: text(values.designation),
          email: values.email,
          phone: values.phone,
          employeeRange: text(values.employeeRange),
          industry: text(values.industry),
          companyCity: text(values.companyCity),
          companyWebsite: text(values.companyWebsite),
          hiringTimeline: values.hiringTimeline,
          budgetRange: values.budgetRange ? `₹${values.budgetRange}` : undefined,
          additionalNotes: text(values.additionalNotes),
          roles: values.roles.map((r) => ({
            title: r.title,
            vacancies: r.vacancies,
            level: r.level,
            ctcBand: r.ctcBand,
            locations: r.locations.filter(Boolean),
            workMode: r.workMode,
            employmentType: r.employmentType,
            experienceMin: r.experienceMin,
            experienceMax: r.experienceMax,
            skills: r.skills.filter(Boolean),
            notes: text(r.notes),
          })),
        },
        turnstileToken || undefined,
      );
      formSucceeded('assisted_hiring_quote');
      analytics.track(
        {
          name: 'generate_lead',
          props: { kind: 'assisted_hiring_quote', roles: String(values.roles.length) },
        },
        {
          subject: 'quote',
          ...(result?.id ? { dedupeKey: `generate_lead:quote:${result.id}` } : {}),
          userData: { email: values.email, phone: values.phone },
        },
      );
      if (isAuthenticated && seesQuotes) router.replace(`/billing/quote/${result.id}`);
      else {
        setSentForTeam(isAuthenticated);
        setGuestEmail(values.email);
      }
    } catch (err) {
      formFailed('assisted_hiring_quote', errorCodeOf(err));
      setError((err as unknown as ApiError)?.message ?? 'Submission failed');
      // Tokens are single-use: a fresh widget asks again before a retry
      setTurnstileToken('');
      setTurnstileKey((k) => k + 1);
    } finally {
      setSubmitting(false);
    }
  }

  if (isAuthLoading) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Spinner />
      </div>
    );
  }

  const totalVacancies = (watchedRoles ?? []).reduce((n, r) => n + (Number(r?.vacancies) || 0), 0);
  const turnstileConfigured = Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);
  const canSubmit = !turnstileConfigured || Boolean(turnstileToken);

  const content = guestEmail ? (
    <ThankYou email={guestEmail} signedIn={sentForTeam} />
  ) : (
    // Signed in, it's a dashboard page like the others (full width, the
    // dashboard's header and trail); a guest keeps the marketing page
    <div className={isAuthenticated ? 'space-y-6' : 'mx-auto max-w-4xl px-4 py-10'}>
      {isAuthenticated ? (
        <PageHeader
          back={{ href: pricingHref, label: 'Back to pricing' }}
          title="Assisted Hiring: get a quote"
          description={ASSISTED_QUOTE_INTRO}
        />
      ) : (
        <>
          <BackToPricing />
          <div className="mt-6 flex items-start gap-3">
            <div className="bg-primary/10 text-primary flex h-12 w-12 shrink-0 items-center justify-center rounded-xl">
              <Handshake className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-[var(--text)] sm:text-3xl">
                Assisted Hiring: get a quote
              </h1>
              <p className="mt-1 text-sm text-[var(--text-muted)]">{ASSISTED_QUOTE_INTRO}</p>
            </div>
          </div>
        </>
      )}

      {isAuthenticated && existing && existing.length > 0 && (
        <Card padding="md" className="mt-6 border-blue-300 bg-blue-50">
          <p className="text-sm font-semibold text-blue-900">
            You have {plural(existing.length, 'Assisted Hiring quote')} already
          </p>
          <ul className="mt-2 space-y-1 text-xs">
            {existing.slice(0, 3).map((q) => (
              <li key={q.id}>
                <Link
                  href={`/billing/quote/${q.id}`}
                  className="text-blue-700 underline hover:text-blue-900"
                >
                  {q.companyName}
                  {q.rolesCount ? ` · ${plural(q.rolesCount, 'role')}` : ''} —{' '}
                  {QUOTE_STATUS_LABELS_FOR_CUSTOMER[q.status].toLowerCase()}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <form
        onSubmit={(e) => void handleSubmit(onSubmit)(e)}
        className="mt-6 space-y-6"
        data-track-form="assisted_hiring_quote"
        noValidate
      >
        {/* ── The company and who to talk to ── */}
        <Card padding="lg">
          <h2 className="text-lg font-semibold text-[var(--text)]">Your company</h2>
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            <Input
              label="Company name"
              required
              placeholder="Acme Corp"
              {...register('companyName')}
              error={errors.companyName?.message}
            />
            <Input
              label="Your name"
              required
              placeholder="Jane Doe"
              {...register('contactPerson')}
              error={errors.contactPerson?.message}
            />
            <Input
              label="Designation"
              placeholder="HR Manager"
              {...register('designation')}
              error={errors.designation?.message}
            />
            <Input
              label="Work email"
              required
              type="email"
              {...register('email')}
              error={errors.email?.message}
            />
            <PhoneInput
              label="Phone"
              required
              placeholder="9876xxxxxx"
              value={phone || ''}
              onValueChange={(val) => setValue('phone', val, { shouldValidate: true })}
              error={errors.phone?.message}
            />
            <Select
              label="Company size"
              placeholder="Select…"
              options={EMPLOYEE_RANGES.map((r) => ({ value: r, label: `${r} employees` }))}
              value={employeeRange || ''}
              onChange={(val) => setValue('employeeRange', val, { shouldValidate: true })}
            />
            <ServerAutoSuggest
              label="Industry"
              category="industry"
              allowCreate
              value={industry || ''}
              onChange={(v) => setValue('industry', v as string)}
            />
            <ServerAutoSuggest
              label="City"
              category="location"
              allowCreate
              value={companyCity || ''}
              onChange={(v) => setValue('companyCity', v as string)}
            />
            <Input
              label="Website"
              placeholder="https://acme.com"
              {...register('companyWebsite')}
              error={errors.companyWebsite?.message}
            />
          </div>
        </Card>

        {/* ── The roles ── */}
        <Card padding="lg">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold text-[var(--text)]">
                The roles you are hiring for
              </h2>
              <p className="mt-0.5 text-sm text-[var(--text-muted)]">
                {plural(roles.fields.length, 'role')} ·{' '}
                {plural(totalVacancies, 'vacancy', 'vacancies')}
              </p>
            </div>
          </div>
          {errors.roles?.root?.message && (
            <p className="text-error mt-2 text-sm">{errors.roles.root.message}</p>
          )}
          <div className="mt-4 space-y-4">
            {roles.fields.map((field, i) => (
              <RoleCard
                key={field.id}
                index={i}
                form={form}
                profileRule={profileRule}
                canRemove={roles.fields.length > 1}
                onRemove={() => roles.remove(i)}
              />
            ))}
          </div>
          {roles.fields.length < MAX_ROLES && (
            <Button
              type="button"
              variant="outline"
              className="mt-4"
              onClick={() => roles.append(NEW_ROLE)}
            >
              <Plus className="mr-1.5 h-4 w-4" /> Add another role
            </Button>
          )}
        </Card>

        {/* ── When, and anything else ── */}
        <Card padding="lg">
          <h2 className="text-lg font-semibold text-[var(--text)]">Timing and budget</h2>
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            <Select
              label="When do you need them?"
              required
              placeholder="Select…"
              options={HIRING_TIMELINES.map((t) => ({ value: t, label: HIRING_TIMELINE_LABEL[t] }))}
              value={hiringTimeline || ''}
              onChange={(val) =>
                setValue('hiringTimeline', val as HiringTimeline, { shouldValidate: true })
              }
              error={errors.hiringTimeline?.message}
            />
            {/* An amount in whole rupees: digits only, grouped as in India */}
            <Input
              label="Budget for the service (optional)"
              placeholder="e.g. 25,000"
              inputMode="numeric"
              autoComplete="off"
              leftIcon={
                <span aria-hidden="true" className="text-sm">
                  ₹
                </span>
              }
              value={budget || ''}
              onChange={onBudgetChange}
              error={errors.budgetRange?.message}
            />
          </div>
          {/* The space above goes outside the field: a Textarea's className is its box's */}
          <div className="mt-4">
            <Textarea
              label="Anything else we should know? (optional)"
              rows={3}
              maxLength={2000}
              {...register('additionalNotes')}
              error={errors.additionalNotes?.message}
            />
          </div>
        </Card>

        {error && (
          <p className="text-error text-sm" role="alert">
            {error}
          </p>
        )}

        <Turnstile
          key={turnstileKey}
          onSuccess={setTurnstileToken}
          onExpire={() => setTurnstileToken('')}
        />

        <div className="flex flex-col-reverse items-stretch justify-between gap-3 border-t border-[var(--border)] pt-4 sm:flex-row sm:items-center">
          <p className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)]">
            <ShieldCheck className="h-3 w-3 shrink-0" /> Your details are private: only Hire
            Adda&apos;s team sees them.
          </p>
          <Button
            type="submit"
            variant="primary"
            size="lg"
            isLoading={submitting}
            disabled={!canSubmit}
            tooltip={!canSubmit ? 'Complete the security check above before submitting' : undefined}
          >
            <Send className="mr-2 h-4 w-4" /> Request a quote
          </Button>
        </div>
      </form>
    </div>
  );

  const Layout = isAuthenticated ? DashboardLayout : PublicLayout;
  return (
    <Layout>
      <div className="under-public-header">{content}</div>
      {!isAuthenticated && (
        <div className="border-t border-[var(--border)] bg-white">
          <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 lg:px-8">
            <Breadcrumbs
              items={[{ name: 'Pricing', href: '/pricing' }, { name: 'Assisted Hiring quote' }]}
              withSchema={false}
            />
          </div>
        </div>
      )}
    </Layout>
  );
}

function BackToPricing() {
  const pricingHref = usePricingHref();
  return (
    <Link href={pricingHref} className="text-primary inline-flex items-center gap-2 text-sm">
      <ArrowLeft className="h-4 w-4" /> Back to pricing
    </Link>
  );
}

// ── One role ─────────────────────────────────────────────────────────

function RoleCard({
  index,
  form,
  profileRule,
  canRemove,
  onRemove,
}: {
  index: number;
  form: ReturnType<typeof useForm<FormInput, unknown, FormValues>>;
  /** How many candidates a role gets (nothing until it arrives) */
  profileRule: ProfileRule | undefined;
  canRemove: boolean;
  onRemove: () => void;
}) {
  const { register, setValue, getValues, control } = form;
  // Its own subscriptions, never `watch()` while drawing (React Compiler may
  // keep that from the first draw: see the form's useWatch above), so the
  // card shows each change itself, whenever it was first drawn
  const role = useWatch({ control, name: `roles.${index}` as const });
  const formState = useFormState({ control, name: `roles.${index}` as const });
  const err = formState.errors.roles?.[index];
  const key = <K extends keyof FormInput['roles'][number]>(k: K) => `roles.${index}.${k}` as const;
  const vacancies = Number(role?.vacancies) || 0;
  const level = (role?.level || '') as AssistedHiringLevel | '';
  const ctcBand = (role?.ctcBand || '') as CtcBandKey | '';
  // The level the band suggests, until the employer picks one themselves
  const [levelTouched, setLevelTouched] = useState(false);
  const chooseLevel = (next: AssistedHiringLevel | '') => {
    setLevelTouched(true);
    setValue(key('level'), next as AssistedHiringLevel, {
      shouldValidate: formState.isSubmitted,
    });
  };
  // How many candidates we usually put forward: it depends on the level too
  const candidatesHint =
    !profileRule || vacancies < 1
      ? undefined
      : level
        ? `We usually put forward about ${suggestedProfiles({ vacancies, level, ctcBand }, profileRule)} screened candidates for this`
        : 'Choose the level to see how many candidates we usually put forward';

  return (
    <div className="rounded-xl border border-[var(--border)] p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <p className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
          <Users className="h-4 w-4 text-[var(--text-muted)]" /> Role {index + 1}
        </p>
        {canRemove && (
          <Button type="button" variant="ghost" size="sm" onClick={onRemove}>
            <Trash2 className="mr-1 h-4 w-4" /> Remove
          </Button>
        )}
      </div>
      <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
        <ServerSuggestionInput
          category="job_title"
          label="Role"
          required
          value={role?.title ?? ''}
          onChange={(v) => setValue(key('title'), v, { shouldValidate: formState.isSubmitted })}
          placeholder="e.g. Sales Executive"
          error={err?.title?.message}
        />
        <Input
          label="Vacancies"
          required
          type="number"
          min={1}
          max={MAX_VACANCIES}
          {...register(key('vacancies'))}
          error={err?.vacancies?.message}
          helperText={candidatesHint}
        />
        <Select
          label="Salary range (CTC a year)"
          required
          placeholder="Select…"
          options={CTC_BANDS.map((b) => ({ value: b.key, label: b.label }))}
          value={ctcBand}
          onChange={(val) => {
            setValue(key('ctcBand'), val as CtcBandKey, { shouldValidate: formState.isSubmitted });
            const now = getValues(key('level'));
            const next = levelAfterBand(now, levelTouched, val as CtcBandKey | '');
            if (next !== now) {
              setValue(key('level'), next as AssistedHiringLevel, {
                shouldValidate: formState.isSubmitted,
              });
            }
          }}
          error={err?.ctcBand?.message}
        />
        <Select
          label="Level"
          required
          placeholder="Select…"
          options={LEVELS.map((l) => ({ value: l, label: `${LEVEL_LABEL[l]} · ${LEVEL_HINT[l]}` }))}
          value={level}
          onChange={(val) => chooseLevel(val as AssistedHiringLevel | '')}
          error={err?.level?.message}
        />
        <LevelCheck level={level} ctcBand={ctcBand} onUse={chooseLevel} className="md:col-span-2" />
        <ServerAutoSuggest
          label="Locations"
          category="location"
          multiple
          allowCreate
          maxSelections={10}
          value={(role?.locations as string[]) ?? []}
          onChange={(v) => setValue(key('locations'), v as string[])}
        />
        <div className="grid grid-cols-2 gap-3">
          <Select
            label="Work mode"
            placeholder="Any"
            options={WORK_MODES.map((m) => ({ value: m, label: WORK_MODE_LABEL[m] }))}
            value={(role?.workMode as string) || ''}
            onChange={(val) => setValue(key('workMode'), (val || undefined) as WorkMode)}
          />
          <Select
            label="Employment"
            placeholder="Any"
            options={EMPLOYMENT_TYPES.map((t) => ({ value: t, label: EMPLOYMENT_TYPE_LABEL[t] }))}
            value={(role?.employmentType as string) || ''}
            onChange={(val) =>
              setValue(key('employmentType'), (val || undefined) as EmploymentType)
            }
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Input
            label="Experience from (years)"
            type="number"
            min={0}
            max={50}
            {...register(key('experienceMin'))}
            error={err?.experienceMin?.message}
          />
          <Input
            label="…to (years)"
            type="number"
            min={0}
            max={60}
            {...register(key('experienceMax'))}
            error={err?.experienceMax?.message}
          />
        </div>
        <ServerAutoSuggest
          label="Key skills"
          category="skill"
          multiple
          allowCreate
          maxSelections={30}
          value={(role?.skills as string[]) ?? []}
          onChange={(v) => setValue(key('skills'), v as string[])}
        />
      </div>
      {/* The space above goes outside the field: a Textarea's className is its box's */}
      <div className="mt-4">
        <Textarea
          label="Anything specific about this role? (optional)"
          rows={2}
          maxLength={1000}
          placeholder="Industry background, languages, shift timings, anything that rules a candidate out…"
          {...register(key('notes'))}
          error={err?.notes?.message}
        />
      </div>
    </div>
  );
}

// ── A guest's confirmation ───────────────────────────────────────────

function ThankYou({ email, signedIn = false }: { email: string; signedIn?: boolean }) {
  const pricingHref = usePricingHref();
  if (signedIn) {
    // A team member: the quote went on the company's account
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <div className="bg-success/10 text-success mx-auto flex h-16 w-16 items-center justify-center rounded-full">
          <CheckCircle2 className="h-9 w-9" />
        </div>
        <h1 className="mt-6 text-3xl font-bold tracking-tight text-[var(--text)]">
          Quote request received
        </h1>
        <p className="mt-3 text-base text-[var(--text-secondary)]">
          It is on your company&apos;s account. A Hire Adda specialist will send the custom offer,
          usually within 24 hours, and whoever looks after billing on your team can accept it.
        </p>
        <p className="mt-3 inline-flex items-center gap-2 text-sm text-[var(--text-secondary)]">
          <Mail className="h-4 w-4 shrink-0" /> We have emailed a confirmation to{' '}
          <strong className="break-all">{email}</strong>
        </p>
        <div className="mt-8 flex justify-center">
          <Link href="/employer/assisted-hiring">
            <Button variant="primary" size="lg">
              Assisted Hiring
            </Button>
          </Link>
        </div>
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-2xl px-4 py-16 text-center">
      <div className="bg-success/10 text-success mx-auto flex h-16 w-16 items-center justify-center rounded-full">
        <CheckCircle2 className="h-9 w-9" />
      </div>
      <h1 className="mt-6 text-3xl font-bold tracking-tight text-[var(--text)]">
        Quote request received
      </h1>
      <p className="mt-3 text-base text-[var(--text-secondary)]">
        A Hire Adda specialist will look at your roles and send you a custom offer, usually within
        24 hours. We may call you first to understand them better.
      </p>
      <p className="mt-3 inline-flex items-center gap-2 text-sm text-[var(--text-secondary)]">
        <Mail className="h-4 w-4 shrink-0" /> We have emailed a confirmation to{' '}
        <strong className="break-all">{email}</strong>
      </p>
      <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
        <Link href={pricingHref}>
          <Button variant="outline" size="lg">
            <ArrowLeft className="mr-2 h-4 w-4" /> Back to pricing
          </Button>
        </Link>
        <Link href="/auth/register/employer">
          <Button variant="primary" size="lg">
            Create employer account
          </Button>
        </Link>
      </div>
      <p className="mt-6 text-xs text-[var(--text-muted)]">
        Sign up (or sign in) with {email}: your quote and its offer will be waiting in your account,
        where you accept it and pay.
      </p>
    </div>
  );
}
