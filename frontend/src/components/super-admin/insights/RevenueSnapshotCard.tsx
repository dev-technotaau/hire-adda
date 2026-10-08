'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { IndianRupee } from 'lucide-react';
import Card from '@/components/ui/Card';
import { superAdminBillingService } from '@/services/super-admin-billing.service';
import { formatPaise } from '@/types/billing';
import { InsightHeader, InsightStat, InsightStatus } from './parts';

/**
 * Headline revenue figures from the billing financial dashboard, with a link
 * through to it for the full picture.
 */
export default function RevenueSnapshotCard() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['super-admin', 'billing', 'dashboard'],
    queryFn: () => superAdminBillingService.dashboard(),
    refetchInterval: 5 * 60_000,
  });

  // Day-over-day change, as the billing dashboard works it out.
  const change =
    data && data.revenue.yesterdayPaise
      ? Math.round(
          ((data.revenue.todayPaise - data.revenue.yesterdayPaise) / data.revenue.yesterdayPaise) *
            100,
        )
      : null;

  return (
    <Card
      header={
        <InsightHeader
          icon={IndianRupee}
          iconClassName="text-[var(--success)]"
          title="Revenue Snapshot"
          aside={
            <Link href="/super-admin/billing" className="text-primary hover:underline">
              Billing dashboard →
            </Link>
          }
        />
      }
    >
      <InsightStatus isLoading={isLoading} isError={isError} />
      {data && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <InsightStat
            label="Today"
            value={formatPaise(data.revenue.todayPaise)}
            sub={
              change !== null
                ? `${change >= 0 ? '+' : ''}${change}% vs yesterday`
                : `Yesterday ${formatPaise(data.revenue.yesterdayPaise)}`
            }
          />
          <InsightStat label="Last 30 days" value={formatPaise(data.revenue.last30dPaise)} />
          <InsightStat
            label="MRR"
            value={formatPaise(data.recurring.mrrPaise)}
            sub={`ARR ${formatPaise(data.recurring.arrPaise)}`}
          />
          <InsightStat label="Active subscriptions" value={data.recurring.activeSubscriptions} />
          <InsightStat
            label="Paying users (30 days)"
            value={data.unitEconomics.payingUsersLast30d}
          />
          <InsightStat
            label="Payment success"
            value={`${data.unitEconomics.paymentSuccessRatePercent}%`}
          />
        </div>
      )}
    </Card>
  );
}
