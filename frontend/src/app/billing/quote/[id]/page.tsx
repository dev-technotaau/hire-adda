'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  AlertCircle,
  Building2,
  Handshake,
  Check,
  Users,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import PageHeader from '@/components/layout/PageHeader';
import { useBillingAccess } from '@/hooks/use-billing-access';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import Spinner from '@/components/ui/Spinner';
import {
  quoteService,
  type MyQuoteRequest,
  type QuoteRequestStatus,
} from '@/services/quote.service';
import { formatPaise } from '@/types/billing';
import {
  OFFER_STATE_LABELS,
  OFFER_STATE_VARIANTS,
  QUOTE_FORM_HREF,
  QUOTE_KIND_LABELS,
  QUOTE_STATUS_LABELS_FOR_CUSTOMER,
  offerState,
} from '@/constants/quotes';
import {
  EMPLOYMENT_TYPE_LABEL,
  HIRING_TIMELINE_LABEL,
  plural,
  roleDetail,
  type EmploymentType,
} from '@/constants/assisted-hiring-roles';

const STATUS_TONE: Record<QuoteRequestStatus, string> = {
  NEW: 'bg-blue-100 text-blue-900',
  IN_REVIEW: 'bg-yellow-100 text-yellow-900',
  CONTACTED: 'bg-yellow-100 text-yellow-900',
  NEGOTIATING: 'bg-purple-100 text-purple-900',
  ACCEPTED: 'bg-green-100 text-green-900',
  REJECTED: 'bg-[var(--bg-secondary)] text-[var(--text-muted)]',
  CONVERTED: 'bg-green-100 text-green-900',
  WITHDRAWN: 'bg-[var(--bg-secondary)] text-[var(--text-muted)]',
};

export default function MyQuoteDetailPage() {
  // On a company's team, accepting an offer (and paying) needs "Buy and manage plans"
  const billing = useBillingAccess();
  const params = useParams();
  const router = useRouter();
  const id = String(params?.id ?? '');
  const [quote, setQuote] = useState<MyQuoteRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [accepting, setAccepting] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let active = true;
    quoteService
      .get(id)
      .then((res) => {
        if (active) setQuote(res);
      })
      .catch((err) => {
        if (active) setError(err?.message ?? 'Failed to load quote');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  async function acceptOffer(offerId: string) {
    setAccepting(offerId);
    try {
      const result = await quoteService.acceptOffer(offerId);
      router.push(`/billing/checkout/${encodeURIComponent(result.planCode)}`);
    } catch (err) {
      setError((err as Error).message ?? 'Failed to accept offer');
      setAccepting(null);
    }
  }

  if (loading) {
    return (
      <DashboardLayout>
        <div className="flex min-h-[40dvh] items-center justify-center">
          <Spinner size="lg" />
        </div>
      </DashboardLayout>
    );
  }
  if (!quote) {
    return (
      <DashboardLayout>
        <div className="space-y-6">
          <PageHeader title="Quote" />
          <Card padding="lg">
            <p className="text-[var(--text-muted)]">{error ?? 'Quote not found.'}</p>
            <div className="mt-4 flex flex-wrap gap-4">
              <Link href="/billing/quote" className="text-primary inline-flex items-center gap-2">
                <ArrowLeft className="h-4 w-4" /> CV Enterprise quote
              </Link>
              <Link
                href="/billing/quote/assisted-hiring"
                className="text-primary inline-flex items-center gap-2"
              >
                Assisted Hiring quote
              </Link>
            </div>
          </Card>
        </div>
      </DashboardLayout>
    );
  }

  const kind = quote.kind ?? 'CV_ENTERPRISE';
  const assisted = kind === 'ASSISTED_HIRING';
  const roles = quote.requirements?.roles ?? [];

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <PageHeader
          back={{ href: QUOTE_FORM_HREF[kind], label: `${QUOTE_KIND_LABELS[kind]} quotes` }}
          title={quote.companyName}
          badge={
            <span
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold ${STATUS_TONE[quote.status]}`}
            >
              {quote.status === 'ACCEPTED' || quote.status === 'CONVERTED' ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : quote.status === 'REJECTED' || quote.status === 'WITHDRAWN' ? (
                <AlertCircle className="h-3.5 w-3.5" />
              ) : (
                <Clock className="h-3.5 w-3.5" />
              )}
              {QUOTE_STATUS_LABELS_FOR_CUSTOMER[quote.status]}
            </span>
          }
          description={`${QUOTE_KIND_LABELS[kind]} · Submitted ${new Date(quote.createdAt).toLocaleString('en-IN')}`}
        />

        {/* Paid: the Assisted Hiring request it opened (27 Nov 2026) */}
        {assisted && quote.assistedHiringRequest && (
          <Card padding="md" className="border-emerald-300 bg-emerald-50">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-emerald-900">
                Your Assisted Hiring request is open: brief each role and follow the candidates
                there.
              </p>
              <Link href={`/employer/assisted-hiring/${quote.assistedHiringRequest.id}`}>
                <Button size="sm" variant="primary">
                  Open the request <ArrowRight className="ml-1.5 h-4 w-4" />
                </Button>
              </Link>
            </div>
          </Card>
        )}

        {/* The request and the offers side by side once there's room */}
        <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-2">
          <Card padding="lg" className="min-w-0">
            <div className="flex items-center gap-3">
              <div className="bg-primary/10 text-primary flex h-10 w-10 flex-none items-center justify-center rounded-lg">
                <Building2 className="h-5 w-5" />
              </div>
              <h2 className="text-base font-semibold text-[var(--text)]">Your request</h2>
            </div>

            {/* Why our team declined, as staff wrote it (23 Nov 2026) */}
            {quote.status === 'REJECTED' && quote.rejectionReason && (
              <div className="mt-4 rounded-lg bg-[var(--bg-secondary)] p-3 text-sm">
                <p className="text-xs text-[var(--text-muted)]">From our team</p>
                <p className="mt-1 whitespace-pre-line text-[var(--text)]">
                  {quote.rejectionReason}
                </p>
              </div>
            )}

            <div className="mt-6 space-y-2 text-sm">
              <Row k="Contact" v={`${quote.contactPerson} (${quote.email})`} />
              <Row k="Phone" v={quote.phone} />
              {quote.requiredCvCount && (
                <Row k="CV access needed" v={String(quote.requiredCvCount)} />
              )}
              {quote.validityDays && <Row k="Validity" v={`${quote.validityDays} days`} />}
              {quote.expectedSeats && <Row k="Recruiter seats" v={String(quote.expectedSeats)} />}
              {quote.budgetRange && <Row k="Budget" v={quote.budgetRange} />}
              {assisted && quote.requirements && (
                <Row k="Hiring" v={HIRING_TIMELINE_LABEL[quote.requirements.hiringTimeline]} />
              )}
              {quote.hiringNeed && !assisted && (
                <div className="border-t border-[var(--border)] pt-3 text-sm">
                  <p className="text-[var(--text-muted)]">Hiring need</p>
                  <p className="mt-1 text-[var(--text)]">{quote.hiringNeed}</p>
                </div>
              )}
            </div>

            {/* The roles they asked for (Assisted Hiring) */}
            {assisted && roles.length > 0 && (
              <div className="mt-5 border-t border-[var(--border)] pt-4">
                <p className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
                  <Users className="h-4 w-4 text-[var(--text-muted)]" />{' '}
                  {plural(roles.length, 'role')} ·{' '}
                  {plural(
                    roles.reduce((n, r) => n + r.vacancies, 0),
                    'vacancy',
                    'vacancies',
                  )}
                </p>
                <ul className="mt-3 divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
                  {roles.map((r, i) => (
                    <li key={`${r.title}-${i}`} className="p-3 text-sm">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="font-medium text-[var(--text)]">{r.title}</span>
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
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>

          <section className="min-w-0 space-y-3">
            {quote.offers.length > 0 && (
              <>
                <h2 className="inline-flex items-center gap-2 text-base font-semibold text-[var(--text)]">
                  <Handshake className="text-primary h-5 w-5" /> Offers from our team
                </h2>
                <div className="space-y-3">
                  {quote.offers.map((offer) => {
                    // Sent, accepted (awaiting payment), paid, replaced, withdrawn or expired (23 Nov 2026)
                    const state = offerState(offer);
                    const isAcceptable = state === 'sent';
                    const total =
                      offer.totalPaise ??
                      (offer.gstInclusive === false
                        ? offer.basePricePaise + Math.round((offer.basePricePaise * 18) / 100)
                        : offer.basePricePaise);
                    const ended =
                      state === 'replaced' || state === 'withdrawn' || state === 'expired';
                    return (
                      <Card
                        key={offer.id}
                        padding="lg"
                        variant="bordered"
                        className={ended ? 'opacity-70' : undefined}
                      >
                        <div className="flex items-start justify-between gap-4">
                          <div>
                            <p className="text-2xl font-bold text-[var(--text)]">
                              {formatPaise(total, 'INR')}
                            </p>
                            <p className="text-xs text-[var(--text-muted)]">
                              {offer.gstInclusive === false
                                ? `${formatPaise(offer.basePricePaise, 'INR')} + 18% GST`
                                : 'GST included'}
                            </p>
                            {assisted ? (
                              <p className="mt-1 text-sm text-[var(--text-muted)]">
                                {plural(offer.hiringRoles?.length ?? 0, 'role')} ·{' '}
                                {plural(
                                  (offer.hiringRoles ?? []).reduce((n, r) => n + r.vacancies, 0),
                                  'vacancy',
                                  'vacancies',
                                )}{' '}
                                ·{' '}
                                {plural(
                                  (offer.hiringRoles ?? []).reduce(
                                    (n, r) => n + r.profilesCommitted,
                                    0,
                                  ),
                                  'matched candidate',
                                )}{' '}
                                · {offer.validityDays} days of service from payment
                              </p>
                            ) : (
                              <p className="mt-1 text-sm text-[var(--text-muted)]">
                                {offer.cvUnlocksUnlimited
                                  ? 'Unlimited CV unlocks'
                                  : `${offer.cvUnlocks.toLocaleString('en-IN')} CV unlocks`}{' '}
                                · {/* Set by our team per offer (22 Nov 2026); null: unlimited */}
                                {typeof offer.searchResults === 'number'
                                  ? `${offer.searchResults.toLocaleString('en-IN')} search results`
                                  : 'Unlimited search'}{' '}
                                · {offer.validityDays} days · {offer.seats}{' '}
                                {offer.seats === 1 ? 'seat' : 'seats'}
                              </p>
                            )}
                            {offer.expiresAt && (state === 'sent' || state === 'accepted') && (
                              <p className="mt-1 text-xs text-[var(--text-muted)]">
                                {state === 'accepted' ? 'Pay by' : 'Accept and pay by'}{' '}
                                {new Date(offer.expiresAt).toLocaleDateString('en-IN', {
                                  day: 'numeric',
                                  month: 'short',
                                  year: 'numeric',
                                })}
                                : the offer ends then
                              </p>
                            )}
                            {state === 'expired' && (
                              <p className="mt-1 text-xs text-[var(--text-muted)]">
                                It ended before it was paid. Still hiring? Reply to our email or
                                send a new quote and we will make you another offer.
                              </p>
                            )}
                            {state === 'replaced' && (
                              <p className="mt-1 text-xs text-[var(--text-muted)]">
                                Our team sent a newer offer: the one above is the one to accept.
                              </p>
                            )}
                          </div>
                          <Badge variant={OFFER_STATE_VARIANTS[state]} size="sm">
                            {OFFER_STATE_LABELS[state]}
                          </Badge>
                        </div>

                        {/* The roles it covers, each with its candidates (Assisted Hiring) */}
                        {assisted && (offer.hiringRoles?.length ?? 0) > 0 && !ended && (
                          <ul className="mt-4 divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
                            {offer.hiringRoles!.map((r, i) => (
                              <li
                                key={`${r.title}-${i}`}
                                className="flex flex-wrap items-baseline justify-between gap-2 p-3 text-sm"
                              >
                                <span>
                                  <span className="font-medium text-[var(--text)]">{r.title}</span>
                                  {roleDetail(r) && (
                                    <span className="block text-xs text-[var(--text-muted)]">
                                      {roleDetail(r)}
                                    </span>
                                  )}
                                </span>
                                <span className="text-[var(--text-secondary)]">
                                  {plural(r.vacancies, 'vacancy', 'vacancies')} ·{' '}
                                  {plural(r.profilesCommitted, 'candidate')}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}

                        {/* What the plan includes (its own feature list) */}
                        {offer.inclusions && offer.inclusions.length > 0 && !ended && (
                          <ul className="mt-4 grid gap-1.5 sm:grid-cols-2">
                            {offer.inclusions.map((label) => (
                              <li
                                key={label}
                                className="flex items-start gap-2 text-sm text-[var(--text-secondary)]"
                              >
                                <Check
                                  className="mt-0.5 h-4 w-4 flex-none text-emerald-600"
                                  aria-hidden="true"
                                />
                                {label}
                              </li>
                            ))}
                          </ul>
                        )}

                        {offer.customerNote && !ended && (
                          <div className="mt-4 rounded-lg bg-[var(--bg-secondary)] p-3 text-sm">
                            <p className="text-xs text-[var(--text-muted)]">A note from our team</p>
                            <p className="mt-1 whitespace-pre-line text-[var(--text)]">
                              {offer.customerNote}
                            </p>
                          </div>
                        )}

                        {isAcceptable && billing.canManage && (
                          <Button
                            variant="primary"
                            className="mt-4 w-full"
                            onClick={() => void acceptOffer(offer.id)}
                            isLoading={accepting === offer.id}
                          >
                            Accept &amp; pay
                          </Button>
                        )}
                        {(isAcceptable || (state === 'accepted' && offer.planCode)) &&
                          !billing.canManage && (
                            <p className="mt-4 rounded-lg bg-[var(--bg-secondary)] p-3 text-sm text-[var(--text-secondary)]">
                              Someone on your team with <strong>Buy and manage plans</strong> can
                              accept and pay for this offer.
                            </p>
                          )}
                        {/* Accepted, not paid yet: back to its checkout */}
                        {state === 'accepted' && offer.planCode && billing.canManage && (
                          <Button
                            variant="primary"
                            className="mt-4 w-full"
                            onClick={() =>
                              router.push(
                                `/billing/checkout/${encodeURIComponent(offer.planCode!)}`,
                              )
                            }
                          >
                            Continue to payment
                          </Button>
                        )}
                      </Card>
                    );
                  })}
                </div>
              </>
            )}

            {quote.offers.length === 0 && (
              <Card padding="md" className="border-blue-300 bg-blue-50">
                <p className="text-sm text-blue-900">
                  {assisted
                    ? 'A specialist is looking at your roles and will send your custom offer, usually within 24 hours. We may call you first. You will hear by email, WhatsApp and here as soon as it is ready.'
                    : 'Our team is reviewing your request. SLA is 24 hours: you will get an email and a WhatsApp message when an offer is ready.'}
                </p>
              </Card>
            )}
          </section>
        </div>

        {error && (
          <p className="text-error text-sm" role="alert">
            {error}
          </p>
        )}
      </div>
    </DashboardLayout>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="shrink-0 text-[var(--text-muted)]">{k}</span>
      <span className="min-w-0 text-right font-medium break-words text-[var(--text)]">{v}</span>
    </div>
  );
}
