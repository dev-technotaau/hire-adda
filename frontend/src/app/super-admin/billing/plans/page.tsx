'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Plus, Eye, Archive, CheckCircle2, Tag } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import PageHeader from '@/components/layout/PageHeader';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/Spinner';
import Tooltip from '@/components/ui/Tooltip';
import MetricCard from '@/components/super-admin/billing/MetricCard';
import { superAdminBillingService } from '@/services/super-admin-billing.service';
import { confirmDialog } from '@/components/ui/dialog-service';
import { showToast } from '@/components/ui/Toast';
import { formatPaise, type AdminPlan } from '@/types/billing';
import { priceFor, termOptions } from '@/lib/plan-terms';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';

// Admins reach this page when granted 'billing.plans.view'. The role gate must admit
// ADMIN or DashboardLayout redirects them to '/' before the permission
// gate ever runs.
const ROLE = ['ADMIN', 'SUPER_ADMIN'];

const STATUS_TONE: Record<string, string> = {
  DRAFT: 'bg-[var(--bg-secondary)] text-[var(--text-muted)]',
  ACTIVE: 'bg-green-100 text-green-900',
  ARCHIVED: 'bg-red-100 text-red-900',
  HIDDEN: 'bg-yellow-100 text-yellow-900',
};

export default function SuperAdminPlans() {
  const [items, setItems] = useState<AdminPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await superAdminBillingService.listPlansAdmin({ includeArchived: true });
      setItems(res);
    } catch (err) {
      setError((err as Error).message ?? 'Failed to load plans');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function publish(id: string) {
    if (
      !(await confirmDialog({
        title: 'Publish plan',
        message: 'Publish this plan to public catalog?',
        confirmLabel: 'Publish',
        variant: 'warning',
      }))
    )
      return;
    try {
      await superAdminBillingService.publishPlanAdmin(id);
      await load();
    } catch (err) {
      showToast.error((err as Error).message ?? 'Publish failed');
    }
  }

  async function archive(id: string) {
    if (
      !(await confirmDialog({
        title: 'Archive plan',
        message: 'Archive this plan? It will be removed from public catalog.',
        confirmLabel: 'Archive',
        variant: 'danger',
      }))
    )
      return;
    try {
      await superAdminBillingService.archivePlanAdmin(id);
      await load();
    } catch (err) {
      showToast.error((err as Error).message ?? 'Archive failed');
    }
  }

  const columns: DataTableColumn<AdminPlan>[] = [
    {
      id: 'code',
      header: 'Code',
      value: (p) => p.code,
      headerClassName: 'py-2',
      cellClassName: 'py-2.5 font-mono text-xs',
      cell: (p) => p.code,
    },
    {
      id: 'name',
      header: 'Name',
      value: (p) => p.name,
      headerClassName: 'py-2',
      cellClassName: 'py-2.5 font-medium',
      cell: (p) => (
        <Link
          href={`/super-admin/billing/plans/${p.id}`}
          className="text-[var(--text)] hover:text-blue-600 hover:underline"
        >
          {p.name}
        </Link>
      ),
    },
    {
      id: 'category',
      header: 'Category',
      type: 'enum',
      filter: true,
      value: (p) => p.category.replace(/_/g, ' ').toLowerCase(),
      headerClassName: 'py-2',
      cellClassName: 'py-2.5 text-xs text-[var(--text-muted)]',
      cell: (p) => p.category.replace(/_/g, ' ').toLowerCase(),
    },
    {
      id: 'cycle',
      header: 'Cycle',
      type: 'enum',
      filter: true,
      value: (p) => p.billingCycle.toLowerCase(),
      headerClassName: 'py-2',
      cellClassName: 'py-2.5 text-xs',
      cell: (p) => p.billingCycle.toLowerCase(),
    },
    {
      id: 'price',
      header: 'Price',
      type: 'number',
      filter: true,
      // A quoted plan has no list price: it sorts last
      value: (p) => (p.requiresQuote ? null : p.basePricePaise / 100),
      exportValue: (p) => (p.requiresQuote ? 'Custom' : p.basePricePaise / 100),
      headerClassName: 'py-2 text-right',
      cellClassName: 'py-2.5 text-right font-semibold',
      cell: (p) =>
        p.requiresQuote ? (
          'Custom'
        ) : (
          <>
            {formatPaise(p.basePricePaise, p.currency)}
            {termOptions(p)
              .slice(1)
              .map((o) => (
                <span
                  key={o.months}
                  className="block text-xs font-normal whitespace-nowrap text-[var(--text-muted)]"
                >
                  {priceFor(o, p.currency)}
                </span>
              ))}
          </>
        ),
    },
    {
      id: 'validity',
      header: 'Validity',
      type: 'number',
      value: (p) => p.validityDays,
      headerClassName: 'py-2',
      cellClassName: 'py-2.5 text-xs',
      cell: (p) => `${p.validityDays ?? '—'} days`,
    },
    {
      id: 'status',
      header: 'Status',
      type: 'enum',
      filter: true,
      value: (p) => p.status.toLowerCase(),
      headerClassName: 'py-2',
      cellClassName: 'py-2.5',
      cell: (p) => (
        <span
          className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_TONE[p.status]}`}
        >
          {p.status.toLowerCase()}
        </span>
      ),
    },
    {
      id: 'public',
      header: 'Public',
      type: 'boolean',
      filter: true,
      value: (p) => p.isPublic,
      headerClassName: 'py-2',
      cellClassName: 'py-2.5',
      cell: (p) =>
        p.isPublic ? (
          <CheckCircle2 className="h-4 w-4 text-green-600" />
        ) : (
          <span className="text-xs text-[var(--text-muted)]">private</span>
        ),
    },
    {
      id: 'actions',
      header: 'Actions',
      pin: 'end',
      headerClassName: 'py-2',
      cellClassName: 'py-2.5',
      cell: (p) => (
        <div className="flex gap-1">
          <Tooltip content="Edit">
            <Link
              href={`/super-admin/billing/plans/${p.id}/edit`}
              className="text-primary text-xs hover:underline"
              aria-label="Edit"
            >
              <Eye className="h-4 w-4" />
            </Link>
          </Tooltip>
          {p.status === 'DRAFT' && (
            <Tooltip content="Publish">
              <button
                type="button"
                onClick={() => void publish(p.id)}
                className="text-xs text-green-700 hover:underline"
                aria-label="Publish"
              >
                <CheckCircle2 className="h-4 w-4" />
              </button>
            </Tooltip>
          )}
          {p.status !== 'ARCHIVED' && (
            <Tooltip content="Archive">
              <button
                type="button"
                onClick={() => void archive(p.id)}
                className="text-xs text-red-700 hover:underline"
                aria-label="Archive"
              >
                <Archive className="h-4 w-4" />
              </button>
            </Tooltip>
          )}
        </div>
      ),
    },
  ];

  return (
    <DashboardLayout requiredRole={ROLE} requiredPermission="billing.plans.view">
      <div className="space-y-6">
        <PageHeader
          variant="admin"
          icon={Tag}
          title="Plan catalog"
          description={
            "The plan catalogue: each plan's category, price, billing cycle and validity, and whether it's public."
          }
          actions={
            <Link href="/super-admin/billing/plans/new">
              <Button variant="primary">
                <Plus className="mr-2 h-4 w-4" /> Create plan
              </Button>
            </Link>
          }
        />

        {/* Counted from every plan (archived ones too), not one page */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            label="Plans"
            value={items.length}
            subtitle={`${items.filter((p) => p.isPublic).length} public`}
          />
          <MetricCard
            label="Active"
            value={items.filter((p) => p.status === 'ACTIVE').length}
            subtitle="On sale"
            intent="positive"
          />
          <MetricCard
            label="Drafts"
            value={items.filter((p) => p.status === 'DRAFT').length}
            subtitle="Not published yet"
            intent={items.some((p) => p.status === 'DRAFT') ? 'warning' : 'default'}
          />
          <MetricCard
            label="Archived"
            value={items.filter((p) => p.status === 'ARCHIVED').length}
            subtitle="Off the catalogue"
          />
        </div>

        <Card padding="md">
          <DataTable
            id="sa-billing-plans"
            data={items}
            columns={columns}
            rowKey={(p) => p.id}
            exportCsv="plans"
            searchPlaceholder="Search code or name…"
            headClassName="border-b border-[var(--border)] text-left text-xs text-[var(--text-muted)] uppercase"
            rowClassName="border-b border-[var(--border)] last:border-0 hover:bg-[var(--bg-secondary)]"
            bodyState={
              loading ? (
                <div className="py-12 text-center">
                  <Spinner />
                </div>
              ) : error ? (
                <div className="text-error py-8 text-center text-sm" role="alert">
                  {error}
                </div>
              ) : null
            }
            emptyText={
              <>
                No plans yet. Run <code>npm run db:seed:plans</code> or click Create plan.
              </>
            }
          />
        </Card>
      </div>
    </DashboardLayout>
  );
}
