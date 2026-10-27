'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  CalendarClock,
  ClipboardList,
  FileText,
  Headphones,
  MessageCircle,
  Phone,
  Send,
  UserCheck,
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
import { ASSISTED_LIST_KEY } from '@/hooks/use-assisted-hiring';
import { useEntitlements } from '@/hooks/use-entitlements';
import { ROUTES } from '@/constants/routes';

const INCLUDED = [
  {
    icon: Phone,
    title: 'A call about the role',
    text: 'A specialist learns what you need: skills, experience, budget and notice period.',
  },
  {
    icon: UserCheck,
    title: 'Hand-picked profiles',
    text: 'Screened candidates with their CVs, delivered to your account and inbox.',
  },
  {
    icon: FileText,
    title: 'Help with the job post',
    text: 'We can post the role for you or improve the one you have.',
  },
  {
    icon: MessageCircle,
    title: 'Updates on WhatsApp',
    text: 'Know when your call is booked and when your profiles are ready.',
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

  return (
    <DashboardLayout requiredRole={['EMPLOYER']}>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text)]">Assisted Hiring</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Our specialists find candidates for your role: a call about what you need, then
            hand-picked profiles with their CVs.
          </p>
        </div>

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

        {!isLoading && !isError && requests.length === 0 && !justBought && (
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
                  With Assisted Hiring, a Hire Adda specialist sources and screens candidates for
                  one role and sends you the best matches within the plan&apos;s validity.
                </p>
              </div>
              <Link href={ROUTES.BILLING.PRICING_EMPLOYER}>
                <Button variant="primary" rightIcon={<ArrowRight className="h-4 w-4" />}>
                  See the plan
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
                          {r.roleTitle ?? 'Role to be confirmed'}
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
                            <Send className="h-3.5 w-3.5" /> {r.deliveredCount} delivered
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
