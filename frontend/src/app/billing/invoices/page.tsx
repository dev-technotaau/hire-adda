'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Receipt, ChevronRight, Download } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import PageHeader from '@/components/layout/PageHeader';
import BillingListSkeleton from '@/components/billing/BillingListSkeleton';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import Select from '@/components/ui/Select';
import Tooltip from '@/components/ui/Tooltip';
import Pagination from '@/components/ui/Pagination';
import { invoiceService } from '@/services/invoice.service';
import { useUrlNumber, useUrlPageSize, useUrlParam } from '@/hooks/use-url-state';
import { usePricingHref } from '@/lib/pricing-href';
import { formatPaise } from '@/types/billing';
import {
  INVOICE_STATUS_LABELS,
  type Invoice,
  type InvoicesListResponse,
  type InvoiceStatus,
} from '@/types/invoice';

const STATUS_TONE: Record<InvoiceStatus, string> = {
  DRAFT: 'bg-[var(--bg-secondary)] text-[var(--text-muted)]',
  ISSUED: 'bg-blue-100 text-blue-900',
  PAID: 'bg-green-100 text-green-900',
  VOIDED: 'bg-red-100 text-red-900',
  REFUNDED: 'bg-orange-100 text-orange-900',
};

type StatusFilter = 'ALL' | InvoiceStatus;
const STATUS_FILTERS = ['ALL', ...(Object.keys(INVOICE_STATUS_LABELS) as InvoiceStatus[])] as const;
const STATUS_OPTIONS = STATUS_FILTERS.map((value) => ({
  value,
  label: value === 'ALL' ? 'All statuses' : INVOICE_STATUS_LABELS[value],
}));

export default function InvoicesPage() {
  const [data, setData] = useState<InvoicesListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The page, its size and the status filter live in the address
  // (?page=, ?size=, ?status=), so coming back keeps them
  const [page, setPage] = useUrlNumber('page', 1);
  const [limit, setLimit] = useUrlPageSize('size', 20);
  const [status, setStatus] = useUrlParam<StatusFilter>('status', 'ALL', STATUS_FILTERS);
  const pricingHref = usePricingHref();
  // Loading until the list for THIS page and filter arrives; the last list
  // stays on screen, dimmed, meanwhile
  const request = `${page}:${limit}:${status}`;
  const [loaded, setLoaded] = useState<string | null>(null);
  const loading = loaded !== request;

  useEffect(() => {
    let active = true;
    invoiceService
      .list({ page, limit, ...(status !== 'ALL' && { status }) })
      .then((res) => {
        if (!active) return;
        setData(res);
        setError(null);
      })
      .catch((err) => {
        if (active) setError(err?.message ?? 'Failed to load invoices');
      })
      .finally(() => {
        if (active) setLoaded(request);
      });
    return () => {
      active = false;
    };
  }, [request, page, limit, status]);

  const count = data?.items.length ?? 0;
  const filtered = status !== 'ALL';

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <PageHeader
          title="Tax invoices"
          description="GST invoices for every paid plan. Download as PDF for your records."
          actions={
            <Link href="/billing/orders">
              <Button variant="outline">View orders</Button>
            </Link>
          }
        />

        {/* The filter stays on screen while a filtered list is empty, so it can be cleared */}
        {(count > 0 || filtered) && (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <p className="text-sm text-[var(--text-muted)]" aria-live="polite">
              {loading
                ? 'Loading invoices…'
                : `${data?.total ?? 0} ${(data?.total ?? 0) === 1 ? 'invoice' : 'invoices'}${
                    filtered
                      ? ` · ${INVOICE_STATUS_LABELS[status as InvoiceStatus].toLowerCase()}`
                      : ''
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

        {loading && !data && <BillingListSkeleton />}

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
                title={`No ${INVOICE_STATUS_LABELS[status as InvoiceStatus].toLowerCase()} invoices`}
                description="Try another status, or show every invoice."
                action={
                  <Button variant="outline" onClick={() => setStatus('ALL')}>
                    Show all invoices
                  </Button>
                }
              />
            ) : (
              <EmptyState
                icon={Receipt}
                title="No invoices yet"
                description="Pay for a plan and your GST tax invoice will appear here automatically."
                action={
                  <Link href={pricingHref}>
                    <Button variant="primary">View plans</Button>
                  </Link>
                }
              />
            )}
          </Card>
        )}

        {!error && data && count > 0 && (
          <div className={loading ? 'space-y-3 opacity-60 transition-opacity' : 'space-y-3'}>
            {data.items.map((inv) => (
              <InvoiceRow key={inv.id} invoice={inv} />
            ))}
            <Pagination
              currentPage={page}
              totalPages={data.totalPages}
              onPageChange={setPage}
              totalItems={data.total}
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

function InvoiceRow({ invoice }: { invoice: Invoice }) {
  const issued = invoice.issuedAt
    ? new Date(invoice.issuedAt).toLocaleDateString('en-IN', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    : '—';
  return (
    <Card padding="md" className="hover:border-[var(--border-hover)]">
      {/* On a phone the amount, status and buttons drop under the number */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <Link
          href={`/billing/invoices/${invoice.id}`}
          className="flex min-w-0 flex-1 items-start gap-3"
        >
          <div className="bg-primary/10 text-primary flex h-10 w-10 flex-none items-center justify-center rounded-lg">
            <Receipt className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="truncate font-semibold text-[var(--text)]">{invoice.invoiceNumber}</p>
            <p className="text-xs break-words text-[var(--text-muted)]">
              {/* A refund's or a re-issue's credit note, and an invoice with
                  the buyer's GSTIN (23 Nov 2026) */}
              {invoice.type === 'CREDIT_NOTE' && 'Credit note · '}
              {issued}
              {' · '}HSN {invoice.hsnCode}
              {' · '}GST {invoice.gstPercent}%
              {invoice.buyerGstin && ` · GSTIN ${invoice.buyerGstin}`}
            </p>
          </div>
        </Link>
        <div className="flex items-center justify-between gap-3 pl-13 sm:flex-none sm:justify-end sm:pl-0">
          <span className="text-sm font-semibold text-[var(--text)] sm:text-right">
            {formatPaise(invoice.totalPaise, invoice.currency)}
          </span>
          <span className="flex items-center gap-3">
            <span
              className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${STATUS_TONE[invoice.status]}`}
            >
              {INVOICE_STATUS_LABELS[invoice.status]}
            </span>
            <Tooltip content="Download PDF">
              <a
                href={invoiceService.pdfUrl(invoice.id)}
                target="_blank"
                rel="noopener"
                className="text-primary hover:text-primary-hover tap-area"
                aria-label="Download PDF"
              >
                <Download className="h-4 w-4" />
              </a>
            </Tooltip>
            <Link
              href={`/billing/invoices/${invoice.id}`}
              className="tap-area text-[var(--text-muted)] hover:text-[var(--text)]"
              aria-label="View invoice"
            >
              <ChevronRight className="h-4 w-4" />
            </Link>
          </span>
        </div>
      </div>
    </Card>
  );
}
