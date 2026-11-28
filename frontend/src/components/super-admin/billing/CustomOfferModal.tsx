'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, Check, IndianRupee, Send, Users } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/Textarea';
import Switch from '@/components/ui/Switch';
import RadioGroup from '@/components/ui/Radio';
import DatePicker from '@/components/ui/DatePicker';
import Spinner from '@/components/ui/Spinner';
import { showToast } from '@/components/ui/Toast';
import { formatPaise } from '@/types/billing';
import {
  superAdminBillingService,
  type AdminQuoteRow,
  type CreateCustomOfferInput,
} from '@/services/super-admin-billing.service';

/**
 * The CV Enterprise custom offer (23 Nov 2026), in the shared Modal instead of
 * a form that opened unseen at the foot of the quote page.
 *
 * Prefilled with what the customer asked (CV access, validity, seats). CV
 * unlocks and search results are each a number or unlimited; the price
 * includes GST or has GST added, with the breakdown and the cost per CV live;
 * bulk download, Webhooks & API and dedicated support can be left out; a note
 * goes to the customer (their offer and the email) and another stays with
 * staff. "What they'll get" is the plan's own feature list (the API builds the
 * plan from the same function). Sending replaces any offer they could still
 * accept: only the newest can be.
 */

/** The backend's limits (quote.routes.ts createOfferSchema) */
const MAX_VALIDITY_DAYS = 730;
const MAX_CV_UNLOCKS = 1_000_000;
const MAX_SEATS = 1000;
const MAX_SEARCH_RESULTS = 100_000_000;
const MAX_NOTE = 2000;
const GST_PERCENT = 18;
/** BILLING_CUSTOM_OFFER_EXPIRY_DAYS: when an offer with no date expires */
const DEFAULT_EXPIRY_DAYS = 7;

type Mode = 'fixed' | 'unlimited';

const whole = (v: string) => (/^\d+$/.test(v.trim()) ? Number(v.trim()) : NaN);
const inRange = (n: number, min: number, max: number) =>
  Number.isInteger(n) && n >= min && n <= max;

export default function CustomOfferModal({
  quote,
  onClose,
  onSent,
}: {
  quote: AdminQuoteRow;
  onClose: () => void;
  /** After the offer is sent (the page reloads the quote) */
  onSent: () => void;
}) {
  // What the customer asked for, to start from
  const [price, setPrice] = useState('');
  const [gstMode, setGstMode] = useState<'inclusive' | 'exclusive'>('inclusive');
  const [validity, setValidity] = useState(String(quote.validityDays ?? 90));
  const [seats, setSeats] = useState(String(quote.expectedSeats ?? 5));
  const [cvMode, setCvMode] = useState<Mode>('fixed');
  const [cvUnlocks, setCvUnlocks] = useState(String(quote.requiredCvCount ?? 1000));
  const [searchMode, setSearchMode] = useState<Mode>('unlimited');
  const [searchResults, setSearchResults] = useState('5000');
  const [bulkDownload, setBulkDownload] = useState(true);
  const [webhooksApi, setWebhooksApi] = useState(true);
  const [dedicatedSupport, setDedicatedSupport] = useState(true);
  const [expiresAt, setExpiresAt] = useState('');
  const [customerNote, setCustomerNote] = useState('');
  const [internalNote, setInternalNote] = useState('');
  const [sending, setSending] = useState(false);

  const priceRupees = Number(price);
  const pricePaise = Number.isFinite(priceRupees) ? Math.round(priceRupees * 100) : NaN;
  const validityN = whole(validity);
  const seatsN = whole(seats);
  const cvN = whole(cvUnlocks);
  const searchN = whole(searchResults);

  const errors = {
    price:
      !price.trim() || !Number.isFinite(pricePaise) || pricePaise < 100
        ? 'Enter a price of at least ₹1'
        : undefined,
    validity: inRange(validityN, 1, MAX_VALIDITY_DAYS)
      ? undefined
      : `A whole number of days from 1 to ${MAX_VALIDITY_DAYS}`,
    seats: inRange(seatsN, 1, MAX_SEATS) ? undefined : `A whole number from 1 to ${MAX_SEATS}`,
    cv:
      cvMode === 'unlimited' || inRange(cvN, 1, MAX_CV_UNLOCKS)
        ? undefined
        : `A whole number from 1 to ${MAX_CV_UNLOCKS.toLocaleString('en-IN')}`,
    search:
      searchMode === 'unlimited' || inRange(searchN, 1, MAX_SEARCH_RESULTS)
        ? undefined
        : `A whole number from 1 to ${MAX_SEARCH_RESULTS.toLocaleString('en-IN')}`,
  };
  const valid = Object.values(errors).every((e) => !e);

  // The price as the customer pays it
  const totalPaise = !Number.isFinite(pricePaise)
    ? 0
    : gstMode === 'inclusive'
      ? pricePaise
      : pricePaise + Math.round((pricePaise * GST_PERCENT) / 100);
  const taxablePaise =
    gstMode === 'inclusive' ? Math.round((totalPaise * 100) / (100 + GST_PERCENT)) : pricePaise;
  const gstPaise = totalPaise - taxablePaise;
  const perCvPaise = cvMode === 'fixed' && cvN > 0 && totalPaise > 0 ? totalPaise / cvN : null;

  // What the plan will include, as the API builds it
  const featureArgs = {
    cvUnlocks: cvMode === 'fixed' && inRange(cvN, 1, MAX_CV_UNLOCKS) ? cvN : 0,
    cvUnlocksUnlimited: cvMode === 'unlimited',
    seats: inRange(seatsN, 1, MAX_SEATS) ? seatsN : 1,
    searchResults:
      searchMode === 'fixed' && inRange(searchN, 1, MAX_SEARCH_RESULTS) ? searchN : undefined,
    bulkDownload,
    webhooksApi,
    dedicatedSupport,
  };
  const { data: inclusions, isFetching: inclusionsLoading } = useQuery({
    queryKey: ['super-admin', 'offer-features', featureArgs],
    queryFn: () => superAdminBillingService.offerFeatures(featureArgs),
    staleTime: 60_000,
    placeholderData: (prev) => prev,
  });

  // An offer the customer could still accept: this one takes its place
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
      validityDays: validityN,
      ...(cvMode === 'unlimited' ? { cvUnlocksUnlimited: true } : { cvUnlocks: cvN }),
      seats: seatsN,
      searchResults: searchMode === 'fixed' ? searchN : null,
      extras: { bulkDownload, webhooksApi, dedicatedSupport },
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
            ? 'Offer sent. The customer has been emailed.'
            : `Offer sent. As a guest they are emailed it at ${quote.email}, with how to sign up to accept it.`,
      );
      onSent();
    } catch (err) {
      showToast.error((err as Error).message ?? 'The offer could not be sent');
      setSending(false);
    }
  }

  const asked = [
    quote.requiredCvCount ? `${quote.requiredCvCount.toLocaleString('en-IN')} CVs` : null,
    quote.validityDays ? `${quote.validityDays} days` : null,
    quote.expectedSeats
      ? `${quote.expectedSeats} seat${quote.expectedSeats === 1 ? '' : 's'}`
      : null,
    quote.budgetRange ? `budget ${quote.budgetRange}` : null,
  ].filter(Boolean);

  return (
    <Modal
      isOpen
      onClose={sending ? () => {} : onClose}
      title="Send a custom offer"
      size="lg"
      trackForm="custom-offer"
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
            A CV Enterprise plan made for <strong>{quote.companyName}</strong>.{' '}
            {quote.userId
              ? 'They get it by email and on their quote page, and pay to start.'
              : `This is a guest quote: they are emailed the offer at ${quote.email}, with how to sign up (or in) with that email to accept and pay. The quote links to the account on its own then.`}
          </p>
          {asked.length > 0 && (
            <p className="rounded-lg bg-[var(--bg-secondary)] px-3 py-2 text-xs">
              They asked for: {asked.join(' · ')}
            </p>
          )}
          {liveOffer && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Sending this replaces the offer sent{' '}
              {new Date(liveOffer.createdAt).toLocaleDateString('en-IN')}: from then on, only this
              one can be accepted.
            </p>
          )}
        </div>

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
              placeholder="75000"
              leftIcon={<IndianRupee className="h-4 w-4" />}
              error={price ? errors.price : undefined}
            />
            <div>
              <p className="mb-1.5 text-sm font-medium text-[var(--text)]">GST</p>
              <RadioGroup
                name="offer-gst"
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
              {perCvPaise !== null && (
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  {formatPaise(Math.round(perCvPaise))} per CV unlock, GST included
                </p>
              )}
            </div>
          )}
        </section>

        {/* The plan */}
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-[var(--text)]">The plan</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Validity (days)"
              type="number"
              min={1}
              max={MAX_VALIDITY_DAYS}
              value={validity}
              onChange={(e) => setValidity(e.target.value)}
              leftIcon={<CalendarClock className="h-4 w-4" />}
              error={errors.validity}
            />
            <Input
              label="Seats"
              type="number"
              min={1}
              max={MAX_SEATS}
              value={seats}
              onChange={(e) => setSeats(e.target.value)}
              leftIcon={<Users className="h-4 w-4" />}
              error={errors.seats}
              // Backend teamSeatAllowance: the count includes the owner
              helperText={errors.seats ? undefined : 'People in all, the owner included'}
            />
          </div>

          <div>
            <p className="mb-1.5 text-sm font-medium text-[var(--text)]">CV unlocks</p>
            <RadioGroup
              name="offer-cv-unlocks"
              orientation="horizontal"
              value={cvMode}
              onChange={(v) => setCvMode(v === 'unlimited' ? 'unlimited' : 'fixed')}
              options={[
                { value: 'fixed', label: 'A number' },
                { value: 'unlimited', label: 'Unlimited' },
              ]}
            />
            {cvMode === 'fixed' ? (
              <Input
                className="mt-2"
                type="number"
                min={1}
                max={MAX_CV_UNLOCKS}
                aria-label="Number of CV unlocks"
                value={cvUnlocks}
                onChange={(e) => setCvUnlocks(e.target.value)}
                error={errors.cv}
              />
            ) : (
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Every candidate&apos;s contact details open without counting.
              </p>
            )}
          </div>

          <div>
            <p className="mb-1.5 text-sm font-medium text-[var(--text)]">Search results</p>
            <RadioGroup
              name="offer-search-quota"
              orientation="horizontal"
              value={searchMode}
              onChange={(v) => setSearchMode(v === 'fixed' ? 'fixed' : 'unlimited')}
              options={[
                { value: 'unlimited', label: 'Unlimited' },
                { value: 'fixed', label: 'A number' },
              ]}
            />
            {searchMode === 'fixed' && (
              <Input
                className="mt-2"
                type="number"
                min={1}
                max={MAX_SEARCH_RESULTS}
                aria-label="Number of search results"
                value={searchResults}
                onChange={(e) => setSearchResults(e.target.value)}
                error={errors.search}
              />
            )}
            {/* Backend search-metering.ts: per new candidate, 60-day re-view window */}
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              {searchMode === 'fixed'
                ? 'Shared by the team. Each new candidate they see from the CV database uses one, as on CV Lite and Pro; seeing someone again within 60 days is free.'
                : 'The team can search as much as they like; nothing is counted.'}
            </p>
          </div>
        </section>

        {/* Included extras */}
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-[var(--text)]">Included extras</h3>
          <Switch
            id="offer-bulk-download"
            label="Bulk CV download"
            description="Download many candidates' CVs at once."
            checked={bulkDownload}
            onChange={() => setBulkDownload((v) => !v)}
          />
          <Switch
            id="offer-webhooks-api"
            label="Webhooks & API"
            description="Hiring events sent to their systems, and their jobs and applications read through the API."
            checked={webhooksApi}
            onChange={() => setWebhooksApi((v) => !v)}
          />
          <Switch
            id="offer-dedicated-support"
            label="Dedicated support"
            description="A named contact at Hire Adda for their team."
            checked={dedicatedSupport}
            onChange={() => setDedicatedSupport((v) => !v)}
          />
        </section>

        {/* The offer itself */}
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-[var(--text)]">Offer</h3>
          <div>
            <p className="mb-1.5 text-sm font-medium text-[var(--text)]">Offer valid until</p>
            <DatePicker mode="datetime" value={expiresAt} onChange={setExpiresAt} />
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Left empty, it expires {DEFAULT_EXPIRY_DAYS} days after sending.
            </p>
          </div>
          <Textarea
            label="Note to the customer"
            rows={3}
            maxLength={MAX_NOTE}
            showCount
            value={customerNote}
            onChange={(e) => setCustomerNote(e.target.value)}
            placeholder="What's included, terms, how we'll onboard their team…"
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

        {/* Summary: exactly what they'll get */}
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
            {inRange(validityN, 1, MAX_VALIDITY_DAYS) && ` · ${validityN} days`}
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
          {customerNote.trim() && (
            <p className="mt-2 border-t border-[var(--border)] pt-2 text-xs text-[var(--text-muted)]">
              With your note.
            </p>
          )}
        </section>
      </div>
    </Modal>
  );
}
