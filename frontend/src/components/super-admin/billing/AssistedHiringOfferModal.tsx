'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, Check, IndianRupee, Plus, Send, Trash2 } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/Textarea';
import RadioGroup from '@/components/ui/Radio';
import DatePicker from '@/components/ui/DatePicker';
import Spinner from '@/components/ui/Spinner';
import LevelCheck from '@/components/assisted-hiring/LevelCheck';
import {
  NEW_ROLE_TERMS,
  SuggestedCandidates,
  levelAfter,
  shownProfiles,
  type RoleTermsDraft,
} from '@/components/assisted-hiring/staff/role-terms';
import { showToast } from '@/components/ui/Toast';
import { formatPaise } from '@/types/billing';
import {
  superAdminBillingService,
  type AdminQuoteRow,
  type CreateCustomOfferInput,
} from '@/services/super-admin-billing.service';
import {
  CTC_BANDS,
  DEFAULT_PROFILE_RULE,
  LEVELS,
  LEVEL_LABEL,
  MAX_ROLES,
  MAX_VACANCIES,
  levelWasChosen,
  plural,
  type AssistedHiringLevel,
  type CtcBandKey,
  type OfferRole,
} from '@/constants/assisted-hiring-roles';

/**
 * The Assisted Hiring custom offer (27 Nov 2026; docs/assisted-hiring-quotes/PLAN.md),
 * as the CV Enterprise one (CustomOfferModal) for what they share: the price
 * with GST included or added, the offer's own expiry, a note to the customer
 * and one for staff, and "what they'll get" from the plan's own list.
 *
 * What it sells: the days the service runs once paid (the settings' default,
 * 5), and each role the quote asked for, with its vacancies, level, band and
 * the candidates promised: suggested from its level and vacancies by the
 * settings' rule, which staff may change up to the settings' most. A new
 * band suggests the level as on the quote form, and a pair that rarely goes
 * together asks for a second look. Roles can be added, changed or removed.
 *
 * Each role also says where its brief starts once paid (30 Nov 2026): with
 * the details of the quote's role it came from, whatever staff rename or
 * remove, or of another one, or blank when they make it a different job.
 */

const MAX_NOTE = 2000;
const MAX_SERVICE_DAYS = 60;
const GST_PERCENT = 18;
/** BILLING_CUSTOM_OFFER_EXPIRY_DAYS: when an offer with no date expires */
const DEFAULT_EXPIRY_DAYS = 7;

interface RoleDraft extends RoleTermsDraft {
  key: number;
  title: string;
  /** The quote's role its brief starts from, by its place there, or BLANK_BRIEF */
  quoteRole: string;
}

const BLANK_BRIEF = 'blank';

const whole = (v: string) => (/^\d+$/.test(v.trim()) ? Number(v.trim()) : NaN);
const inRange = (n: number, min: number, max: number) =>
  Number.isInteger(n) && n >= min && n <= max;

/** A role staff add: its brief starts blank */
const newRole = (key: number): RoleDraft => ({
  ...NEW_ROLE_TERMS,
  key,
  title: '',
  quoteRole: BLANK_BRIEF,
});

export default function AssistedHiringOfferModal({
  quote,
  onClose,
  onSent,
}: {
  quote: AdminQuoteRow;
  onClose: () => void;
  onSent: () => void;
}) {
  const rule = quote.assisted?.profileRule ?? DEFAULT_PROFILE_RULE;
  // What each role can start its brief from
  const asked = quote.requirements?.roles ?? [];
  const briefOptions = [
    ...asked.map((r, i) => ({
      value: String(i),
      // Numbered, with its places: two roles can have the same name
      label: `Quote role ${i + 1}: ${r.title}${
        r.locations.length ? ` (${r.locations.slice(0, 2).join(', ')})` : ''
      }`,
    })),
    { value: BLANK_BRIEF, label: 'A blank brief' },
  ];
  // It starts with the quote's roles, each with the candidates suggested for
  // it and its brief starting from itself
  const [roles, setRoles] = useState<RoleDraft[]>(() =>
    asked.length
      ? asked.map((r, i) => ({
          key: i + 1,
          title: r.title,
          vacancies: String(r.vacancies),
          level: r.level,
          levelChosen: levelWasChosen(r.level, r.ctcBand),
          ctcBand: r.ctcBand,
          profiles: null,
          quoteRole: String(i),
        }))
      : [newRole(1)],
  );
  const [price, setPrice] = useState('');
  const [gstMode, setGstMode] = useState<'inclusive' | 'exclusive'>('inclusive');
  const [days, setDays] = useState(String(quote.assisted?.defaultValidityDays ?? 5));
  const [expiresAt, setExpiresAt] = useState('');
  const [customerNote, setCustomerNote] = useState('');
  const [internalNote, setInternalNote] = useState('');
  const [sending, setSending] = useState(false);

  const setRole = (key: number, patch: Partial<RoleDraft>) =>
    setRoles((list) =>
      list.map((r) => {
        if (r.key !== key) return r;
        return { ...r, ...patch, ...levelAfter(r, patch) };
      }),
    );
  // The candidates each role promises: those typed, else those suggested
  const profiles = roles.map((r) => shownProfiles(r, rule));

  const pricePaise = Number.isFinite(Number(price)) ? Math.round(Number(price) * 100) : NaN;
  const daysN = whole(days);
  const roleErrors = roles.map((r, i) => ({
    title: r.title.trim().length >= 2 ? undefined : 'Name the role',
    vacancies: inRange(whole(r.vacancies), 1, MAX_VACANCIES) ? undefined : `1 to ${MAX_VACANCIES}`,
    profiles: inRange(whole(profiles[i]), 1, rule.max)
      ? undefined
      : `1 to ${rule.max} (Settings → Assisted Hiring)`,
  }));
  const errors = {
    price:
      !price.trim() || !Number.isFinite(pricePaise) || pricePaise < 100
        ? 'Enter a price of at least ₹1'
        : undefined,
    days: inRange(daysN, 1, MAX_SERVICE_DAYS) ? undefined : `1 to ${MAX_SERVICE_DAYS} days`,
    roles: roles.length === 0 ? 'Add at least one role' : undefined,
  };
  const valid =
    Object.values(errors).every((e) => !e) &&
    roleErrors.every((e) => !e.title && !e.vacancies && !e.profiles);

  const offerRoles: OfferRole[] = roles
    .map((r, i) => ({ ...r, profiles: profiles[i] }))
    .filter((r, i) => !roleErrors[i].title && !roleErrors[i].vacancies && !roleErrors[i].profiles)
    .map((r) => ({
      title: r.title.trim(),
      vacancies: whole(r.vacancies),
      level: r.level || null,
      ctcBand: r.ctcBand || null,
      profilesCommitted: whole(r.profiles),
      quoteRole: r.quoteRole === BLANK_BRIEF ? null : Number(r.quoteRole),
    }));
  const vacancies = offerRoles.reduce((n, r) => n + r.vacancies, 0);
  const candidates = offerRoles.reduce((n, r) => n + r.profilesCommitted, 0);

  const totalPaise = !Number.isFinite(pricePaise)
    ? 0
    : gstMode === 'inclusive'
      ? pricePaise
      : pricePaise + Math.round((pricePaise * GST_PERCENT) / 100);
  const taxablePaise =
    gstMode === 'inclusive' ? Math.round((totalPaise * 100) / (100 + GST_PERCENT)) : pricePaise;
  const gstPaise = totalPaise - taxablePaise;

  // What the plan will list, as the API builds it (where a brief starts
  // doesn't change it)
  const featureArgs = {
    roles: offerRoles.map((r) => ({ ...r, quoteRole: undefined })),
    validityDays: inRange(daysN, 1, MAX_SERVICE_DAYS) ? daysN : 5,
  };
  const { data: inclusions, isFetching: inclusionsLoading } = useQuery({
    queryKey: ['super-admin', 'ah-offer-features', featureArgs],
    queryFn: () => superAdminBillingService.assistedHiringOfferFeatures(featureArgs),
    enabled: offerRoles.length > 0,
    staleTime: 60_000,
    placeholderData: (prev) => prev,
  });

  const liveOffer = (quote.offers ?? []).find(
    (o) =>
      (o.status === 'SENT' || (o.status === 'ACCEPTED' && !o.acceptedOrderId)) &&
      !o.metadata?.replacedById &&
      !o.metadata?.withdrawnAt,
  );
  const expiryText = expiresAt
    ? new Date(expiresAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
    : `${DEFAULT_EXPIRY_DAYS} days after sending`;

  async function send() {
    if (!valid || sending) return;
    setSending(true);
    const input: CreateCustomOfferInput = {
      basePricePaise: pricePaise,
      gstInclusive: gstMode === 'inclusive',
      validityDays: daysN,
      hiringRoles: offerRoles,
      ...(customerNote.trim() ? { customerNote: customerNote.trim() } : {}),
      ...(internalNote.trim() ? { internalNote: internalNote.trim() } : {}),
      ...(expiresAt ? { expiresAt: new Date(expiresAt).toISOString() } : {}),
    };
    try {
      const result = await superAdminBillingService.createOffer(quote.id, input);
      showToast.success(
        result.replaced
          ? 'Offer sent. It replaces the earlier offer, which can no longer be accepted.'
          : quote.userId
            ? 'Offer sent. The customer has been told on every channel.'
            : `Offer sent. As a guest they are emailed it at ${quote.email}, with how to sign up to accept it.`,
      );
      onSent();
    } catch (err) {
      showToast.error((err as Error).message ?? 'The offer could not be sent');
      setSending(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={sending ? () => {} : onClose}
      title="Send an Assisted Hiring offer"
      size="lg"
      trackForm="assisted-hiring-offer"
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={onClose} disabled={sending}>
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={() => void send()}
            isLoading={sending}
            disabled={!valid || sending}
            leftIcon={<Send className="h-4 w-4" />}
          >
            Send offer
          </Button>
        </div>
      }
    >
      <div className="space-y-6">
        <div className="space-y-2 text-sm text-[var(--text-secondary)]">
          <p>
            Assisted Hiring priced for <strong>{quote.companyName}</strong>.{' '}
            {quote.userId
              ? 'They get it by email, WhatsApp and on their quote page, and pay to start.'
              : `A guest quote: they are emailed it at ${quote.email}, with how to sign up (or in) with that email to accept and pay.`}
          </p>
          {liveOffer && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Sending this replaces the offer sent{' '}
              {new Date(liveOffer.createdAt).toLocaleDateString('en-IN')}: from then on, only this
              one can be accepted.
            </p>
          )}
        </div>

        {/* The roles */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold text-[var(--text)]">Roles and candidates</h3>
            <p className="text-xs text-[var(--text-muted)]">
              Suggested by level and vacancies, at most {rule.max} (Settings → Assisted Hiring)
            </p>
          </div>
          {errors.roles && <p className="text-error text-sm">{errors.roles}</p>}
          <div className="space-y-3">
            {roles.map((r, i) => (
              <div key={r.key} className="rounded-lg border border-[var(--border)] p-3">
                <div className="grid gap-3 sm:grid-cols-[1fr_7rem_8rem]">
                  <Input
                    label="Role"
                    value={r.title}
                    maxLength={160}
                    onChange={(e) => setRole(r.key, { title: e.target.value })}
                    error={r.title ? roleErrors[i].title : undefined}
                  />
                  <Input
                    label="Vacancies"
                    type="number"
                    min={1}
                    max={MAX_VACANCIES}
                    value={r.vacancies}
                    onChange={(e) => setRole(r.key, { vacancies: e.target.value })}
                    error={roleErrors[i].vacancies}
                  />
                  <Input
                    label="Candidates"
                    type="number"
                    min={1}
                    max={rule.max}
                    value={profiles[i]}
                    onChange={(e) => setRole(r.key, { profiles: e.target.value })}
                    error={roleErrors[i].profiles}
                  />
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                  <Select
                    label="Level"
                    placeholder="Select…"
                    options={LEVELS.map((l) => ({ value: l, label: LEVEL_LABEL[l] }))}
                    value={r.level}
                    onChange={(v) => setRole(r.key, { level: v as AssistedHiringLevel | '' })}
                  />
                  <Select
                    label="CTC band"
                    placeholder="Select…"
                    options={CTC_BANDS.map((b) => ({ value: b.key, label: b.label }))}
                    value={r.ctcBand}
                    onChange={(v) => setRole(r.key, { ctcBand: v as CtcBandKey | '' })}
                  />
                  {roles.length > 1 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setRoles((list) => list.filter((x) => x.key !== r.key))}
                      aria-label={`Remove ${r.title || 'this role'}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </div>
                <LevelCheck
                  level={r.level}
                  ctcBand={r.ctcBand}
                  onUse={(level) => setRole(r.key, { level })}
                  className="mt-3"
                />
                <div className="mt-2">
                  <SuggestedCandidates
                    role={r}
                    rule={rule}
                    onUse={() => setRole(r.key, { profiles: null })}
                  />
                </div>
                {asked.length > 0 && (
                  <Select
                    className="mt-3"
                    label="Their brief starts from"
                    clearable={false}
                    options={briefOptions}
                    value={r.quoteRole}
                    onChange={(v) => setRole(r.key, { quoteRole: v })}
                    helperText={
                      r.quoteRole === BLANK_BRIEF
                        ? 'Only the salary is filled in, from the CTC band.'
                        : 'Its skills, places, work mode, experience and note are filled in, and the salary from the CTC band. If this is now a different job, choose a blank brief.'
                    }
                  />
                )}
              </div>
            ))}
          </div>
          {roles.length < MAX_ROLES && (
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                // A fresh key that no row has
                setRoles((list) => [...list, newRole(Math.max(0, ...list.map((x) => x.key)) + 1)])
              }
              leftIcon={<Plus className="h-4 w-4" />}
            >
              Add a role
            </Button>
          )}
        </section>

        {/* Price */}
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-[var(--text)]">Price</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Price (₹)"
              type="number"
              min={1}
              step="0.01"
              inputMode="decimal"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="25000"
              leftIcon={<IndianRupee className="h-4 w-4" />}
              error={price ? errors.price : undefined}
            />
            <div>
              <p className="mb-1.5 text-sm font-medium text-[var(--text)]">GST</p>
              <RadioGroup
                name="ah-offer-gst"
                orientation="horizontal"
                value={gstMode}
                onChange={(v) => setGstMode(v === 'exclusive' ? 'exclusive' : 'inclusive')}
                options={[
                  { value: 'inclusive', label: 'Included in the price' },
                  { value: 'exclusive', label: `+ GST (${GST_PERCENT}%)` },
                ]}
              />
            </div>
          </div>
          {totalPaise > 0 && (
            <div className="rounded-lg border border-[var(--border)] p-3 text-sm">
              <div className="flex flex-wrap justify-between gap-x-4 gap-y-1">
                <span className="text-[var(--text-muted)]">
                  Before GST{' '}
                  <strong className="text-[var(--text)]">{formatPaise(taxablePaise)}</strong>
                </span>
                <span className="text-[var(--text-muted)]">
                  GST {GST_PERCENT}%{' '}
                  <strong className="text-[var(--text)]">{formatPaise(gstPaise)}</strong>
                </span>
                <span className="text-[var(--text-muted)]">
                  They pay <strong className="text-[var(--text)]">{formatPaise(totalPaise)}</strong>
                </span>
              </div>
              {candidates > 0 && (
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  {formatPaise(Math.round(totalPaise / candidates))} per candidate,{' '}
                  {vacancies > 0
                    ? `${formatPaise(Math.round(totalPaise / vacancies))} per vacancy, `
                    : ''}
                  GST included
                </p>
              )}
            </div>
          )}
        </section>

        {/* The service and the offer */}
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-[var(--text)]">Service and offer</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Service (days from payment)"
              type="number"
              min={1}
              max={MAX_SERVICE_DAYS}
              value={days}
              onChange={(e) => setDays(e.target.value)}
              leftIcon={<CalendarClock className="h-4 w-4" />}
              error={errors.days}
              helperText={errors.days ? undefined : 'The specialist can extend it later'}
            />
            <div>
              <p className="mb-1.5 text-sm font-medium text-[var(--text)]">Offer valid until</p>
              <DatePicker mode="datetime" value={expiresAt} onChange={setExpiresAt} />
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Left empty, it ends {DEFAULT_EXPIRY_DAYS} days after sending. They are reminded the
                day before; after it, it can&apos;t be accepted or paid.
              </p>
            </div>
          </div>
          <Textarea
            label="Note to the customer"
            rows={3}
            maxLength={MAX_NOTE}
            showCount
            value={customerNote}
            onChange={(e) => setCustomerNote(e.target.value)}
            placeholder="How we will run it, what we need from them, terms…"
            helperText="Shown on their offer and in the email."
          />
          <Textarea
            label="Internal note"
            rows={2}
            maxLength={MAX_NOTE}
            showCount
            value={internalNote}
            onChange={(e) => setInternalNote(e.target.value)}
            placeholder="Approvals, discount reasons…"
            helperText="Only Hire Adda staff see it."
          />
        </section>

        {/* Summary */}
        <section className="rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-4">
          <h3 className="text-sm font-semibold text-[var(--text)]">What they&apos;ll get</h3>
          <p className="mt-1 text-sm text-[var(--text)]">
            {totalPaise > 0 ? (
              <>
                <strong>{formatPaise(totalPaise)}</strong> GST included
                {gstMode === 'exclusive' && ` (${formatPaise(pricePaise)} + GST)`}
              </>
            ) : (
              'Enter a price'
            )}
            {` · ${plural(offerRoles.length, 'role')}, ${plural(vacancies, 'vacancy', 'vacancies')}, ${plural(candidates, 'candidate')}`}
            {inRange(daysN, 1, MAX_SERVICE_DAYS) && ` · ${daysN} days`}
            {` · offer valid until ${expiryText}`}
          </p>
          {inclusions && inclusions.length > 0 ? (
            <ul className="mt-2 grid gap-1 sm:grid-cols-2">
              {inclusions.map((label) => (
                <li
                  key={label}
                  className="flex items-start gap-1.5 text-sm text-[var(--text-secondary)]"
                >
                  <Check
                    className="mt-0.5 h-3.5 w-3.5 flex-none text-emerald-600"
                    aria-hidden="true"
                  />
                  {label}
                </li>
              ))}
            </ul>
          ) : inclusionsLoading ? (
            <div className="mt-2">
              <Spinner size="sm" />
            </div>
          ) : null}
        </section>
      </div>
    </Modal>
  );
}
