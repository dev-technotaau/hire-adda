'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Repeat, ChevronRight, Calendar, AlertCircle } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import PageHeader from '@/components/layout/PageHeader';
import BillingListSkeleton from '@/components/billing/BillingListSkeleton';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import { subscriptionService } from '@/services/subscription.service';
import { usePricingHref } from '@/lib/pricing-href';
import { formatPaise } from '@/types/billing';
import {
  subscriptionStatusLabel,
  type SubscriptionListItem,
  type SubscriptionStatus,
} from '@/types/subscription';
import { VENDOR_CONNECT_PRICE_LABEL } from '@/constants/billing';

const TONE: Record<SubscriptionStatus, string> = {
  CREATED: 'bg-[var(--bg-secondary)] text-[var(--text-muted)]',
  AUTHENTICATED: 'bg-blue-100 text-blue-900',
  ACTIVE: 'bg-green-100 text-green-900',
  PAUSED: 'bg-yellow-100 text-yellow-900',
  HALTED: 'bg-red-100 text-red-900',
  CANCELLED: 'bg-[var(--bg-secondary)] text-[var(--text-muted)]',
  COMPLETED: 'bg-blue-100 text-blue-900',
  EXPIRED: 'bg-[var(--bg-secondary)] text-[var(--text-muted)]',
  PENDING_CANCEL: 'bg-orange-100 text-orange-900',
};

export default function SubscriptionsPage() {
  const [items, setItems] = useState<SubscriptionListItem[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const pricingHref = usePricingHref();

  useEffect(() => {
    let active = true;
    subscriptionService
      .list()
      .then((res) => {
        if (active) setItems(res);
      })
      .catch((err) => {
        if (active) setError(err?.message ?? 'Failed to load subscriptions');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <PageHeader
          title="Subscriptions"
          description="Manage auto-renewing plans, mandates and billing cycles."
          actions={
            <Link href={pricingHref}>
              <Button variant="outline">Browse plans</Button>
            </Link>
          }
        />

        {loading && <BillingListSkeleton rows={2} />}
        {error && (
          <Card padding="lg">
            <p className="text-error text-sm" role="alert">
              {error}
            </p>
          </Card>
        )}

        {!loading && !error && (items?.length ?? 0) === 0 && (
          <Card padding="sm">
            <EmptyState
              icon={Repeat}
              title="No subscriptions"
              description={`You don't have any active subscriptions. Vendor Connect (${VENDOR_CONNECT_PRICE_LABEL}) is our auto-renewing plan for recruiting partners: every employer on Hire Adda, with 30 employer connects each cycle.`}
              action={
                <Link href="/pricing#vendor_connect">
                  <Button variant="primary">Subscribe to Vendor Connect</Button>
                </Link>
              }
            />
          </Card>
        )}

        {!loading && !error && (items?.length ?? 0) > 0 && (
          <div className="space-y-3">
            <p className="text-sm text-[var(--text-muted)]">
              {items!.length} {items!.length === 1 ? 'subscription' : 'subscriptions'}
            </p>
            {items!.map((sub) => (
              <SubscriptionRow key={sub.id} sub={sub} />
            ))}
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}

function SubscriptionRow({ sub }: { sub: SubscriptionListItem }) {
  const next = sub.nextChargeAt
    ? new Date(sub.nextChargeAt).toLocaleDateString('en-IN', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    : '—';
  const planName = sub.plan?.name ?? 'Subscription';
  const showWarn =
    sub.status === 'HALTED' ||
    sub.status === 'PAUSED' ||
    (sub.cancelAtCycleEnd && sub.status === 'ACTIVE');
  return (
    <Link href={`/billing/subscriptions/${sub.id}`} className="block">
      <Card padding="md" className="hover:border-[var(--border-hover)]">
        {/* On a phone the price and status drop under the plan's name */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <div className="flex min-w-0 items-start gap-3">
            <div className="bg-primary/10 text-primary flex h-10 w-10 flex-none items-center justify-center rounded-lg">
              <Repeat className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="truncate font-semibold text-[var(--text)]">{planName}</p>
              <p className="inline-flex flex-wrap items-center gap-1 text-xs text-[var(--text-muted)]">
                <Calendar className="h-3 w-3" />
                Next charge: {next}
                {sub.cancelAtCycleEnd && ' · cancels at cycle end'}
              </p>
            </div>
          </div>
          <div className="flex items-center justify-between gap-3 pl-13 sm:flex-none sm:justify-end sm:pl-0">
            {sub.plan?.basePricePaise ? (
              <span className="text-sm font-semibold text-[var(--text)] sm:text-right">
                {formatPaise(sub.plan.basePricePaise, sub.plan.currency)}
                <span className="block text-[10px] font-normal text-[var(--text-muted)]">
                  / cycle
                </span>
              </span>
            ) : (
              <span aria-hidden="true" />
            )}
            <span className="flex items-center gap-3">
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${TONE[sub.status]}`}
              >
                {showWarn && <AlertCircle className="h-3 w-3" />}
                {subscriptionStatusLabel(sub.status)}
              </span>
              <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
            </span>
          </div>
        </div>
      </Card>
    </Link>
  );
}
