'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  BadgeCheck,
  Building2,
  ExternalLink,
  Handshake,
  Link2,
  Mail,
  Phone,
  Undo2,
  UserRound,
  X,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import Select from '@/components/ui/Select';
import Spinner from '@/components/ui/Spinner';
import BillingNav from '@/components/super-admin/billing/BillingNav';
import CustomOfferModal from '@/components/super-admin/billing/CustomOfferModal';
import AssistedHiringOfferModal from '@/components/super-admin/billing/AssistedHiringOfferModal';
import {
  superAdminBillingService,
  type AdminQuoteOffer,
  type AdminQuotePerson,
  type AdminQuoteRow,
} from '@/services/super-admin-billing.service';
import { confirmDialog, promptDialog } from '@/components/ui/dialog-service';
import { showToast } from '@/components/ui/Toast';
import { formatPaise } from '@/types/billing';
import { useListHref } from '@/hooks/use-url-state';
import { usePermissions } from '@/hooks/use-permissions';
import {
  OFFER_STATE_LABELS,
  OFFER_STATE_VARIANTS,
  QUOTE_KIND_LABELS,
  QUOTE_STATUS_LABELS,
  offerPriceText,
  offerState,
} from '@/constants/quotes';
import {
  EMPLOYMENT_TYPE_LABEL,
  HIRING_TIMELINE_LABEL,
  plural,
  roleDetail,
  type EmploymentType,
} from '@/constants/assisted-hiring-roles';

/**
 * A quote for staff (rebuilt 23 Nov 2026; Assisted Hiring quotes since 27 Nov
 * 2026): everything the customer sent (an Assisted Hiring quote: its roles),
 * who on the team has it and when it's due, the account behind it, and every
 * offer with what it includes and where it stands. The custom offer opens in
 * a modal, the kind's own.
 */

// Admins reach this page when granted 'billing.quotes.view'. The role gate must admit
// ADMIN or DashboardLayout redirects them to '/' before the permission
// gate ever runs.
const ROLE = ['ADMIN', 'SUPER_ADMIN'];

/** A quote that's finished takes no new offers (quote.service CLOSED_QUOTE_STATUSES) */
const CLOSED: AdminQuoteRow['status'][] = ['REJECTED', 'CONVERTED', 'WITHDRAWN'];

/** "12,000 search results", or "unlimited search" (null: every offer before 22 Nov 2026) */
function searchQuotaText(searchResults: number | null | undefined): string {
  return typeof searchResults === 'number'
    ? `${searchResults.toLocaleString('en-IN')} search results`
    : 'unlimited search';
}

const personName = (p: Pick<AdminQuotePerson, 'firstName' | 'lastName' | 'email'>) =>
  [p.firstName, p.lastName].filter(Boolean).join(' ').trim() || p.email;

const when = (iso: string) => new Date(iso).toLocaleString('en-IN');
const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN');

export default function QuoteDetailPage() {
  // "Back to …" returns to the list as it was left
  const listHref = useListHref('/super-admin/billing/quotes');
  const params = useParams();
  const id = String(params?.id ?? '');
  const { can } = usePermissions();
  const canRespond = can('billing.quotes.respond');
  const canConvert = can('billing.quotes.convert');

  const [quote, setQuote] = useState<AdminQuoteRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showOffer, setShowOffer] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [assignees, setAssignees] = useState<Array<AdminQuotePerson & { role: string }>>([]);

  const load = useCallback(async () => {
    setError(null);
    try {
      setQuote(await superAdminBillingService.getQuoteAdmin(id));
    } catch (err) {
      setError((err as Error).message ?? 'Failed to load quote');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    if (!id) return;
    void load();
  }, [id, load]);

  // Staff for the Assign picker, and to name who wrote each note
  useEffect(() => {
    if (!canRespond) return;
    let active = true;
    superAdminBillingService
      .listQuoteAssignees()
      .then((rows) => {
        if (active) setAssignees(rows);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [canRespond]);
  const staffName = useMemo(() => {
    const byId = new Map(assignees.map((a) => [a.id, personName(a)]));
    return (userId: string | null | undefined) => (userId ? (byId.get(userId) ?? 'Staff') : null);
  }, [assignees]);

  async function run(key: string, action: () => Promise<unknown>, done: string) {
    setBusy(key);
    try {
      await action();
      showToast.success(done);
      await load();
    } catch (err) {
      showToast.error((err as Error).message ?? 'Action failed');
    } finally {
      setBusy(null);
    }
  }

  async function markContacted() {
    await run(
      'contacted',
      () => superAdminBillingService.markQuoteContacted(id),
      'Marked contacted',
    );
  }

  async function reject() {
    const reason = await promptDialog({
      title: 'Reject quote',
      label: 'Reason (the customer sees it on their quote page)',
      multiline: true,
      required: true,
      confirmLabel: 'Reject quote',
    });
    if (!reason) return;
    await run('reject', () => superAdminBillingService.rejectQuote(id, reason), 'Quote rejected');
  }

  async function assign(assignedToId: string) {
    await run(
      'assign',
      () => superAdminBillingService.assignQuote(id, assignedToId || null),
      assignedToId ? 'Quote assigned' : 'Quote unassigned',
    );
  }

  async function withdraw(offer: AdminQuoteOffer) {
    const reason = await promptDialog({
      title: 'Withdraw this offer',
      message: 'The customer can no longer accept it or pay for it.',
      label: 'Reason (staff only, optional)',
      multiline: true,
      confirmLabel: 'Withdraw offer',
    });
    if (reason === null) return;
    await run(
      `withdraw-${offer.id}`,
      () => superAdminBillingService.withdrawOffer(offer.id, reason || undefined),
      'Offer withdrawn',
    );
  }

  async function linkAccount(current: AdminQuoteRow) {
    let email: string | null;
    if (current.matchingAccount) {
      const ok = await confirmDialog({
        title: 'Link to this account',
        message: `Link the quote to ${personName(current.matchingAccount)} (${current.matchingAccount.email})? It shows on their quote page, and they hear of any offer waiting.`,
        confirmLabel: 'Link',
      });
      email = ok ? current.matchingAccount.email : null;
    } else {
      email = await promptDialog({
        title: 'Link to an account',
        message: 'The employer account it goes to. They hear of any offer waiting.',
        label: 'Employer account email',
        defaultValue: current.email,
        required: true,
        confirmLabel: 'Link',
      });
    }
    if (!email) return;
    await run(
      'link',
      () => superAdminBillingService.linkQuoteAccount(id, email),
      'Quote linked to the account',
    );
  }

  if (loading) {
    return (
      <DashboardLayout requiredRole={ROLE} requiredPermission="billing.quotes.view">
        <div className="flex min-h-[40dvh] items-center justify-center">
          <Spinner size="lg" />
        </div>
      </DashboardLayout>
    );
  }

  if (!quote) {
    return (
      <DashboardLayout requiredRole={ROLE} requiredPermission="billing.quotes.view">
        <div className="px-6 py-8">
          <Card padding="lg">
            <p className="text-[var(--text-muted)]">{error ?? 'Quote not found.'}</p>
          </Card>
        </div>
      </DashboardLayout>
    );
  }

  const closed = CLOSED.includes(quote.status);
  const early = quote.status === 'NEW' || quote.status === 'IN_REVIEW';
  const slaBreached = early && Boolean(quote.slaDueAt) && new Date(quote.slaDueAt!) < new Date();
  const staffNotes = quote.metadata?.staffNotes ?? [];
  const offers = quote.offers ?? [];
  const kind = quote.kind ?? 'CV_ENTERPRISE';
  const assisted = kind === 'ASSISTED_HIRING';
  const req = quote.requirements;

  return (
    <DashboardLayout requiredRole={ROLE} requiredPermission="billing.quotes.view">
      <div className="mx-auto max-w-5xl px-6 py-8">
        <BillingNav active="quotes" />
        <Link href={listHref} className="text-primary mt-6 inline-flex items-center gap-2 text-sm">
          <ArrowLeft className="h-4 w-4" /> Back to quotes
        </Link>
        <div className="mt-4 mb-6 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-3xl font-bold text-[var(--text)]">{quote.companyName}</h1>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              {QUOTE_KIND_LABELS[kind]} · Submitted {when(quote.createdAt)}
              {quote.userId ? '' : ' · as a guest'}
            </p>
          </div>
          <Badge
            variant={
              quote.status === 'CONVERTED'
                ? 'success'
                : quote.status === 'REJECTED' || quote.status === 'WITHDRAWN'
                  ? 'neutral'
                  : quote.status === 'ACCEPTED'
                    ? 'warning'
                    : 'info'
            }
          >
            {QUOTE_STATUS_LABELS[quote.status]}
          </Badge>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_300px]">
          <div className="space-y-4">
            <Card padding="lg">
              <h2 className="mb-3 text-lg font-semibold text-[var(--text)]">Contact</h2>
              <div className="space-y-1.5 text-sm">
                <Row k="Person" v={quote.contactPerson} />
                {quote.designation && <Row k="Designation" v={quote.designation} />}
                <Row
                  k="Email"
                  v={
                    <a
                      href={`mailto:${quote.email}`}
                      className="text-primary inline-flex items-center gap-1 hover:underline"
                    >
                      <Mail className="h-3.5 w-3.5" /> {quote.email}
                    </a>
                  }
                />
                <Row
                  k="Phone"
                  v={
                    <a
                      href={`tel:${quote.phone}`}
                      className="text-primary inline-flex items-center gap-1 hover:underline"
                    >
                      <Phone className="h-3.5 w-3.5" /> {quote.phone}
                    </a>
                  }
                />
                {quote.employeeRange && (
                  <Row k="Company size" v={`${quote.employeeRange} employees`} />
                )}
              </div>
            </Card>

            {assisted ? (
              <Card padding="lg">
                <h2 className="mb-3 text-lg font-semibold text-[var(--text)]">
                  The roles they are hiring for
                </h2>
                <div className="space-y-1.5 text-sm">
                  <Row
                    k="In all"
                    v={`${plural(quote.rolesCount ?? req?.roles.length ?? 0, 'role')}, ${plural(quote.totalVacancies ?? 0, 'vacancy', 'vacancies')}`}
                  />
                  {req && <Row k="Hiring" v={HIRING_TIMELINE_LABEL[req.hiringTimeline]} />}
                  {req?.industry && <Row k="Industry" v={req.industry} />}
                  {req?.companyCity && <Row k="City" v={req.companyCity} />}
                  {req?.companyWebsite && <Row k="Website" v={req.companyWebsite} />}
                  {quote.budgetRange && <Row k="Budget" v={quote.budgetRange} />}
                </div>
                {req && req.roles.length > 0 && (
                  <ul className="mt-4 divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
                    {req.roles.map((r, i) => (
                      <li key={`${r.title}-${i}`} className="p-3 text-sm">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <span className="font-semibold text-[var(--text)]">{r.title}</span>
                          <span className="text-[var(--text-secondary)]">
                            {plural(r.vacancies, 'vacancy', 'vacancies')}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                          {[
                            roleDetail(r, { allLocations: true }),
                            r.employmentType
                              ? EMPLOYMENT_TYPE_LABEL[r.employmentType as EmploymentType]
                              : null,
                            r.experienceMin !== undefined || r.experienceMax !== undefined
                              ? `${r.experienceMin ?? 0}–${r.experienceMax ?? '…'} years`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                        {r.skills.length > 0 && (
                          <p className="mt-1 text-xs text-[var(--text-secondary)]">
                            {r.skills.join(', ')}
                          </p>
                        )}
                        {r.notes && (
                          <p className="mt-1 text-xs whitespace-pre-line text-[var(--text-secondary)] italic">
                            {r.notes}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                <TextBlock label="Anything else" text={quote.additionalNotes} />
              </Card>
            ) : (
              <Card padding="lg">
                <h2 className="mb-3 text-lg font-semibold text-[var(--text)]">What they need</h2>
                <div className="space-y-1.5 text-sm">
                  {quote.requiredCvCount != null && (
                    <Row k="CV access" v={`${quote.requiredCvCount.toLocaleString('en-IN')} CVs`} />
                  )}
                  {quote.validityDays != null && (
                    <Row k="Validity" v={`${quote.validityDays} days`} />
                  )}
                  {quote.expectedSeats != null && (
                    <Row k="Recruiter seats" v={String(quote.expectedSeats)} />
                  )}
                  {quote.budgetRange && <Row k="Budget" v={quote.budgetRange} />}
                </div>
                <TextBlock label="Roles they're hiring for" text={quote.hiringNeed} />
                <TextBlock label="Current ATS / tools" text={quote.currentToolStack} />
                <TextBlock label="Anything else" text={quote.additionalNotes} />
              </Card>
            )}

            {/* The Assisted Hiring requests its paid offers opened */}
            {assisted && (quote.assistedHiringRequests?.length ?? 0) > 0 && (
              <Card padding="lg">
                <h2 className="mb-3 text-lg font-semibold text-[var(--text)]">
                  Assisted Hiring request
                </h2>
                <ul className="space-y-2 text-sm">
                  {quote.assistedHiringRequests!.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[var(--text-secondary)]">
                        Opened {day(r.createdAt)} · {r.status.replace(/_/g, ' ').toLowerCase()}
                        {r.expiresAt ? ` · runs until ${day(r.expiresAt)}` : ''}
                      </span>
                      <Link
                        href={`/super-admin/assisted-hiring/${r.id}`}
                        className="text-primary inline-flex items-center gap-1 hover:underline"
                      >
                        Open the workspace <ExternalLink className="h-3.5 w-3.5" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </Card>
            )}

            {offers.length > 0 && (
              <Card padding="lg">
                <h2 className="mb-3 text-lg font-semibold text-[var(--text)]">Offers</h2>
                <ul className="space-y-3">
                  {offers.map((o) => (
                    <OfferItem
                      key={o.id}
                      offer={o}
                      staffName={staffName}
                      canWithdraw={canConvert}
                      busy={busy === `withdraw-${o.id}`}
                      onWithdraw={() => void withdraw(o)}
                    />
                  ))}
                </ul>
              </Card>
            )}

            {staffNotes.length > 0 && (
              <Card padding="lg">
                <h2 className="mb-3 text-lg font-semibold text-[var(--text)]">Staff notes</h2>
                <ul className="space-y-2 text-sm">
                  {staffNotes.map((n, i) => (
                    <li
                      key={`${n.at}-${i}`}
                      className="rounded-lg border border-[var(--border)] p-3"
                    >
                      <p className="text-xs text-[var(--text-muted)]">
                        {n.kind === 'rejected'
                          ? 'Rejected'
                          : n.kind === 'contacted'
                            ? 'Marked contacted'
                            : n.kind}
                        {' · '}
                        {when(n.at)}
                        {staffName(n.by) ? ` · ${staffName(n.by)}` : ''}
                      </p>
                      {n.text && (
                        <p className="mt-1 whitespace-pre-line text-[var(--text)]">{n.text}</p>
                      )}
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>

          <div className="space-y-4">
            {(canRespond || canConvert) && (
              <Card padding="lg" className="self-start">
                <h2 className="mb-3 text-base font-semibold text-[var(--text)]">Actions</h2>
                <div className="space-y-2">
                  {canConvert && (
                    <Button
                      variant="primary"
                      className="w-full"
                      onClick={() => setShowOffer(true)}
                      disabled={closed}
                      tooltip={closed ? 'This quote is closed: it takes no new offers' : undefined}
                      leftIcon={<Handshake className="h-4 w-4" />}
                    >
                      Send custom offer
                    </Button>
                  )}
                  {canRespond && early && (
                    <Button
                      variant="outline"
                      className="w-full"
                      onClick={() => void markContacted()}
                      isLoading={busy === 'contacted'}
                    >
                      Mark contacted
                    </Button>
                  )}
                  {canRespond && !closed && quote.status !== 'ACCEPTED' && (
                    <Button
                      variant="outline"
                      className="w-full"
                      onClick={() => void reject()}
                      isLoading={busy === 'reject'}
                      leftIcon={<X className="h-4 w-4" />}
                    >
                      Reject
                    </Button>
                  )}
                </div>
              </Card>
            )}

            <Card padding="lg">
              <h2 className="mb-3 text-base font-semibold text-[var(--text)]">Sales</h2>
              <div className="space-y-3 text-sm">
                {canRespond ? (
                  <div>
                    <p className="mb-1 text-xs text-[var(--text-muted)]">Assigned to</p>
                    <Select
                      size="sm"
                      value={quote.assignedToId ?? ''}
                      onChange={(v) => void assign(v)}
                      options={[
                        { value: '', label: 'Unassigned' },
                        ...assignees.map((a) => ({ value: a.id, label: personName(a) })),
                        // Someone no longer on the list (left or suspended) still shows
                        ...(quote.assignedTo &&
                        !assignees.some((a) => a.id === quote.assignedTo!.id)
                          ? [{ value: quote.assignedTo.id, label: personName(quote.assignedTo) }]
                          : []),
                      ]}
                      disabled={busy === 'assign'}
                      searchable={assignees.length > 8}
                    />
                  </div>
                ) : (
                  <Row
                    k="Assigned to"
                    v={quote.assignedTo ? personName(quote.assignedTo) : 'Unassigned'}
                  />
                )}
                {quote.slaDueAt && (
                  <Row
                    k="Reply due"
                    v={
                      <span
                        className={slaBreached ? 'font-semibold text-[var(--error)]' : undefined}
                      >
                        {when(quote.slaDueAt)}
                        {slaBreached ? ' (overdue)' : ''}
                      </span>
                    }
                  />
                )}
                <Row k="Contacted" v={quote.contactedAt ? when(quote.contactedAt) : 'Not yet'} />
                {quote.metadata?.rejectionReason && (
                  <TextBlock
                    label="Rejection reason (the customer sees it)"
                    text={quote.metadata.rejectionReason}
                  />
                )}
              </div>
            </Card>

            <AccountCard
              quote={quote}
              canLink={canRespond}
              linking={busy === 'link'}
              onLink={() => void linkAccount(quote)}
            />
          </div>
        </div>
      </div>

      {showOffer &&
        (assisted ? (
          <AssistedHiringOfferModal
            quote={quote}
            onClose={() => setShowOffer(false)}
            onSent={() => {
              setShowOffer(false);
              void load();
            }}
          />
        ) : (
          <CustomOfferModal
            quote={quote}
            onClose={() => setShowOffer(false)}
            onSent={() => {
              setShowOffer(false);
              void load();
            }}
          />
        ))}
    </DashboardLayout>
  );
}

function OfferItem({
  offer,
  staffName,
  canWithdraw,
  busy,
  onWithdraw,
}: {
  offer: AdminQuoteOffer;
  staffName: (id: string | null | undefined) => string | null;
  canWithdraw: boolean;
  busy: boolean;
  onWithdraw: () => void;
}) {
  const state = offerState(offer);
  const meta = offer.metadata ?? {};
  const extras = meta.extras;
  const left = extras
    ? [
        extras.bulkDownload === false ? 'bulk CV download' : null,
        extras.webhooksApi === false ? 'Webhooks & API' : null,
        extras.dedicatedSupport === false ? 'dedicated support' : null,
      ].filter(Boolean)
    : [];
  const live = state === 'sent' || state === 'accepted';
  return (
    <li className="rounded-lg border border-[var(--border)] p-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold text-[var(--text)]">
            {offerPriceText(offer, (p) => formatPaise(p))}
          </p>
          {offer.hiringRoles && offer.hiringRoles.length > 0 ? (
            <>
              <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
                {plural(offer.hiringRoles.length, 'role')} ·{' '}
                {plural(
                  offer.hiringRoles.reduce((n, r) => n + r.vacancies, 0),
                  'vacancy',
                  'vacancies',
                )}{' '}
                ·{' '}
                {plural(
                  offer.hiringRoles.reduce((n, r) => n + r.profilesCommitted, 0),
                  'candidate',
                )}{' '}
                · {offer.validityDays} days
              </p>
              <ul className="mt-1 space-y-0.5 text-xs text-[var(--text-muted)]">
                {offer.hiringRoles.map((r, i) => (
                  <li key={`${r.title}-${i}`}>
                    {r.title}: {plural(r.vacancies, 'vacancy', 'vacancies')},{' '}
                    {plural(r.profilesCommitted, 'candidate')}
                    {roleDetail(r) ? ` (${roleDetail(r)})` : ''}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
              {offer.cvUnlocksUnlimited
                ? 'Unlimited CV unlocks'
                : `${offer.cvUnlocks.toLocaleString('en-IN')} CV unlocks`}
              {' · '}
              {searchQuotaText(offer.searchResults)} · {offer.validityDays} days · {offer.seats}{' '}
              {offer.seats === 1 ? 'seat' : 'seats'}
            </p>
          )}
          {left.length > 0 && (
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">Without {left.join(', ')}</p>
          )}
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Sent {when(offer.createdAt)}
            {offer.createdBy ? ` by ${personName(offer.createdBy)}` : ''}
            {offer.expiresAt && ` · offer valid until ${day(offer.expiresAt)}`}
            {offer.plan?.code && ` · plan ${offer.plan.code}`}
          </p>
          {state === 'expired' && meta.expiredAt && (
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Ended unpaid at its expiry, {day(meta.expiredAt)}
            </p>
          )}
          {state === 'withdrawn' && (
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Withdrawn {meta.withdrawnAt ? day(meta.withdrawnAt) : ''}
              {staffName(meta.withdrawnById) ? ` by ${staffName(meta.withdrawnById)}` : ''}
              {meta.withdrawnReason ? `: ${meta.withdrawnReason}` : ''}
            </p>
          )}
          {state === 'paid' && offer.acceptedOrderId && (
            <Link
              href={`/super-admin/billing/orders/${offer.acceptedOrderId}`}
              className="text-primary mt-1 inline-flex items-center gap-1 text-xs hover:underline"
            >
              View the order <ExternalLink className="h-3 w-3" />
            </Link>
          )}
        </div>
        <Badge variant={OFFER_STATE_VARIANTS[state]} size="sm">
          {OFFER_STATE_LABELS[state]}
        </Badge>
      </div>
      {meta.customerNote && (
        <blockquote className="mt-2 border-l-2 border-[var(--border)] pl-3 text-sm whitespace-pre-line text-[var(--text-secondary)]">
          <span className="block text-xs text-[var(--text-muted)]">Note to the customer</span>
          {meta.customerNote}
        </blockquote>
      )}
      {meta.internalNote && (
        <p className="mt-2 rounded-md bg-[var(--bg-secondary)] px-3 py-2 text-xs whitespace-pre-line text-[var(--text-secondary)]">
          <span className="font-semibold">Internal:</span> {meta.internalNote}
        </p>
      )}
      {canWithdraw && live && (
        <div className="mt-3">
          <Button
            size="sm"
            variant="outline"
            onClick={onWithdraw}
            isLoading={busy}
            leftIcon={<Undo2 className="h-3.5 w-3.5" />}
          >
            Withdraw offer
          </Button>
        </div>
      )}
    </li>
  );
}

function AccountCard({
  quote,
  canLink,
  linking,
  onLink,
}: {
  quote: AdminQuoteRow;
  canLink: boolean;
  linking: boolean;
  onLink: () => void;
}) {
  const user = quote.user;
  return (
    <Card padding="lg">
      <h2 className="mb-3 text-base font-semibold text-[var(--text)]">Account</h2>
      {quote.userId && user ? (
        <div className="space-y-2 text-sm">
          <Link
            href={`/super-admin/users/${quote.userId}`}
            className="text-primary inline-flex items-center gap-1.5 font-medium hover:underline"
          >
            <UserRound className="h-4 w-4" /> {personName(user)}
          </Link>
          <p className="text-xs text-[var(--text-muted)]">{user.email}</p>
          {(user.isActive === false || user.isSuspended) && (
            <Badge variant="error" size="sm">
              {user.isSuspended ? 'Suspended' : 'Closed'}
            </Badge>
          )}
          {user.companyProfile ? (
            <p className="inline-flex items-center gap-1.5 text-[var(--text)]">
              <Building2 className="h-4 w-4 text-[var(--text-muted)]" />
              {user.companyProfile.companyName}
              {user.companyProfile.isVerified ? (
                <BadgeCheck className="h-4 w-4 text-blue-600" aria-label="Verified company" />
              ) : (
                <span className="text-xs text-[var(--text-muted)]">(not verified)</span>
              )}
            </p>
          ) : (
            <p className="text-xs text-[var(--text-muted)]">No company profile yet</p>
          )}
          <div>
            <p className="mt-2 text-xs text-[var(--text-muted)]">Plans now</p>
            {quote.accountPlans && quote.accountPlans.length > 0 ? (
              <ul className="mt-1 space-y-1">
                {quote.accountPlans.map((p) => (
                  <li key={p.id} className="flex justify-between gap-2 text-xs">
                    <span className="truncate text-[var(--text)]">{p.plan.name}</span>
                    <span className="shrink-0 text-[var(--text-muted)]">
                      until {day(p.validUntil)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-xs text-[var(--text-muted)]">None</p>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-2 text-sm">
          <p className="text-[var(--text-secondary)]">
            Sent as a guest: no account yet. It links on its own when they sign up with{' '}
            <strong>{quote.email}</strong>, or verify the phone on it. Offers are emailed to them.
          </p>
          {quote.matchingAccount && (
            <p className="text-xs text-[var(--text-muted)]">
              An employer account matches its email or verified phone:{' '}
              {personName(quote.matchingAccount)} ({quote.matchingAccount.email}).
            </p>
          )}
          {canLink && (
            <Button
              size="sm"
              variant="outline"
              onClick={onLink}
              isLoading={linking}
              leftIcon={<Link2 className="h-3.5 w-3.5" />}
            >
              {quote.matchingAccount ? 'Link to this account' : 'Link to an account'}
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="shrink-0 text-[var(--text-muted)]">{k}</span>
      <span className="min-w-0 text-right font-medium break-words text-[var(--text)]">{v}</span>
    </div>
  );
}

function TextBlock({ label, text }: { label: string; text: string | null | undefined }) {
  if (!text) return null;
  return (
    <div className="mt-3 border-t border-[var(--border)] pt-3 text-sm">
      <p className="text-[var(--text-muted)]">{label}</p>
      <p className="mt-1 whitespace-pre-line text-[var(--text)]">{text}</p>
    </div>
  );
}
