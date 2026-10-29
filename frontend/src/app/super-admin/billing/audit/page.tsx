'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { History, FileText, ShieldCheck, ChevronRight } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Spinner from '@/components/ui/Spinner';
import BillingNav from '@/components/super-admin/billing/BillingNav';
import EmptyState from '@/components/super-admin/billing/EmptyState';
import Pagination from '@/components/super-admin/billing/Pagination';
import AdminFilterBar from '@/components/super-admin/billing/AdminFilterBar';
import { DataTable, sortParams, type DataTableColumn } from '@/components/ui/data-table';
import {
  useUrlNumber,
  useUrlPageSize,
  useUrlParam,
  useUrlSearch,
  useUrlServerSort,
} from '@/hooks/use-url-state';
import { superAdminBillingService } from '@/services/super-admin-billing.service';

const PAGE_SIZE = 50;

const ACTION_OPTIONS = [
  { label: 'All actions', value: '' },
  { label: 'BILLING_ORDER_CREATED', value: 'BILLING_ORDER_CREATED' },
  { label: 'BILLING_PAYMENT_CAPTURED', value: 'BILLING_PAYMENT_CAPTURED' },
  { label: 'BILLING_REFUND_INITIATED', value: 'BILLING_REFUND_INITIATED' },
  { label: 'BILLING_SUBSCRIPTION_CANCELLED', value: 'BILLING_SUBSCRIPTION_CANCELLED' },
  { label: 'BILLING_PLAN_CREATED', value: 'BILLING_PLAN_CREATED' },
  { label: 'BILLING_COUPON_CREATED', value: 'BILLING_COUPON_CREATED' },
  { label: 'BILLING_USER_PLAN_GRANTED', value: 'BILLING_USER_PLAN_GRANTED' },
  { label: 'BILLING_FRAUD_FLAG', value: 'BILLING_FRAUD_FLAG' },
  { label: 'BILLING_INVOICE_VOIDED', value: 'BILLING_INVOICE_VOIDED' },
  { label: 'BILLING_MARK_PAID_MANUAL', value: 'BILLING_MARK_PAID_MANUAL' },
  { label: 'MARK_ORDER_PAID', value: 'MARK_ORDER_PAID' },
  { label: 'INITIATE_REFUND', value: 'INITIATE_REFUND' },
  { label: 'REPLAY_WEBHOOK_EVENT', value: 'REPLAY_WEBHOOK_EVENT' },
];

const ENTITY_OPTIONS = [
  { label: 'All entities', value: '' },
  { label: 'Order', value: 'Order' },
  { label: 'Payment', value: 'Payment' },
  { label: 'Refund', value: 'Refund' },
  { label: 'Subscription', value: 'Subscription' },
  { label: 'Plan', value: 'Plan' },
  { label: 'Coupon', value: 'Coupon' },
  { label: 'Invoice', value: 'Invoice' },
  { label: 'FraudSignalEvent', value: 'FraudSignalEvent' },
  { label: 'BillingAddress', value: 'BillingAddress' },
  { label: 'Mandate', value: 'Mandate' },
  { label: 'Entitlement', value: 'Entitlement' },
];

interface AuditRow {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  performedBy: string | null;
  createdAt: string;
  details: Record<string, unknown> | null;
  user?: { email: string; firstName: string | null; lastName: string | null };
}

export default function SuperAdminBillingAuditPage() {
  const [items, setItems] = useState<AuditRow[]>([]);
  const [total, setTotal] = useState(0);
  // Search, filters, sort and page live in the address (the search after a
  // 350ms pause), so a reload or coming back finds the log as it was left
  const [page, setPage] = useUrlNumber('page', 1);
  const [pageSize, setPageSize] = useUrlPageSize('size', PAGE_SIZE);
  const [action, setAction] = useUrlParam(
    'action',
    '',
    ACTION_OPTIONS.map((o) => o.value),
  );
  const [entity, setEntity] = useUrlParam(
    'entity',
    '',
    ENTITY_OPTIONS.map((o) => o.value),
  );
  const [search, setSearch, debounced] = useUrlSearch('q', { delay: 350 });
  const [sort, setSort] = useUrlServerSort();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError(null);
    superAdminBillingService
      .listBillingAudit({
        page,
        limit: pageSize,
        action: action || undefined,
        entity: entity || undefined,
        search: debounced.trim() || undefined,
        ...sortParams(sort),
      })
      .then((res) => {
        if (!active) return;
        setItems(res.items);
        setTotal(res.total);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load audit log');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [page, pageSize, action, entity, debounced, sort]);

  const entityHref = (e: string, id: string | null) => {
    if (!id) return null;
    const map: Record<string, string> = {
      Order: `/super-admin/billing/orders/${id}`,
      Payment: `/super-admin/billing/transactions/${id}`,
      Refund: `/super-admin/billing/refunds/${id}`,
      // The request queue has no per-id route — the list is the destination.
      RefundRequest: `/super-admin/billing/refund-requests`,
      Subscription: `/super-admin/billing/subscriptions/${id}`,
      Plan: `/super-admin/billing/plans/${id}`,
      Coupon: `/super-admin/billing/coupons/${id}`,
      FraudSignalEvent: `/super-admin/billing/fraud/${id}`,
      RazorpayWebhookEvent: `/super-admin/billing/webhooks/${id}`,
    };
    return map[e] ?? null;
  };

  const th = 'py-2.5 pr-3';
  const columns: DataTableColumn<AuditRow>[] = [
    {
      id: 'expand',
      header: '',
      label: 'Details',
      pin: 'start',
      headerClassName: 'w-8 py-2.5 pr-3',
      cellClassName: 'py-2.5 pr-1',
      cell: (row) => {
        const isOpen = expanded === row.id;
        return (
          <button
            type="button"
            onClick={() => setExpanded(isOpen ? null : row.id)}
            aria-label={isOpen ? 'Collapse details' : 'Expand details'}
            className="rounded p-0.5 hover:bg-[var(--bg)]"
          >
            <ChevronRight
              size={14}
              className={`transition-transform ${isOpen ? 'rotate-90' : ''}`}
            />
          </button>
        );
      },
    },
    {
      id: 'timestamp',
      header: 'Timestamp',
      type: 'date',
      sortKey: 'createdAt',
      value: (row) => row.createdAt,
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3 text-xs text-[var(--text-secondary)]',
      cell: (row) => new Date(row.createdAt).toLocaleString('en-IN'),
    },
    {
      id: 'action',
      header: 'Action',
      type: 'enum',
      sortKey: 'action',
      value: (row) => row.action,
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3 font-mono text-xs',
      cell: (row) => row.action,
    },
    {
      id: 'entity',
      header: 'Entity',
      type: 'enum',
      sortKey: 'entity',
      value: (row) => row.entity,
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3 text-xs',
      cell: (row) => row.entity,
    },
    {
      id: 'entityId',
      header: 'Entity ID',
      sortKey: 'entityId',
      value: (row) => row.entityId,
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3 font-mono text-xs',
      cell: (row) => {
        const href = entityHref(row.entity, row.entityId);
        return row.entityId ? (
          href ? (
            <Link href={href} className="text-blue-600 hover:underline">
              {row.entityId.slice(-8)}
            </Link>
          ) : (
            row.entityId.slice(-8)
          )
        ) : (
          '—'
        );
      },
    },
    {
      id: 'performedBy',
      header: 'Performed by',
      sortKey: 'performer',
      value: (row) => row.user?.email ?? row.performedBy,
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3 text-xs',
      cell: (row) =>
        row.user?.email ? (
          <Link
            href={`/super-admin/billing/users/${row.performedBy}`}
            className="text-blue-600 hover:underline"
          >
            {row.user.email}
          </Link>
        ) : row.performedBy === 'system' ? (
          <span className="text-[var(--text-secondary)]">system</span>
        ) : (
          <span className="text-[var(--text-secondary)]">{row.performedBy?.slice(-8) ?? '—'}</span>
        ),
    },
    {
      id: 'details',
      header: 'Details',
      defaultHidden: true,
      value: (row) => (row.details ? JSON.stringify(row.details) : null),
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3 font-mono text-xs text-[var(--text-secondary)]',
      cell: (row) =>
        row.details ? (
          <span className="block max-w-xs truncate">{JSON.stringify(row.details)}</span>
        ) : (
          '—'
        ),
    },
  ];

  return (
    <DashboardLayout requiredRole={['ADMIN', 'SUPER_ADMIN']} requiredPermission="billing.audit">
      <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6">
        <BillingNav active="audit" />

        <header className="flex items-center gap-3">
          <ShieldCheck className="text-blue-600" size={28} />
          <div>
            <h1 className="text-2xl font-bold text-[var(--text)] sm:text-3xl">Audit log</h1>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Every billing action — order creation, payment capture, refund, subscription change,
              fraud flag, plan/coupon edits, and god-mode operations — with SHA-256 integrity
              checksums.
            </p>
          </div>
        </header>

        <Card padding="md">
          <AdminFilterBar
            search={{
              value: search,
              onChange: (v) => {
                setSearch(v);
                setPage(1);
              },
              placeholder: 'Search entity ID, action or admin email',
            }}
            filters={[
              {
                key: 'action',
                label: 'Action',
                value: action,
                options: ACTION_OPTIONS,
                onChange: (v) => {
                  setAction(v);
                  setPage(1);
                },
              },
              {
                key: 'entity',
                label: 'Entity',
                value: entity,
                options: ENTITY_OPTIONS,
                onChange: (v) => {
                  setEntity(v);
                  setPage(1);
                },
              },
            ]}
          />

          <div className="mt-4">
            <DataTable
              id="sa-billing-audit"
              mode="server"
              data={items}
              columns={columns}
              rowKey={(row) => row.id}
              serverSort={{
                value: sort,
                onChange: (next) => {
                  setSort(next);
                  setPage(1);
                },
              }}
              exportCsv="billing-audit"
              tableClassName="w-full min-w-[900px] text-sm"
              headRowClassName="border-b border-[var(--border)] text-left text-xs text-[var(--text-secondary)] uppercase"
              rowClassName="border-b border-[var(--border)] hover:bg-[var(--bg-secondary)]"
              renderAfterRow={(row, _index, colSpan) =>
                expanded === row.id && row.details ? (
                  <tr className="bg-[var(--bg-secondary)]">
                    <td colSpan={colSpan} className="px-4 py-3">
                      <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)] uppercase">
                        <FileText size={12} /> Details
                      </div>
                      <pre className="mt-2 overflow-x-auto rounded-md bg-[var(--bg)] p-3 font-mono text-xs">
                        {JSON.stringify(row.details, null, 2)}
                      </pre>
                    </td>
                  </tr>
                ) : null
              }
              bodyState={
                loading ? (
                  <div className="py-12 text-center">
                    <Spinner />
                  </div>
                ) : error ? (
                  <div className="py-8 text-center text-sm text-red-600">{error}</div>
                ) : items.length === 0 ? (
                  <div className="py-2">
                    <EmptyState
                      title="No audit events match your filters"
                      description="The billing audit log starts populating after the first order, payment, or admin action."
                      icon={History}
                    />
                  </div>
                ) : null
              }
            />
          </div>

          {!loading && !error && items.length > 0 ? (
            <div className="mt-3">
              <Pagination
                page={page}
                pageSize={pageSize}
                onPageSizeChange={(size) => {
                  setPageSize(size);
                  setPage(1);
                }}
                total={total}
                onChange={(next) => setPage(next)}
              />
            </div>
          ) : null}
        </Card>
      </div>
    </DashboardLayout>
  );
}
