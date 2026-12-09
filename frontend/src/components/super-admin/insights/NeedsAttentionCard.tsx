'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { BellRing, ChevronRight } from 'lucide-react';
import Card from '@/components/ui/Card';
import { ROUTES } from '@/constants/routes';
import { cn } from '@/lib/utils';
import {
  superAdminInsightsService,
  type NeedsAttentionKey,
} from '@/services/super-admin-insights.service';
import { InsightHeader, InsightStatus } from './parts';

/** The page where each queue is worked. */
const QUEUE_HREF: Record<NeedsAttentionKey, string> = {
  supportTickets: ROUTES.SUPER_ADMIN.TICKETS,
  refundRequests: '/super-admin/billing/refund-requests',
  quoteRequests: '/super-admin/billing/quotes',
  assistedHiring: '/super-admin/assisted-hiring',
  reviews: '/super-admin/reviews',
  reviewReports: '/super-admin/reviews',
  communityReports: ROUTES.SUPER_ADMIN.COMMUNITY.REPORTS,
  communitySchedule: `${ROUTES.SUPER_ADMIN.COMMUNITY.SCHEDULED}?problem=yes`,
  disputes: '/super-admin/billing/disputes',
  fraudFlags: '/super-admin/billing/fraud',
  failedWebhooks: '/super-admin/billing/webhooks?status=FAILED',
};

/**
 * What's waiting on an admin right now, one row per queue with a link to
 * work it. The API returns only the queues the viewer has permission to open.
 */
export default function NeedsAttentionCard() {
  const {
    data: items,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ['super-admin', 'insights', 'needs-attention'],
    queryFn: () => superAdminInsightsService.needsAttention(),
    refetchInterval: 60_000,
  });

  const total = items?.reduce((sum, item) => sum + item.count, 0) ?? 0;
  // Queues with something waiting first; the rest keep their order.
  const rows = items ? [...items].sort((a, b) => Number(b.count > 0) - Number(a.count > 0)) : [];

  return (
    <Card
      header={
        <InsightHeader
          icon={BellRing}
          iconClassName="text-warning"
          title="Needs Attention"
          aside={items ? (total > 0 ? `${total} waiting` : 'All clear') : undefined}
        />
      }
    >
      <InsightStatus isLoading={isLoading} isError={isError} />
      {items &&
        (rows.length === 0 ? (
          <p className="text-sm text-[var(--text-muted)]">No queues to show.</p>
        ) : (
          <div className="space-y-2">
            {rows.map((item) => (
              <Link
                key={item.key}
                href={QUEUE_HREF[item.key]}
                className="flex items-center justify-between gap-3 rounded-lg bg-[var(--bg-secondary)] px-3 py-2 transition-colors hover:bg-[var(--bg-tertiary)]"
              >
                <span
                  className={cn(
                    'text-sm',
                    item.count > 0 ? 'font-medium text-[var(--text)]' : 'text-[var(--text-muted)]',
                  )}
                >
                  {item.label}
                </span>
                <span className="flex shrink-0 items-center gap-1">
                  <span
                    className={cn(
                      'min-w-6 rounded-full px-2 py-0.5 text-center text-xs font-semibold',
                      item.count > 0
                        ? 'text-warning bg-[var(--warning-light)]'
                        : 'text-[var(--text-muted)]',
                    )}
                  >
                    {item.count}
                  </span>
                  <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" />
                </span>
              </Link>
            ))}
          </div>
        ))}
    </Card>
  );
}
