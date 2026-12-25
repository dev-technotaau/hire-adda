'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Receipt, ChevronRight, FileText } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import PageHeader from '@/components/layout/PageHeader';
import BillingListSkeleton from '@/components/billing/BillingListSkeleton';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import Select from '@/components/ui/Select';
import Pagination from '@/components/ui/Pagination';
import { orderService } from '@/services/order.service';
import { useUrlNumber, useUrlPageSize, useUrlParam } from '@/hooks/use-url-state';
import { usePricingHref } from '@/lib/pricing-href';
import { formatPaise } from '@/types/billing';
import { orderPlanName } from '@/lib/plan-terms';
import {
  ORDER_STATUS_LABELS,
  type OrderListItem,
  type OrdersListResponse,
  type OrderStatus,
} from '@/types/order';

const STATUS_PILL: Record<OrderStatus, string> = {
  CREATED: 'bg-[var(--bg-secondary)] text-[var(--text-muted)]',
  ATTEMPTED: 'bg-yellow-100 text-yellow-900',
  PAID: 'bg-green-100 text-green-900',
  FAILED: 'bg-red-100 text-red-900',
  CANCELLED: 'bg-[var(--bg-secondary)] text-[var(--text-muted)]',
  EXPIRED: 'bg-[var(--bg-secondary)] text-[var(--text-muted)]',
  REFUND_PENDING: 'bg-orange-100 text-orange-900',
  REFUNDED: 'bg-blue-100 text-blue-900',
  PARTIALLY_REFUNDED: 'bg-blue-100 text-blue-900',
  DISPUTED: 'bg-purple-100 text-purple-900',
  FRAUD_FLAGGED: 'bg-red-100 text-red-900',
};

type StatusFilter = 'ALL' | OrderStatus;
const STATUS_FILTERS = ['ALL', ...(Object.keys(ORDER_STATUS_LABELS) as OrderStatus[])] as const;
const STATUS_OPTIONS = STATUS_FILTERS.map((value) => ({
  value,
  label: value === 'ALL' ? 'All statuses' : ORDER_STATUS_LABELS[value],
}));

export default function OrderHistoryPage() {
  const [orders, setOrders] = useState<OrdersListResponse | null>(null);
  const pricingHref = usePricingHref();
  const [error, setError] = useState<string | null>(null);
  // The page, its size and the status filter live in the address
  // (?page=, ?size=, ?status=), so coming back keeps them
  const [page, setPage] = useUrlNumber('page', 1);
  const [limit, setLimit] = useUrlPageSize('size', 20);
  const [status, setStatus] = useUrlParam<StatusFilter>('status', 'ALL', STATUS_FILTERS);
  // Loading until the list for THIS page and filter arrives; the last list
  // stays on screen, dimmed, meanwhile
  const request = `${page}:${limit}:${status}`;
  const [loaded, setLoaded] = useState<string | null>(null);
  const loading = loaded !== request;

  useEffect(() => {
    let active = true;
    orderService
      .list({ page, limit, ...(status !== 'ALL' && { status }) })
      .then((res) => {
        if (!active) return;
        setOrders(res);
        setError(null);
      })
      .catch((err) => {
        if (active) setError(err?.message ?? 'Failed to load orders');
      })
      .finally(() => {
        if (active) setLoaded(request);
      });
    return () => {
      active = false;
    };
  }, [request, page, limit, status]);

  const count = orders?.items.length ?? 0;
  const filtered = status !== 'ALL';

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <PageHeader
          title="Order history"
          description="Every plan purchase, with payment status and invoices."
          actions={
            <>
              <Link href="/billing/invoices">
                <Button variant="ghost">Invoices</Button>
              </Link>
              <Link href={pricingHref}>
                <Button variant="outline">Browse plans</Button>
              </Link>
            </>
          }
        />

        {/* The filter stays on screen while a filtered list is empty, so it can be cleared */}
        {(count > 0 || filtered) && (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <p className="text-sm text-[var(--text-muted)]" aria-live="polite">
              {loading
                ? 'Loading orders…'
                : `${orders?.total ?? 0} ${(orders?.total ?? 0) === 1 ? 'order' : 'orders'}${
                    filtered ? ` · ${ORDER_STATUS_LABELS[status as OrderStatus].toLowerCase()}` : ''
                  }`}
            </p>
            <div className="w-full sm:w-60">
              <Select
                label="Status"
                size="sm"
                options={STATUS_OPTIONS}
                value={status}
                clearable={false}
                onChange={(value) => {
                  setStatus(value as StatusFilter);
                  setPage(1);
                }}
              />
            </div>
          </div>
        )}

        {loading && !orders && <BillingListSkeleton />}

        {error && (
          <Card padding="lg">
            <p className="text-error text-sm" role="alert">
              {error}
            </p>
          </Card>
        )}

        {!loading && !error && count === 0 && (
          <Card padding="sm">
            {filtered ? (
              <EmptyState
                icon={Receipt}
                title={`No ${ORDER_STATUS_LABELS[status as OrderStatus].toLowerCase()} orders`}
                description="Try another status, or show every order."
                action={
                  <Button variant="outline" onClick={() => setStatus('ALL')}>
                    Show all orders
                  </Button>
                }
              />
            ) : (
              <EmptyState
                icon={Receipt}
                title="No orders yet"
                description="Pick a plan to get started."
                action={
                  <Link href={pricingHref}>
                    <Button variant="primary">View plans</Button>
                  </Link>
                }
              />
            )}
          </Card>
        )}

        {!error && orders && count > 0 && (
          <div className={loading ? 'space-y-3 opacity-60 transition-opacity' : 'space-y-3'}>
            {orders.items.map((order) => (
              <OrderRow key={order.id} order={order} />
            ))}

            <Pagination
              currentPage={page}
              totalPages={orders.totalPages}
              onPageChange={setPage}
              totalItems={orders.total}
              pageSize={limit}
              onPageSizeChange={(s) => {
                setLimit(s);
                setPage(1);
              }}
              className="pt-2"
            />
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}

function OrderRow({ order }: { order: OrderListItem }) {
  const created = new Date(order.createdAt).toLocaleDateString('en-IN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  const planName = orderPlanName(order) ?? 'Plan';
  return (
    <Link href={`/billing/orders/${order.id}`} className="block">
      <Card padding="md" className="hover:border-[var(--border-hover)]">
        {/* On a phone the amount and status drop under the plan's name */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <div className="flex min-w-0 items-start gap-3">
            <div className="bg-primary/10 text-primary flex h-10 w-10 flex-none items-center justify-center rounded-lg">
              <FileText className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="truncate font-semibold text-[var(--text)]">{planName}</p>
              <p className="text-xs break-words text-[var(--text-muted)]">
                {order.receiptNumber} · {created}
              </p>
            </div>
          </div>
          <div className="flex items-center justify-between gap-3 pl-13 sm:flex-none sm:justify-end sm:pl-0">
            <span className="text-sm font-semibold text-[var(--text)] sm:text-right">
              {formatPaise(order.totalPaise, order.currency)}
            </span>
            <span className="flex items-center gap-3">
              <span
                className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${STATUS_PILL[order.status]}`}
              >
                {ORDER_STATUS_LABELS[order.status]}
              </span>
              <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
            </span>
          </div>
        </div>
      </Card>
    </Link>
  );
}
