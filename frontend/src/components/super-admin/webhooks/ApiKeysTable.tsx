'use client';

import { useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Search } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Input from '@/components/ui/Input';
import Pagination from '@/components/ui/Pagination';
import Select from '@/components/ui/Select';
import { showToast } from '@/components/ui/Toast';
import {
  DataTable,
  STANDARD_TABLE,
  standardColumns,
  type DataTableColumn,
} from '@/components/ui/data-table';
import { errorText } from '@/components/integrations/shared';
import { PERM } from '@/constants/permissions';
import { usePermissions } from '@/hooks/use-permissions';
import { formatRelativeDate } from '@/lib/utils';
import { superAdminWebhooksService as svc } from '@/services/super-admin-webhooks.service';
import type { AdminApiKeyRow } from '@/types/webhook';

/**
 * Every company's API keys (Super Admin → Webhooks), 11 Nov 2026: who made
 * them, what they read, when and from where they were last used; revoke one.
 * The keys themselves are never shown (only their start).
 */

const STATE_OPTIONS = [
  { value: '', label: 'Every key' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'REVOKED', label: 'Revoked' },
  { value: 'EXPIRED', label: 'Expired' },
];

const TONE = { ACTIVE: 'success', REVOKED: 'neutral', EXPIRED: 'warning' } as const;

export default function ApiKeysTable() {
  const qc = useQueryClient();
  const { can } = usePermissions();
  const canManage = can(PERM.INTEGRATIONS_MANAGE);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [qInput, setQInput] = useState('');
  const [q, setQ] = useState('');
  const [state, setState] = useState('');
  const [revoking, setRevoking] = useState<AdminApiKeyRow | null>(null);

  const query = useQuery({
    queryKey: ['sa-webhooks', 'api-keys', page, pageSize, q, state],
    queryFn: () =>
      svc.apiKeys({ page, limit: pageSize, q: q || undefined, state: state || undefined }),
    placeholderData: keepPreviousData,
  });
  const rows = query.data?.items ?? [];
  const total = query.data?.total ?? 0;

  const columns: DataTableColumn<AdminApiKeyRow>[] = [
    {
      id: 'company',
      header: 'Company',
      value: (k) => k.company.name,
      cell: (k) => <span className="font-medium text-[var(--text)]">{k.company.name}</span>,
    },
    {
      id: 'name',
      header: 'Key',
      value: (k) => `${k.name} ${k.prefix}`,
      cell: (k) => (
        <span>
          {k.name}
          <span className="block font-mono text-xs text-[var(--text-muted)]">{k.prefix}…</span>
        </span>
      ),
    },
    {
      id: 'scopes',
      header: 'Reads',
      value: (k) => k.scopes.join(', '),
      cell: (k) => <span className="text-xs">{k.scopes.join(', ')}</span>,
    },
    {
      id: 'lastUsedAt',
      header: 'Last used',
      type: 'date',
      value: (k) => (k.lastUsedAt ? new Date(k.lastUsedAt) : null),
      cell: (k) =>
        k.lastUsedAt ? (
          <span className="text-xs">
            {formatRelativeDate(k.lastUsedAt)}
            {k.lastUsedIp && (
              <span className="block font-mono text-[var(--text-muted)]">{k.lastUsedIp}</span>
            )}
          </span>
        ) : (
          'Never'
        ),
    },
    {
      id: 'createdAt',
      header: 'Made',
      type: 'date',
      value: (k) => new Date(k.createdAt),
      cell: (k) => <span className="text-xs">{formatRelativeDate(k.createdAt)}</span>,
    },
    {
      id: 'state',
      header: 'State',
      value: (k) => k.state,
      cell: (k) => (
        <Badge variant={TONE[k.state]} size="sm">
          {k.state === 'ACTIVE' ? 'Active' : k.state === 'REVOKED' ? 'Revoked' : 'Expired'}
        </Badge>
      ),
    },
    {
      id: 'actions',
      header: '',
      pin: 'end',
      exportable: false,
      cell: (k) =>
        canManage && k.state === 'ACTIVE' ? (
          <Button variant="ghost" size="sm" tooltip="Revoke" onClick={() => setRevoking(k)}>
            <Ban className="h-4 w-4 text-[var(--error)]" />
          </Button>
        ) : null,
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
            placeholder="Key name, its start or company"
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
        <div className="w-full sm:w-48">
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
      <DataTable<AdminApiKeyRow>
        id="sa-api-keys"
        mode="server"
        data={rows}
        columns={standardColumns(columns)}
        rowKey={(k) => k.id}
        {...STANDARD_TABLE}
        exportCsv="api-keys"
        renderBodyState={(colSpan) =>
          query.isLoading ? (
            <tr>
              <td colSpan={colSpan} className="px-4 py-10 text-center text-[var(--text-muted)]">
                Loading…
              </td>
            </tr>
          ) : rows.length === 0 ? (
            <tr>
              <td colSpan={colSpan} className="px-4 py-10 text-center text-[var(--text-muted)]">
                No API keys.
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
      <ConfirmDialog
        isOpen={!!revoking}
        onClose={() => setRevoking(null)}
        onConfirm={async () => {
          if (!revoking) return;
          try {
            await svc.revokeKey(revoking.id);
            showToast.success('Key revoked: it stops working now');
            qc.invalidateQueries({ queryKey: ['sa-webhooks'] });
          } catch (err) {
            showToast.error(errorText(err));
          } finally {
            setRevoking(null);
          }
        }}
        title="Revoke API key"
        message={`Revoke ${revoking?.company.name ?? ''}’s key “${revoking?.name ?? ''}” (${revoking?.prefix ?? ''}…)? Anything using it stops working at once.`}
        confirmLabel="Revoke"
        variant="danger"
      />
    </Card>
  );
}
