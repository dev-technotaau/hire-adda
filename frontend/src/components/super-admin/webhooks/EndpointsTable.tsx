'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Power, PowerOff, Search } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import Pagination from '@/components/ui/Pagination';
import Select from '@/components/ui/Select';
import { showToast } from '@/components/ui/Toast';
import {
  DataTable,
  STANDARD_TABLE,
  standardColumns,
  type DataTableColumn,
  type ServerSort,
} from '@/components/ui/data-table';
import { STATE_LABEL, errorText, stateOf } from '@/components/integrations/shared';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';
import { usePermissions } from '@/hooks/use-permissions';
import { formatRelativeDate } from '@/lib/utils';
import { superAdminWebhooksService as svc } from '@/services/super-admin-webhooks.service';
import type { AdminWebhookRow } from '@/types/webhook';
import DisableDialog from './DisableDialog';
import Tooltip from '@/components/ui/Tooltip';

/**
 * Every company's webhook URLs (Super Admin → Webhooks), 11 Nov 2026: how
 * each is doing, filtered by state and searched by URL or company; switch
 * one off (with a reason the company sees) or back on.
 */

const STATE_OPTIONS = [
  { value: '', label: 'Every state' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'FAILING', label: 'Failing' },
  { value: 'OFF', label: 'Switched off by the company' },
  { value: 'AUTO_DISABLED', label: 'Switched off: kept failing' },
  { value: 'STAFF_DISABLED', label: 'Switched off by Hire Adda' },
];

export default function EndpointsTable() {
  const qc = useQueryClient();
  const router = useRouter();
  const { can } = usePermissions();
  const canManage = can(PERM.INTEGRATIONS_MANAGE);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [qInput, setQInput] = useState('');
  const [q, setQ] = useState('');
  const [state, setState] = useState('');
  const [sort, setSort] = useState<ServerSort | null>(null);
  const [disabling, setDisabling] = useState<AdminWebhookRow | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['sa-webhooks', 'endpoints', page, pageSize, q, state, sort],
    queryFn: () =>
      svc.endpoints({
        page,
        limit: pageSize,
        q: q || undefined,
        state: state || undefined,
        ...(sort ? { sortBy: sort.sortBy, sortOrder: sort.sortOrder } : {}),
      }),
    placeholderData: keepPreviousData,
  });
  const rows = query.data?.items ?? [];
  const total = query.data?.total ?? 0;
  const refresh = () => qc.invalidateQueries({ queryKey: ['sa-webhooks'] });

  const enable = async (row: AdminWebhookRow) => {
    setBusy(row.id);
    try {
      await svc.enable(row.id);
      showToast.success('Hire Adda’s switch-off lifted');
      refresh();
    } catch (err) {
      showToast.error(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const columns: DataTableColumn<AdminWebhookRow>[] = [
    {
      id: 'company',
      header: 'Company',
      sortKey: 'company',
      value: (r) => r.company?.name ?? (r.staffEndpoint ? 'Hire Adda (staff)' : '—'),
      cell: (r) =>
        r.company ? (
          <span className="font-medium text-[var(--text)]">{r.company.name}</span>
        ) : (
          <Badge variant="info" size="sm">
            {r.staffEndpoint ? 'Staff endpoint' : 'No company'}
          </Badge>
        ),
    },
    {
      id: 'url',
      header: 'URL',
      sortKey: 'url',
      value: (r) => r.url,
      cell: (r) => (
        <Tooltip content={r.url}>
          <Link
            href={ROUTES.SUPER_ADMIN.WEBHOOK(r.id)}
            className="hover:text-primary block max-w-xs truncate font-mono text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            {r.url}
          </Link>
        </Tooltip>
      ),
    },
    {
      id: 'state',
      header: 'State',
      value: (r) => stateOf(r),
      cell: (r) => {
        const s = STATE_LABEL[stateOf(r)];
        return (
          <Badge variant={s.tone} size="sm">
            {s.label}
          </Badge>
        );
      },
    },
    {
      id: 'events',
      header: 'Events',
      type: 'number',
      value: (r) => r.events.length,
      cell: (r) => (
        <Tooltip content={r.events.join(', ')} inline>
          <span>{r.events.length}</span>
        </Tooltip>
      ),
    },
    {
      id: 'failureCount',
      header: 'Failures in a row',
      sortKey: 'failureCount',
      type: 'number',
      value: (r) => r.failureCount,
      cell: (r) =>
        r.failureCount > 0 ? (
          <Tooltip content={r.lastError ?? ''} inline>
            <span className="text-[var(--error)]">{r.failureCount}</span>
          </Tooltip>
        ) : (
          '0'
        ),
    },
    {
      id: 'last24h',
      header: 'Last 24 h',
      exportValue: (r) =>
        `${r.last24h.succeeded} delivered, ${r.last24h.failed} failed, ${r.last24h.waiting} waiting`,
      cell: (r) => (
        <span className="text-xs whitespace-nowrap">
          <span className="text-[var(--success)]">{r.last24h.succeeded} ok</span>
          {' · '}
          <span className={r.last24h.failed ? 'text-[var(--error)]' : ''}>
            {r.last24h.failed} failed
          </span>
          {r.last24h.waiting > 0 && ` · ${r.last24h.waiting} waiting`}
        </span>
      ),
    },
    {
      id: 'lastSuccessAt',
      header: 'Last delivered',
      sortKey: 'lastSuccessAt',
      type: 'date',
      value: (r) => (r.lastSuccessAt ? new Date(r.lastSuccessAt) : null),
      cell: (r) => (r.lastSuccessAt ? formatRelativeDate(r.lastSuccessAt) : '—'),
    },
    {
      id: 'lastFailureAt',
      header: 'Last failure',
      sortKey: 'lastFailureAt',
      type: 'date',
      value: (r) => (r.lastFailureAt ? new Date(r.lastFailureAt) : null),
      cell: (r) => (r.lastFailureAt ? formatRelativeDate(r.lastFailureAt) : '—'),
      defaultHidden: true,
    },
    {
      id: 'createdAt',
      header: 'Added',
      sortKey: 'createdAt',
      type: 'date',
      value: (r) => new Date(r.createdAt),
      cell: (r) => (
        <span className="text-xs">
          {formatRelativeDate(r.createdAt)}
          {r.createdBy?.name && (
            <span className="block text-[var(--text-muted)]">
              {/* A company URL sends as whoever last set its address or events */}
              {r.staffEndpoint ? 'by' : 'sends as'} {r.createdBy.name}
            </span>
          )}
        </span>
      ),
    },
    {
      id: 'actions',
      header: '',
      pin: 'end',
      exportable: false,
      cell: (r) => (
        <span className="flex justify-end gap-1">
          <Button
            variant="ghost"
            size="sm"
            tooltip="Open"
            onClick={(e) => {
              e.stopPropagation();
              router.push(ROUTES.SUPER_ADMIN.WEBHOOK(r.id));
            }}
          >
            <Eye className="h-4 w-4" />
          </Button>
          {canManage &&
            (r.staffDisabledAt ? (
              <Button
                variant="ghost"
                size="sm"
                tooltip="Lift Hire Adda’s switch-off"
                isLoading={busy === r.id}
                onClick={(e) => {
                  e.stopPropagation();
                  void enable(r);
                }}
              >
                <Power className="h-4 w-4 text-[var(--success)]" />
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                tooltip="Switch off"
                onClick={(e) => {
                  e.stopPropagation();
                  setDisabling(r);
                }}
              >
                <PowerOff className="h-4 w-4 text-[var(--error)]" />
              </Button>
            ))}
        </span>
      ),
    },
  ];

  return (
    <Card padding="sm">
      <div className="mb-3 flex flex-wrap items-end gap-3 p-2">
        <form
          className="flex w-full max-w-md items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setQ(qInput.trim());
            setPage(1);
          }}
        >
          <Input
            type="search"
            label="Search"
            placeholder="URL, description or company"
            value={qInput}
            onChange={(e) => setQInput(e.target.value)}
            // The search applies on Search: clearing applies at once
            onClear={() => {
              setQ('');
              setPage(1);
            }}
            leftIcon={<Search className="h-4 w-4" />}
          />
          <Button type="submit" variant="outline">
            Search
          </Button>
        </form>
        <div className="w-full sm:w-64">
          <Select
            label="State"
            options={STATE_OPTIONS}
            value={state}
            onChange={(v) => {
              setState(v);
              setPage(1);
            }}
            clearable={false}
          />
        </div>
      </div>
      <DataTable<AdminWebhookRow>
        id="sa-webhook-endpoints"
        mode="server"
        data={rows}
        columns={standardColumns(columns)}
        rowKey={(r) => r.id}
        {...STANDARD_TABLE}
        onRowClick={(r) => router.push(ROUTES.SUPER_ADMIN.WEBHOOK(r.id))}
        serverSort={{
          value: sort,
          onChange: (next) => {
            setSort(next);
            setPage(1);
          },
        }}
        exportCsv="webhook-urls"
        renderBodyState={(colSpan) =>
          query.isLoading ? (
            <tr>
              <td colSpan={colSpan} className="px-4 py-10 text-center text-[var(--text-muted)]">
                Loading…
              </td>
            </tr>
          ) : query.isError ? (
            <tr>
              <td colSpan={colSpan} className="px-4 py-10 text-center text-[var(--error)]">
                The webhook URLs couldn’t be loaded.
              </td>
            </tr>
          ) : rows.length === 0 ? (
            <tr>
              <td colSpan={colSpan} className="px-4 py-10 text-center text-[var(--text-muted)]">
                {q || state ? 'No webhook URLs match.' : 'No company has added a webhook URL yet.'}
              </td>
            </tr>
          ) : null
        }
      />
      <Pagination
        currentPage={page}
        totalPages={Math.max(1, Math.ceil(total / pageSize))}
        onPageChange={setPage}
        totalItems={total}
        pageSize={pageSize}
        onPageSizeChange={(s) => {
          setPageSize(s);
          setPage(1);
        }}
        className="mt-3"
      />
      {disabling && (
        <DisableDialog
          key={disabling.id}
          url={disabling.url}
          isOpen
          onClose={() => setDisabling(null)}
          isLoading={busy === disabling.id}
          onConfirm={async (reason) => {
            setBusy(disabling.id);
            try {
              await svc.disable(disabling.id, reason);
              showToast.success('Switched off; the company was told');
              setDisabling(null);
              refresh();
            } catch (err) {
              showToast.error(errorText(err));
            } finally {
              setBusy(null);
            }
          }}
        />
      )}
    </Card>
  );
}
