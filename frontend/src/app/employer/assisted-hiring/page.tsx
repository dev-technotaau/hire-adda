'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  CalendarClock,
  ClipboardList,
  FileSpreadsheet,
  Handshake,
  Headphones,
  MessageCircle,
  Phone,
  Send,
  UserCheck,
  Users,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/Spinner';
import {
  AssistedStatusBadge,
  employerNextStep,
  fmtDate,
} from '@/components/assisted-hiring/shared';
import { assistedHiringService } from '@/services/assisted-hiring.service';
import { quoteService } from '@/services/quote.service';
import { ASSISTED_LIST_KEY } from '@/hooks/use-assisted-hiring';
import { useEntitlements } from '@/hooks/use-entitlements';
import { useTeamContext } from '@/hooks/use-team-context';
import { ROUTES } from '@/constants/routes';
import { QUOTE_STATUS_LABELS_FOR_CUSTOMER, offerState } from '@/constants/quotes';
import { plural } from '@/constants/assisted-hiring-roles';

/** Where an Assisted Hiring quote is asked for (27 Nov 2026: priced per quote) */
const QUOTE_HREF = '/billing/quote/assisted-hiring';

const INCLUDED = [
  {
    icon: Phone,
    title: 'A call about your roles',
    text: 'A specialist learns what you need for each: skills, experience, salary and notice.',
  },
  {
    icon: UserCheck,
    title: 'Matched candidates for every role',
    text: 'Screened candidates from Hire Adda and beyond, with their CVs, delivered here as they are ready.',
  },
  {
    icon: FileSpreadsheet,
    title: 'Everything to take away',
    text: 'View and download each CV, or export every candidate as a spreadsheet and all CVs as one ZIP.',
  },
  {
    icon: MessageCircle,
    title: 'Updates on WhatsApp',
    text: 'Know when your call is booked and when each batch of candidates is ready.',
  },
];

export default function EmployerAssistedHiringPage() {
  // Holding the plan with no request yet: the request is opened moments
  // after payment, so check again for a minute until it appears
  const { hasFeature, isLoading: plansLoading } = useEntitlements();
  const justBought = !plansLoading && hasFeature('feature.assisted_hiring');
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    if (!justBought) return;
    const t = window.setTimeout(() => setGaveUp(true), 60_000);
    return () => window.clearTimeout(t);
  }, [justBought]);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ASSISTED_LIST_KEY,
    queryFn: () => assistedHiringService.list(),
    refetchInterval: (query) =>
      justBought && !gaveUp && (query.state.data?.length ?? 0) === 0 ? 4000 : false,
  });
  const requests = data ?? [];
  // Quotes waiting on an offer, or an offer waiting on them (needs billing access)
  const team = useTeamContext();
  const canBilling = team.can('billing.view');
  const { data: quotes } = useQuery({
    queryKey: ['assisted-hiring', 'quotes'],
    queryFn: () => quoteService.list('ASSISTED_HIRING'),
    enabled: canBilling,
    retry: false,
  });
  // Paid quotes are the requests below; the rest are still being priced or accepted
  const openQuotes = (quotes ?? []).filter(
    (q) => !q.assistedHiringRequest && q.status !== 'REJECTED' && q.status !== 'WITHDRAWN',
  );

  return (
    <DashboardLayout requiredRole={['EMPLOYER']}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-[var(--text)]">Assisted Hiring</h1>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              Our specialists find candidates for your roles: a call about what you need, then
              hand-picked profiles with their CVs, priced to your requirement.
            </p>
          </div>
          {(requests.length > 0 || openQuotes.length > 0) && (
            <Link href={QUOTE_HREF}>
              <Button variant="primary" leftIcon={<Handshake className="h-4 w-4" />}>
                Get a quote
              </Button>
            </Link>
          )}
        </div>

        {openQuotes.length > 0 && (
          <Card padding="lg">
            <h2 className="text-base font-semibold text-[var(--text)]">Your quotes</h2>
            <ul className="mt-3 divide-y divide-[var(--border)]">
              {openQuotes.map((q) => {
                const offer = q.offers[0];
                const state = offer ? offerState(offer) : null;
                return (
                  <li key={q.id}>
                    <Link
                      href={`/billing/quote/${q.id}`}
                      className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm hover:text-[var(--text)]"
                    >
                      <span className="min-w-0">
                        <span className="font-medium text-[var(--text)]">
                          {plural(q.rolesCount ?? q.requirements?.roles.length ?? 1, 'role')},{' '}
                          {plural(q.totalVacancies ?? 1, 'vacancy', 'vacancies')}
                        </span>
                        <span className="ml-2 text-[var(--text-muted)]">
                          Sent {fmtDate(q.createdAt)}
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-2 text-[var(--text-secondary)]">
                        {state === 'sent'
                          ? 'Offer ready: accept and pay'
                          : state === 'accepted'
                            ? 'Accepted: complete the payment'
                            : state === 'expired'
                              ? 'Offer ended'
                              : QUOTE_STATUS_LABELS_FOR_CUSTOMER[q.status]}
                        <ArrowRight className="h-4 w-4 text-[var(--text-muted)]" />
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Card>
        )}

        {isLoading && (
          <Card padding="lg">
            <div className="flex justify-center py-10">
              <Spinner />
            </div>
          </Card>
        )}

        {isError && (
          <Card padding="lg">
            <div className="flex flex-col items-center gap-3 py-6 text-center">
              <p className="text-sm text-[var(--text-muted)]">
                Your requests couldn&apos;t be loaded.
              </p>
              <Button variant="outline" onClick={() => refetch()}>
                Try again
              </Button>
            </div>
          </Card>
        )}

        {!isLoading && !isError && requests.length === 0 && justBought && (
          <Card padding="lg">
            <div className="flex flex-col items-center gap-3 py-6 text-center">
              {!gaveUp && <Spinner />}
              <p className="text-sm font-medium text-[var(--text)]">
                {gaveUp
                  ? "We couldn't find your Assisted Hiring request yet"
                  : 'Your Assisted Hiring request is being opened…'}
              </p>
              <p className="max-w-md text-sm text-[var(--text-muted)]">
                {gaveUp ? (
                  <>
                    Your plan is active, and its request opens here automatically within 15 minutes.
                    If it still isn&apos;t here after that,{' '}
                    <Link href={ROUTES.EMPLOYER.HELP} className="text-primary hover:underline">
                      contact support
                    </Link>
                    .
                  </>
                ) : (
                  'It appears here within a few seconds of payment.'
                )}
              </p>
            </div>
          </Card>
        )}

        {!isLoading &&
          !isError &&
          requests.length === 0 &&
          !justBought &&
          openQuotes.length === 0 && (
            <Card padding="lg">
              <div className="flex flex-col items-start gap-6 md:flex-row md:items-center">
                <div className="text-primary flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[var(--info-light)]">
                  <Headphones className="h-7 w-7" />
                </div>
                <div className="flex-1">
                  <h2 className="text-lg font-semibold text-[var(--text)]">
                    Let us find your next hire
                  </h2>
                  <p className="mt-1 text-sm text-[var(--text-muted)]">
                    Tell us the roles you are hiring for, how many people and at what level. We
                    price it to your need, then a Hire Adda specialist sources and screens matched
                    candidates for every role. No job post needed.
                  </p>
                </div>
                <Link href={QUOTE_HREF}>
                  <Button variant="primary" rightIcon={<ArrowRight className="h-4 w-4" />}>
                    Get a quote
                  </Button>
                </Link>
              </div>
              <ul className="mt-6 grid gap-4 sm:grid-cols-2">
                {INCLUDED.map(({ icon: Icon, title, text }) => (
                  <li key={title} className="flex gap-3">
                    <Icon className="text-primary mt-0.5 h-5 w-5 shrink-0" />
                    <div>
                      <p className="text-sm font-medium text-[var(--text)]">{title}</p>
                      <p className="text-sm text-[var(--text-muted)]">{text}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          )}

        {!isLoading && requests.length > 0 && (
          <ul className="space-y-3">
            {requests.map((r) => (
              <li key={r.id}>
                <Link
                  href={ROUTES.EMPLOYER.ASSISTED_HIRING_DETAIL(r.id)}
                  className="hover:border-primary block rounded-xl border border-[var(--border)] bg-white p-5 shadow-sm transition-colors"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-semibold text-[var(--text)]">
                          {(r.rolesCount ?? 1) > 1
                            ? (r.roles ?? [])
                                .map((x) => x.title)
                                .filter(Boolean)
                                .slice(0, 3)
                                .join(', ') + ((r.rolesCount ?? 0) > 3 ? '…' : '')
                            : (r.roleTitle ?? 'Role to be confirmed')}
                        </h2>
                        <AssistedStatusBadge status={r.status} audience="employer" size="sm" />
                        {r.expired &&
                          (r.status === 'PENDING' ||
                            r.status === 'CALL_SCHEDULED' ||
                            r.status === 'IN_PROGRESS') && (
                            <span className="text-xs font-medium text-amber-700">
                              Past its validity: still being worked on
                            </span>
                          )}
                      </div>
                      <p className="mt-1 text-sm text-[var(--text)]">{employerNextStep(r)}</p>
                      <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
                        {r.reference && <span>{r.reference}</span>}
                        {(r.rolesCount ?? 1) > 1 && (
                          <span className="inline-flex items-center gap-1">
                            <Users className="h-3.5 w-3.5" /> {plural(r.rolesCount ?? 1, 'role')},{' '}
                            {plural(r.vacancies ?? 1, 'vacancy', 'vacancies')}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1">
                          <ClipboardList className="h-3.5 w-3.5" /> Opened {fmtDate(r.createdAt)}
                        </span>
                        {r.expiresAt && (
                          <span className="inline-flex items-center gap-1">
                            <CalendarClock className="h-3.5 w-3.5" />
                            {r.expired ? 'Validity ended' : 'Valid until'} {fmtDate(r.expiresAt)}
                          </span>
                        )}
                        {r.deliveredCount > 0 && (
                          <span className="inline-flex items-center gap-1">
                            <Send className="h-3.5 w-3.5" /> {r.deliveredCount}
                            {r.profilesCommitted ? ` of ${r.profilesCommitted}` : ''} delivered
                          </span>
                        )}
                        {r.specialist && <span>Specialist: {r.specialist.name}</span>}
                      </p>
                    </div>
                    <ArrowRight className="mt-1 h-5 w-5 shrink-0 text-[var(--text-muted)]" />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </DashboardLayout>
  );
}
