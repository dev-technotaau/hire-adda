'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Shield,
  AlertTriangle,
  CheckCircle2,
  Settings,
  ShieldAlert,
  ExternalLink,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import PageHeader from '@/components/layout/PageHeader';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/Spinner';
import Select from '@/components/ui/Select';
import BillingNav from '@/components/super-admin/billing/BillingNav';
import AdminFilterBar from '@/components/super-admin/billing/AdminFilterBar';
import EmptyState from '@/components/super-admin/billing/EmptyState';
import MetricCard from '@/components/super-admin/billing/MetricCard';
import Pagination from '@/components/super-admin/billing/Pagination';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import {
  superAdminBillingService,
  type AdminFraudFlag,
  type AdminFraudRule,
  type FraudSeverity,
  type FraudAction,
  type FraudSignal,
} from '@/services/super-admin-billing.service';
import { showToast } from '@/components/ui/Toast';
import { useUrlNumber, useUrlPageSize, useUrlParam } from '@/hooks/use-url-state';
import { formatPaise } from '@/types/billing';

// Admins reach this page when granted 'billing.fraud.view'. The role gate must admit
// ADMIN or DashboardLayout redirects them to '/' before the permission
// gate ever runs.
const ROLE = ['ADMIN', 'SUPER_ADMIN'];

const SEVERITY_TONE: Record<FraudSeverity, string> = {
  LOW: 'bg-blue-100 text-blue-900',
  MEDIUM: 'bg-yellow-100 text-yellow-900',
  HIGH: 'bg-orange-100 text-orange-900',
  CRITICAL: 'bg-red-100 text-red-900',
};

const ACTIONS: FraudAction[] = ['NONE', 'REVIEW', 'BLOCK', 'REFUND_AND_BLOCK'];
const SEVERITIES: FraudSeverity[] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
const SIGNALS: FraudSignal[] = [
  'MULTI_ACCOUNT_SAME_CARD',
  'VELOCITY_BURST',
  'GEO_MISMATCH',
  'EMAIL_DOMAIN_DISPOSABLE',
  'IP_BLACKLIST',
  'BIN_BLACKLIST',
  'CHARGEBACK_RATE',
  'MANUAL',
];

/** MULTI_ACCOUNT_SAME_CARD → "multi account same card" */
const words = (s: string) => s.replace(/_/g, ' ').toLowerCase();

const ACTION_TONE = (action: FraudAction) =>
  action === 'BLOCK' || action === 'REFUND_AND_BLOCK'
    ? 'bg-red-100 text-red-900'
    : action === 'REVIEW'
      ? 'bg-yellow-100 text-yellow-900'
      : 'bg-[var(--bg-secondary)] text-[var(--text-muted)]';

export default function SuperAdminFraud() {
  const [tab, setTab] = useUrlParam<'flags' | 'rules'>('tab', 'flags', ['flags', 'rules']);

  return (
    <DashboardLayout requiredRole={ROLE} requiredPermission="billing.fraud.view">
      <div className="space-y-6">
        <BillingNav active="fraud" />
        <PageHeader
          variant="admin"
          icon={ShieldAlert}
          title="Fraud detection"
          description={'Review flagged events + tune rules'}
          actions={
            <div className="flex gap-2">
              <Button
                variant={tab === 'flags' ? 'primary' : 'outline'}
                size="sm"
                onClick={() => setTab('flags')}
              >
                <Shield className="mr-2 h-4 w-4" /> Flags
              </Button>
              <Button
                variant={tab === 'rules' ? 'primary' : 'outline'}
                size="sm"
                onClick={() => setTab('rules')}
              >
                <Settings className="mr-2 h-4 w-4" /> Rules
              </Button>
            </div>
          }
        />

        {tab === 'flags' ? <FlagsPanel /> : <RulesPanel />}
      </div>
    </DashboardLayout>
  );
}

function FlagsPanel() {
  const [items, setItems] = useState<AdminFraudFlag[]>([]);
  const [error, setError] = useState<string | null>(null);
  // The filters and page live in the address (?show=all, ?severity=, ?page= …),
  // so a reload or coming back keeps them
  const [reviewedFilter, setReviewedFilter] = useUrlParam<'all' | 'unreviewed'>(
    'show',
    'unreviewed',
    ['all', 'unreviewed'],
  );
  const [severity, setSeverity] = useUrlParam<FraudSeverity | ''>('severity', '', [
    '',
    ...SEVERITIES,
  ]);
  const [action, setAction] = useUrlParam<FraudAction | ''>('action', '', ['', ...ACTIONS]);
  const [signal, setSignal] = useUrlParam<FraudSignal | ''>('signal', '', ['', ...SIGNALS]);
  const [page, setPage] = useUrlNumber('page', 1);
  const [limit, setLimit] = useUrlPageSize('size', 20);
  const [total, setTotal] = useState(0);
  // Bumped after a review, so the list loads again
  const [reload, setReload] = useState(0);
  // Loading until the list for THESE filters and page arrives; the last list
  // stays on screen meanwhile
  const request = JSON.stringify([reviewedFilter, severity, action, signal, page, limit, reload]);
  const [loaded, setLoaded] = useState<string | null>(null);
  const loading = loaded !== request;

  useEffect(() => {
    let active = true;
    superAdminBillingService
      .listFraudFlags({
        reviewed: reviewedFilter === 'unreviewed' ? false : undefined,
        severity: severity || undefined,
        action: action || undefined,
        signal: signal || undefined,
        limit,
        page,
      })
      .then((res) => {
        if (!active) return;
        setItems(res.items);
        setTotal(res.total ?? 0);
        setError(null);
      })
      .catch((err) => {
        if (active) setError((err as Error).message ?? 'Failed to load flags');
      })
      .finally(() => {
        if (active) setLoaded(request);
      });
    return () => {
      active = false;
    };
  }, [request, reviewedFilter, severity, action, signal, page, limit]);

  async function review(flag: AdminFraudFlag, newAction?: FraudAction) {
    try {
      await superAdminBillingService.reviewFraudFlag(flag.id, {
        newAction,
        notes: 'Reviewed via super-admin panel',
      });
      setReload((n) => n + 1);
    } catch (err) {
      showToast.error((err as Error).message ?? 'Review failed');
    }
  }

  const unreviewed = items.filter((f) => !f.reviewedAt).length;
  const severe = items.filter((f) => f.severity === 'HIGH' || f.severity === 'CRITICAL').length;
  const blocking = items.filter(
    (f) => f.action === 'BLOCK' || f.action === 'REFUND_AND_BLOCK',
  ).length;
  const narrowed = Boolean(severity || action || signal);

  const th = 'py-2.5 pr-3';
  const columns: DataTableColumn<AdminFraudFlag>[] = [
    {
      id: 'signal',
      header: 'Signal',
      value: (f) => words(f.signal),
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3',
      cell: (f) => (
        <div className="flex min-w-[14rem] items-start gap-3">
          <div
            className={`flex h-8 w-8 flex-none items-center justify-center rounded-lg ${SEVERITY_TONE[f.severity]}`}
          >
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <Link
              href={`/super-admin/billing/fraud/${f.id}`}
              className="font-semibold text-[var(--text)] hover:text-blue-600 hover:underline"
            >
              {words(f.signal)}
            </Link>
            {f.notes && <p className="mt-0.5 text-sm text-[var(--text)]">{f.notes}</p>}
          </div>
        </div>
      ),
    },
    {
      id: 'severity',
      header: 'Severity',
      type: 'enum',
      value: (f) => f.severity.toLowerCase(),
      headerClassName: th,
      cellClassName: th,
      cell: (f) => (
        <span
          className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${SEVERITY_TONE[f.severity]}`}
        >
          {f.severity.toLowerCase()}
        </span>
      ),
    },
    {
      id: 'user',
      header: 'User',
      value: (f) => f.user?.email ?? f.userId,
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3 text-xs',
      cell: (f) =>
        f.userId ? (
          <Link
            href={`/super-admin/billing/users/${f.userId}`}
            className="break-all text-[var(--text-secondary)] hover:text-blue-600 hover:underline"
          >
            {f.user?.email ?? f.userId}
          </Link>
        ) : (
          <span className="text-[var(--text-muted)]">unknown user</span>
        ),
    },
    {
      id: 'payment',
      header: 'Payment',
      value: (f) => f.payment?.razorpayPaymentId,
      exportValue: (f) =>
        f.payment
          ? `${f.payment.razorpayPaymentId} ${(f.payment.amountPaise / 100).toFixed(2)}`
          : null,
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3 text-xs',
      cell: (f) =>
        f.payment ? (
          <div>
            {f.paymentId ? (
              <Link
                href={`/super-admin/billing/transactions/${f.paymentId}`}
                className="font-mono text-[var(--text-secondary)] hover:text-blue-600 hover:underline"
              >
                {f.payment.razorpayPaymentId}
              </Link>
            ) : (
              <span className="font-mono">{f.payment.razorpayPaymentId}</span>
            )}
            <p className="text-[var(--text-muted)]">{formatPaise(f.payment.amountPaise)}</p>
          </div>
        ) : (
          <span className="text-[var(--text-muted)]">—</span>
        ),
    },
    {
      id: 'action',
      header: 'Action',
      type: 'enum',
      value: (f) => words(f.action),
      headerClassName: th,
      cellClassName: th,
      cell: (f) => (
        <span
          className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${ACTION_TONE(f.action)}`}
        >
          {words(f.action)}
        </span>
      ),
    },
    {
      id: 'reviewed',
      header: 'Reviewed',
      type: 'date',
      value: (f) => f.reviewedAt,
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3 text-xs whitespace-nowrap',
      cell: (f) =>
        f.reviewedAt ? (
          <span className="inline-flex items-center gap-1 text-green-700">
            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
            {new Date(f.reviewedAt).toLocaleString('en-IN')}
          </span>
        ) : (
          <span className="text-[var(--text-muted)]">Not yet</span>
        ),
    },
    {
      id: 'created',
      header: 'Raised',
      type: 'date',
      value: (f) => f.createdAt,
      headerClassName: th,
      cellClassName: 'py-2.5 pr-3 text-xs whitespace-nowrap text-[var(--text-muted)]',
      cell: (f) => new Date(f.createdAt).toLocaleString('en-IN'),
    },
    {
      id: 'review',
      header: '',
      label: 'Review',
      pin: 'end',
      headerClassName: th,
      cellClassName: th,
      cell: (f) => (
        <div className="flex items-center gap-3 whitespace-nowrap">
          {!f.reviewedAt && (
            <>
              <button
                onClick={() => void review(f, 'NONE')}
                className="text-xs text-green-700 hover:underline"
                type="button"
              >
                Clear
              </button>
              <button
                onClick={() => void review(f, 'BLOCK')}
                className="text-xs text-red-700 hover:underline"
                type="button"
              >
                Block
              </button>
            </>
          )}
          <Link
            href={`/super-admin/billing/fraud/${f.id}`}
            className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline"
          >
            View <ExternalLink size={12} aria-hidden="true" />
          </Link>
        </div>
      ),
    },
  ];

  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Flags"
          value={total.toLocaleString('en-IN')}
          subtitle={reviewedFilter === 'unreviewed' ? 'Waiting on review' : 'All flags'}
        />
        <MetricCard
          label="Unreviewed (this page)"
          value={unreviewed}
          subtitle="Nobody has decided yet"
          intent={unreviewed > 0 ? 'warning' : 'default'}
        />
        <MetricCard
          label="High or critical (this page)"
          value={severe}
          subtitle="Look at these first"
          intent={severe > 0 ? 'negative' : 'default'}
        />
        <MetricCard label="Blocking (this page)" value={blocking} subtitle="New orders denied" />
      </div>

      <Card padding="md">
        <AdminFilterBar
          filters={[
            {
              key: 'show',
              label: 'Show',
              value: reviewedFilter,
              options: [
                { value: 'unreviewed', label: 'Unreviewed only' },
                { value: 'all', label: 'All flags' },
              ],
              onChange: (v) => {
                setReviewedFilter(v as 'all' | 'unreviewed');
                setPage(1);
              },
            },
            {
              key: 'severity',
              label: 'Severity',
              value: severity,
              options: [
                { value: '', label: 'All severities' },
                ...SEVERITIES.map((s) => ({ value: s, label: s.toLowerCase() })),
              ],
              onChange: (v) => {
                setSeverity(v as FraudSeverity | '');
                setPage(1);
              },
            },
            {
              key: 'action',
              label: 'Action',
              value: action,
              options: [
                { value: '', label: 'All actions' },
                ...ACTIONS.map((a) => ({ value: a, label: words(a) })),
              ],
              onChange: (v) => {
                setAction(v as FraudAction | '');
                setPage(1);
              },
            },
            {
              key: 'signal',
              label: 'Signal',
              value: signal,
              options: [
                { value: '', label: 'All signals' },
                ...SIGNALS.map((s) => ({ value: s, label: words(s) })),
              ],
              onChange: (v) => {
                setSignal(v as FraudSignal | '');
                setPage(1);
              },
            },
          ]}
        />

        <div className="mt-4">
          <DataTable
            id="sa-billing-fraud-flags"
            mode="server"
            data={items}
            columns={columns}
            rowKey={(f) => f.id}
            exportCsv="fraud-flags"
            tableClassName="w-full min-w-[1000px] text-sm"
            headRowClassName="border-b border-[var(--border)] text-left text-xs tracking-wide text-[var(--text-secondary)] uppercase"
            rowClassName="border-b border-[var(--border)] last:border-0 align-top hover:bg-[var(--bg-secondary)]"
            bodyState={
              loading && loaded === null ? (
                <div className="py-12 text-center">
                  <Spinner />
                </div>
              ) : error ? (
                <div className="text-error py-8 text-center text-sm" role="alert">
                  {error}
                </div>
              ) : !loading && items.length === 0 ? (
                <div className="py-2">
                  <EmptyState
                    icon={reviewedFilter === 'unreviewed' && !narrowed ? CheckCircle2 : ShieldAlert}
                    title={
                      reviewedFilter === 'unreviewed' && !narrowed
                        ? 'No flags waiting on review.'
                        : 'No fraud flags match.'
                    }
                  />
                </div>
              ) : null
            }
          />
        </div>

        {!error && total > 0 ? (
          <div className={loading ? 'mt-3 opacity-60' : 'mt-3'}>
            <Pagination
              page={page}
              pageSize={limit}
              onPageSizeChange={(size) => {
                setLimit(size);
                setPage(1);
              }}
              total={total}
              onChange={(next) => setPage(next)}
            />
          </div>
        ) : null}
      </Card>
    </>
  );
}

function RulesPanel() {
  const [rules, setRules] = useState<AdminFraudRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await superAdminBillingService.listFraudRules();
      setRules(res);
    } catch (err) {
      setError((err as Error).message ?? 'Failed to load rules');
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);

  async function patch(rule: AdminFraudRule, changes: Partial<AdminFraudRule>) {
    try {
      await superAdminBillingService.updateFraudRule(rule.id, changes);
      await load();
    } catch (err) {
      showToast.error((err as Error).message ?? 'Update failed');
    }
  }

  if (loading) {
    return (
      <Card padding="lg" className="flex items-center justify-center">
        <Spinner />
      </Card>
    );
  }
  if (error) {
    return (
      <Card padding="lg">
        <p className="text-error text-sm">{error}</p>
      </Card>
    );
  }
  return (
    <div className="space-y-3">
      {rules.map((r) => (
        <Card key={r.id} padding="md">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="font-semibold text-[var(--text)]">{r.name}</p>
              <p className="text-xs text-[var(--text-muted)]">
                Signal: {r.signal.replace(/_/g, ' ').toLowerCase()} · {r.severity.toLowerCase()} ·
                action {r.action.toLowerCase()}
              </p>
              {r.notes && <p className="mt-1 text-sm text-[var(--text)]">{r.notes}</p>}
            </div>
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1 text-xs">
                <input
                  type="checkbox"
                  checked={r.enabled}
                  onChange={(e) => void patch(r, { enabled: e.target.checked })}
                />
                {r.enabled ? 'enabled' : 'disabled'}
              </label>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
            <div>
              <label className="text-xs text-[var(--text-muted)]">Threshold</label>
              <input
                type="number"
                defaultValue={r.threshold}
                onBlur={(e) => {
                  const v = parseInt(e.target.value, 10);
                  if (!Number.isNaN(v) && v !== r.threshold) void patch(r, { threshold: v });
                }}
                className="mt-1 w-full rounded border border-[var(--border)] px-2 py-1 text-sm"
              />
            </div>
            <div>
              <label className="text-xs text-[var(--text-muted)]">Window (sec)</label>
              <input
                type="number"
                defaultValue={r.windowSeconds}
                onBlur={(e) => {
                  const v = parseInt(e.target.value, 10);
                  if (!Number.isNaN(v) && v !== r.windowSeconds)
                    void patch(r, { windowSeconds: v });
                }}
                className="mt-1 w-full rounded border border-[var(--border)] px-2 py-1 text-sm"
              />
            </div>
            <div>
              <label className="text-xs text-[var(--text-muted)]">Action</label>
              <Select
                value={r.action}
                onChange={(val) => void patch(r, { action: val as FraudAction })}
                options={ACTIONS.map((a) => ({ value: a, label: a.toLowerCase() }))}
                size="sm"
                clearable={false}
                className="mt-1 w-full"
              />
            </div>
            <div>
              <label className="text-xs text-[var(--text-muted)]">Severity</label>
              <Select
                value={r.severity}
                onChange={(val) => void patch(r, { severity: val as FraudSeverity })}
                options={[
                  { value: 'LOW', label: 'low' },
                  { value: 'MEDIUM', label: 'medium' },
                  { value: 'HIGH', label: 'high' },
                  { value: 'CRITICAL', label: 'critical' },
                ]}
                size="sm"
                clearable={false}
                className="mt-1 w-full"
              />
            </div>
          </div>
        </Card>
      ))}
      {rules.length === 0 && (
        <Card padding="lg" className="text-center text-sm text-[var(--text-muted)]">
          No rules yet — run <code>npm run db:seed:plans</code> to seed defaults.
        </Card>
      )}
    </div>
  );
}
