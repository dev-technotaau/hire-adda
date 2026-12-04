'use client';

import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Check, Download, FileSpreadsheet, Inbox, X, Landmark } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import PageHeader from '@/components/layout/PageHeader';
import Card from '@/components/ui/Card';
import Select from '@/components/ui/Select';
import Tabs from '@/components/ui/Tabs';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/Spinner';
import EmptyState from '@/components/ui/EmptyState';
import Pagination from '@/components/ui/Pagination';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog, promptDialog } from '@/components/ui/dialog-service';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import BillingNav from '@/components/super-admin/billing/BillingNav';
import { PERM } from '@/constants/permissions';
import { gstStateName } from '@/constants/gst-states';
import { usePermissions } from '@/hooks/use-permissions';
import { useUrlNumber, useUrlParam } from '@/hooks/use-url-state';
import { saveFile } from '@/lib/save-file';
import { formatPaise } from '@/types/billing';
import type { GstInvoiceRequestStatus } from '@/types/invoice';
import {
  gstService,
  type AdminGstRequest,
  type GstMoney,
  type GstReport,
  type GstReportSection,
} from '@/services/gst.service';

/**
 * GST (23 Nov 2026): the month's GSTR-1 sections, prepared from our tax
 * invoices and credit notes, as the GST offline tool's CSV files for the
 * accountant; and customers' requests to re-issue a past invoice with their
 * GSTIN (approving one issues a credit note and a new invoice).
 */
const ROLE = ['ADMIN', 'SUPER_ADMIN'];
const GST_PORTAL_SEARCH = 'https://services.gst.gov.in/services/searchtp';
type Tab = 'return' | 'requests';
const TABS: readonly Tab[] = ['return', 'requests'];

const inr = (paise: number) => formatPaise(paise, 'INR');
const taxOf = (m: GstMoney) => m.cgstPaise + m.sgstPaise + m.igstPaise + m.cessPaise;
const istDay = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'Asia/Kolkata',
      })
    : '—';

/** The last 24 months, newest first, on India's calendar */
function recentMonths(): Array<{ value: string; label: string }> {
  const ist = new Date(Date.now() + 330 * 60_000);
  const out: Array<{ value: string; label: string }> = [];
  for (let i = 0; i < 24; i++) {
    const d = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() - i, 15));
    out.push({
      value: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`,
      label: d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
    });
  }
  return out;
}

export default function SuperAdminGstPage() {
  const [tab, setTab] = useUrlParam<Tab>('tab', 'return', TABS);
  return (
    <DashboardLayout requiredRole={ROLE} requiredPermission={PERM.BILLING_INVOICES_VIEW}>
      <div className="space-y-6">
        <BillingNav active="gst" />
        <PageHeader
          variant="admin"
          icon={Landmark}
          title="GST"
          description={
            <>
              The month&apos;s return prepared from our invoices and credit notes, and
              customers&apos; requests to re-issue an invoice with their GSTIN so they can claim
              input tax credit.
            </>
          }
        />
        <Tabs
          tabs={[
            { key: 'return', label: 'Monthly return (GSTR-1)' },
            { key: 'requests', label: 'GST invoice requests' },
          ]}
          activeTab={tab}
          onChange={(key) => setTab(key as Tab)}
          variant="underline"
        />
        <div>{tab === 'return' ? <ReturnTab /> : <RequestsTab />}</div>
      </div>
    </DashboardLayout>
  );
}

// ── The month's return ──────────────────────────────────────────────────

const SECTION_INFO: Array<{
  key: GstReportSection;
  label: string;
  about: string;
  count: (r: GstReport) => number;
}> = [
  {
    key: 'b2b',
    label: 'B2B invoices (4A)',
    about: 'Invoices with the buyer’s GSTIN: their input tax credit rests on these',
    count: (r) => r.b2b.length,
  },
  {
    key: 'b2cl',
    label: 'B2C large (5)',
    about: 'To buyers without a GSTIN in another state, over ₹1,00,000 an invoice',
    count: (r) => r.b2cl.length,
  },
  {
    key: 'b2cs',
    label: 'B2C small (7)',
    about: 'All other sales without a GSTIN, by state and rate, net of credit notes',
    count: (r) => r.b2cs.length,
  },
  {
    key: 'exp',
    label: 'Exports (6A)',
    about: 'Services exported without tax (under LUT)',
    count: (r) => r.exp.length,
  },
  {
    key: 'cdnr',
    label: 'Credit notes, registered (9B)',
    about: 'Credit notes to buyers with a GSTIN',
    count: (r) => r.cdnr.length,
  },
  {
    key: 'cdnur',
    label: 'Credit notes, unregistered (9B)',
    about: 'Credit notes against B2C large or export invoices',
    count: (r) => r.cdnur.length,
  },
  {
    key: 'hsn-b2b',
    label: 'HSN summary, B2B (12)',
    about: 'By SAC code, net of credit notes',
    count: (r) => r.hsn.b2b.length,
  },
  {
    key: 'hsn-b2c',
    label: 'HSN summary, B2C (12)',
    about: 'By SAC code, net of credit notes',
    count: (r) => r.hsn.b2c.length,
  },
  {
    key: 'docs',
    label: 'Documents issued (13)',
    about: 'Number ranges of invoices and credit notes, with cancelled ones',
    count: (r) => r.docs.length,
  },
  {
    key: 'register',
    label: 'Register (all documents)',
    about: 'Every invoice and credit note of the month on one sheet, for checking',
    count: (r) => r.register.length,
  },
];

function ReturnTab() {
  const months = useMemo(() => recentMonths(), []);
  const [month, setMonth] = useUrlParam(
    'month',
    months[0].value,
    months.map((m) => m.value),
  );
  const [downloading, setDownloading] = useState<string | null>(null);
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['super-admin', 'gst-report', month],
    queryFn: () => gstService.report(month),
  });

  async function download(section: GstReportSection) {
    setDownloading(section);
    try {
      saveFile(await gstService.reportCsv(month, section), `gstr1-${month}-${section}.csv`);
    } catch {
      showToast.error('Download failed');
    } finally {
      setDownloading(null);
    }
  }

  const columns: DataTableColumn<GstReport['register'][number]>[] = [
    {
      id: 'number',
      header: 'Document',
      value: (r) => r.number,
      cell: (r) => (
        <div>
          <p className="font-mono text-sm font-medium text-[var(--text)]">{r.number}</p>
          <p className="text-xs text-[var(--text-muted)]">
            {r.kind} · {r.date}
            {r.against && ` · against ${r.against}`}
          </p>
        </div>
      ),
      headerClassName: 'pr-4 pb-2',
      cellClassName: 'py-2.5 pr-4',
    },
    {
      id: 'buyer',
      header: 'Buyer',
      value: (r) => r.name ?? '',
      exportValue: (r) => [r.gstin, r.name].filter(Boolean).join(' '),
      cell: (r) =>
        r.gstin ? (
          <div>
            <p className="text-sm text-[var(--text)]">{r.name}</p>
            <p className="font-mono text-xs text-[var(--text-muted)]">{r.gstin}</p>
          </div>
        ) : (
          <span className="text-xs text-[var(--text-muted)]">No GSTIN (B2C)</span>
        ),
      headerClassName: 'pr-4 pb-2',
      cellClassName: 'py-2.5 pr-4',
    },
    {
      id: 'place',
      header: 'Place of supply',
      value: (r) => r.placeOfSupply,
      headerClassName: 'pr-4 pb-2',
      cellClassName: 'py-2.5 pr-4 text-xs text-[var(--text-secondary)]',
      cell: (r) => r.placeOfSupply,
    },
    {
      id: 'taxable',
      header: 'Taxable',
      value: (r) => r.taxablePaise,
      exportValue: (r) => (r.taxablePaise / 100).toFixed(2),
      cell: (r) => inr(r.taxablePaise),
      headerClassName: 'pr-4 pb-2 text-right',
      cellClassName: 'py-2.5 pr-4 text-right text-sm',
    },
    {
      id: 'tax',
      header: 'Tax',
      value: (r) => taxOf(r),
      exportValue: (r) => (taxOf(r) / 100).toFixed(2),
      cell: (r) => (
        <div className="text-right">
          <p className="text-sm">{inr(taxOf(r))}</p>
          <p className="text-xs text-[var(--text-muted)]">
            {r.igstPaise > 0 ? 'IGST' : taxOf(r) > 0 ? 'CGST + SGST' : '—'}
          </p>
        </div>
      ),
      headerClassName: 'pr-4 pb-2 text-right',
      cellClassName: 'py-2.5 pr-4',
    },
    {
      id: 'total',
      header: 'Total',
      value: (r) => r.totalPaise,
      exportValue: (r) => (r.totalPaise / 100).toFixed(2),
      cell: (r) => (
        <span className="font-medium text-[var(--text)]">
          {r.kind === 'Credit note' ? '−' : ''}
          {inr(r.totalPaise)}
        </span>
      ),
      headerClassName: 'pb-2 text-right',
      cellClassName: 'py-2.5 text-right text-sm',
    },
  ];

  return (
    <div className="space-y-6">
      <Card padding="md">
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <label htmlFor="gst-month" className="text-xs text-[var(--text-muted)]">
              Month
            </label>
            <Select
              id="gst-month"
              value={month}
              onChange={(v) => setMonth(v)}
              options={months}
              clearable={false}
              className="mt-1 w-52"
            />
          </div>
          {data && (
            <p className="text-xs text-[var(--text-muted)]">
              Seller GSTIN <span className="font-mono">{data.seller.gstin || '—'}</span> ·{' '}
              {data.seller.legalName} · documents issued {data.label} (India time)
            </p>
          )}
        </div>
      </Card>

      {isLoading && (
        <Card padding="lg" className="flex justify-center">
          <Spinner />
        </Card>
      )}
      {isError && (
        <Card padding="lg">
          <p className="text-error text-sm">
            {(error as Error)?.message ?? 'Could not build the return'}
          </p>
        </Card>
      )}

      {data && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <SummaryTile title="B2B (with GSTIN)" money={data.summary.b2b} />
            <SummaryTile title="B2C" money={data.summary.b2c} />
            <SummaryTile title="Exports" money={data.summary.exports} />
            <SummaryTile title="Credit notes" money={data.summary.creditNotes} negative />
            <SummaryTile title="Net" money={data.summary.net} />
          </div>

          {data.notes.length > 0 && (
            <Card padding="md" className="border-amber-300 bg-amber-50">
              <ul className="space-y-1 text-sm text-amber-900">
                {data.notes.map((n) => (
                  <li key={n} className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 flex-none" aria-hidden="true" />
                    {n}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card padding="lg">
            <h2 className="inline-flex items-center gap-2 text-base font-semibold text-[var(--text)]">
              <FileSpreadsheet className="text-primary h-5 w-5" /> Files for the GST offline tool
            </h2>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              CSV files in the offline tool&apos;s columns, amounts in rupees. Prepared from our
              invoices: your accountant checks them before filing.
            </p>
            <ul className="mt-4 divide-y divide-[var(--border)]">
              {SECTION_INFO.map((s) => {
                const rows = s.count(data);
                return (
                  <li
                    key={s.key}
                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[var(--text)]">{s.label}</p>
                      <p className="text-xs text-[var(--text-muted)]">{s.about}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-xs text-[var(--text-muted)]">
                        {rows === 0 ? 'None this month' : `${rows} row${rows === 1 ? '' : 's'}`}
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void download(s.key)}
                        isLoading={downloading === s.key}
                        disabled={rows === 0 || downloading !== null}
                      >
                        <Download className="mr-1.5 h-4 w-4" /> CSV
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>

          <Card padding="lg">
            <h2 className="text-base font-semibold text-[var(--text)]">
              Documents in {data.label}
            </h2>
            {data.register.length === 0 ? (
              <EmptyState
                icon={Inbox}
                title="No invoices this month"
                description="Tax invoices and credit notes issued in the month show here."
              />
            ) : (
              <DataTable
                id="sa-gst-register"
                data={data.register}
                columns={columns}
                rowKey={(r) => r.number}
                exportCsv={`gst-documents-${data.month}`}
                headRowClassName="border-b border-[var(--border)] text-left text-xs tracking-wider text-[var(--text-muted)] uppercase"
                rowClassName="border-b border-[var(--border)] align-top"
              />
            )}
          </Card>
        </>
      )}
    </div>
  );
}

function SummaryTile({
  title,
  money,
  negative = false,
}: {
  title: string;
  money: GstMoney & { count?: number };
  negative?: boolean;
}) {
  return (
    <Card padding="md">
      <p className="text-xs tracking-wide text-[var(--text-muted)] uppercase">{title}</p>
      <p className="mt-1 text-xl font-bold text-[var(--text)]">
        {negative && money.totalPaise > 0 ? '−' : ''}
        {inr(money.totalPaise)}
      </p>
      <p className="mt-1 text-xs text-[var(--text-secondary)]">
        {typeof money.count === 'number' &&
          `${money.count} document${money.count === 1 ? '' : 's'} · `}
        taxable {inr(money.taxablePaise)} · tax {inr(taxOf(money))}
      </p>
    </Card>
  );
}

// ── Requests ────────────────────────────────────────────────────────────

const STATUS_FILTERS = ['PENDING', 'DONE', 'DECLINED', 'ALL'] as const;
type StatusFilter = (typeof STATUS_FILTERS)[number];
const STATUS_LABELS: Record<GstInvoiceRequestStatus, string> = {
  PENDING: 'Waiting',
  DONE: 'Re-issued',
  DECLINED: 'Declined',
};
const STATUS_VARIANTS: Record<GstInvoiceRequestStatus, 'warning' | 'success' | 'neutral'> = {
  PENDING: 'warning',
  DONE: 'success',
  DECLINED: 'neutral',
};

function RequestsTab() {
  const { can } = usePermissions();
  const canAct = can(PERM.BILLING_INVOICES_REGENERATE);
  const queryClient = useQueryClient();
  const [status, setStatus] = useUrlParam<StatusFilter>('status', 'PENDING', STATUS_FILTERS);
  const [page, setPage] = useUrlNumber('page', 1);
  const [busy, setBusy] = useState<string | null>(null);
  const limit = 20;
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['super-admin', 'gst-requests', status, page],
    queryFn: () =>
      gstService.listRequests({
        status: status === 'ALL' ? undefined : status,
        page,
        limit,
      }),
  });
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ['super-admin', 'gst-requests'] });

  async function approve(r: AdminGstRequest) {
    const ok = await confirmDialog({
      title: 'Re-issue with GSTIN',
      message: `A credit note cancels ${r.invoice.invoiceNumber}, and a new invoice for ${inr(
        r.invoice.totalPaise,
      )} goes to ${r.legalName}, GSTIN ${r.gstin}. Check the GSTIN is active on the GST portal first.`,
      confirmLabel: 'Re-issue invoice',
    });
    if (!ok) return;
    setBusy(r.id);
    try {
      const result = await gstService.approve(r.id);
      showToast.success(
        `Issued ${result.invoice.invoiceNumber} (credit note ${result.creditNote.invoiceNumber})`,
      );
      await refresh();
    } catch (err) {
      showToast.error((err as Error).message ?? 'Could not re-issue the invoice');
    } finally {
      setBusy(null);
    }
  }

  async function decline(r: AdminGstRequest) {
    const reason = await promptDialog({
      title: 'Decline the request',
      message: 'The customer sees this, by email and in the app.',
      label: 'Why',
      placeholder: 'e.g. The GSTIN is not active on the GST portal. Please check it and ask again.',
      confirmLabel: 'Decline',
      multiline: true,
      required: true,
    });
    if (!reason || reason.trim().length < 5) return;
    setBusy(r.id);
    try {
      await gstService.decline(r.id, reason.trim());
      showToast.success('Request declined');
      await refresh();
    } catch (err) {
      showToast.error((err as Error).message ?? 'Could not decline the request');
    } finally {
      setBusy(null);
    }
  }

  const columns: DataTableColumn<AdminGstRequest>[] = [
    {
      id: 'asked',
      header: 'Asked',
      value: (r) => r.createdAt,
      exportValue: (r) => istDay(r.createdAt),
      cell: (r) => (
        <div className="text-xs whitespace-nowrap text-[var(--text-secondary)]">
          {istDay(r.createdAt)}
          {r.requestedBy && <p className="text-[var(--text-muted)]">by {r.requestedBy.name}</p>}
        </div>
      ),
      headerClassName: 'pr-4 pb-2',
      cellClassName: 'py-3 pr-4',
    },
    {
      id: 'invoice',
      header: 'Invoice',
      value: (r) => r.invoice.invoiceNumber,
      cell: (r) => (
        <div>
          <p className="font-mono text-sm font-medium text-[var(--text)]">
            {r.invoice.invoiceNumber}
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            {istDay(r.invoice.issuedAt)} · {inr(r.invoice.totalPaise)}
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            Now:{' '}
            {r.invoice.buyerGstin
              ? `GSTIN ${r.invoice.buyerGstin}`
              : `no GSTIN, ${gstStateName(r.invoice.placeOfSupply) ?? r.invoice.placeOfSupply}`}
          </p>
        </div>
      ),
      headerClassName: 'pr-4 pb-2',
      cellClassName: 'py-3 pr-4',
    },
    {
      id: 'account',
      header: 'Account',
      value: (r) => r.account.companyName ?? r.account.name,
      exportValue: (r) => `${r.account.companyName ?? r.account.name} <${r.account.email}>`,
      cell: (r) => (
        <div className="min-w-0">
          <p className="text-sm font-medium text-[var(--text)]">
            {r.account.companyName ?? r.account.name}
          </p>
          <p className="truncate text-xs text-[var(--text-muted)]">{r.account.email}</p>
        </div>
      ),
      headerClassName: 'pr-4 pb-2',
      cellClassName: 'py-3 pr-4',
    },
    {
      id: 'asked-for',
      header: 'GST details asked for',
      value: (r) => r.gstin,
      exportValue: (r) => `${r.legalName} ${r.gstin}`,
      cell: (r) => (
        <div className="min-w-0 text-xs">
          <p className="text-sm text-[var(--text)]">{r.legalName}</p>
          <p className="font-mono text-[var(--text-secondary)]">
            {r.gstin} {/* Active, and registered to this name? (the portal's taxpayer search) */}
            <a
              href={GST_PORTAL_SEARCH}
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary font-sans hover:underline"
            >
              Check on the GST portal
            </a>
          </p>
          {r.address && (
            <p className="text-[var(--text-muted)]">
              {r.address.line1}
              {r.address.line2 ? `, ${r.address.line2}` : ''}, {r.address.city},{' '}
              {r.address.stateName} {r.address.pincode}
            </p>
          )}
          <p className="text-[var(--text-muted)]">
            Tax:{' '}
            {r.taxRegion === 'IN_INTRA_STATE'
              ? 'CGST + SGST'
              : `IGST (${gstStateName(r.stateCode) ?? r.stateCode})`}
          </p>
          {r.note && <p className="mt-1 text-[var(--text-secondary)]">“{r.note}”</p>}
        </div>
      ),
      headerClassName: 'pr-4 pb-2',
      cellClassName: 'py-3 pr-4',
    },
    {
      id: 'status',
      header: 'Status',
      value: (r) => r.status,
      exportValue: (r) => STATUS_LABELS[r.status],
      cell: (r) => (
        <div className="space-y-1 text-xs">
          <Badge variant={STATUS_VARIANTS[r.status]} size="sm">
            {STATUS_LABELS[r.status]}
          </Badge>
          {r.status === 'DONE' && r.newInvoice && (
            <p className="text-[var(--text-secondary)]">
              New <span className="font-mono">{r.newInvoice.invoiceNumber}</span>
              {r.creditNote && (
                <>
                  , credit note <span className="font-mono">{r.creditNote.invoiceNumber}</span>
                </>
              )}
            </p>
          )}
          {r.status === 'DECLINED' && r.declineReason && (
            <p className="text-[var(--text-secondary)]">{r.declineReason}</p>
          )}
          {r.resolvedBy && (
            <p className="text-[var(--text-muted)]">
              {r.resolvedBy.name}, {istDay(r.resolvedAt)}
            </p>
          )}
          {r.eligibility && !r.eligibility.allowed && (
            <p className="text-amber-700">{r.eligibility.reason}</p>
          )}
        </div>
      ),
      headerClassName: 'pr-4 pb-2',
      cellClassName: 'py-3 pr-4',
    },
    {
      id: 'actions',
      header: '',
      exportable: false,
      cell: (r) =>
        r.status === 'PENDING' && canAct ? (
          <div className="flex flex-col items-stretch gap-2">
            <Button
              size="sm"
              variant="primary"
              onClick={() => void approve(r)}
              isLoading={busy === r.id}
              disabled={busy !== null || r.eligibility?.allowed === false}
            >
              <Check className="mr-1 h-4 w-4" /> Re-issue
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void decline(r)}
              disabled={busy !== null}
            >
              <X className="mr-1 h-4 w-4" /> Decline
            </Button>
          </div>
        ) : null,
      headerClassName: 'pb-2',
      cellClassName: 'py-3',
    },
  ];

  return (
    <div className="space-y-4">
      <Card padding="md">
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <label htmlFor="gst-request-status" className="text-xs text-[var(--text-muted)]">
              Status
            </label>
            <Select
              id="gst-request-status"
              value={status}
              onChange={(v) => {
                setStatus(v as StatusFilter);
                setPage(1);
              }}
              options={[
                { value: 'PENDING', label: 'Waiting' },
                { value: 'DONE', label: 'Re-issued' },
                { value: 'DECLINED', label: 'Declined' },
                { value: 'ALL', label: 'All' },
              ]}
              clearable={false}
              className="mt-1 w-44"
            />
          </div>
          <p className="max-w-xl text-xs text-[var(--text-muted)]">
            Re-issuing cancels the invoice with a credit note and issues a new one for the same
            amount with the customer&apos;s GSTIN; the tax moves to IGST for a GSTIN outside our
            state. Check the GSTIN on the GST portal before you do.
          </p>
        </div>
      </Card>

      {isLoading && (
        <Card padding="lg" className="flex justify-center">
          <Spinner />
        </Card>
      )}
      {isError && (
        <Card padding="lg">
          <p className="text-error text-sm">
            {(error as Error)?.message ?? 'Could not load the requests'}
          </p>
        </Card>
      )}
      {data && (
        <Card padding="lg">
          {data.items.length === 0 ? (
            <EmptyState
              icon={Inbox}
              title="No requests here"
              description="When a customer asks for an invoice with their GSTIN, it shows here."
            />
          ) : (
            <>
              <DataTable
                id="sa-gst-requests"
                data={data.items}
                columns={columns}
                rowKey={(r) => r.id}
                exportCsv="gst-invoice-requests"
                headRowClassName="border-b border-[var(--border)] text-left text-xs tracking-wider text-[var(--text-muted)] uppercase"
                rowClassName="border-b border-[var(--border)] align-top"
              />
              {data.total > limit && (
                <Pagination
                  currentPage={page}
                  totalPages={data.totalPages}
                  onPageChange={setPage}
                  totalItems={data.total}
                  pageSize={limit}
                  className="pt-4"
                />
              )}
            </>
          )}
        </Card>
      )}
    </div>
  );
}
