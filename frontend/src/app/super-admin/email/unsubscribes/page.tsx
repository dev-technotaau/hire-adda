'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MailX, Search, RotateCcw, Trash2, Download } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Pagination from '@/components/ui/Pagination';
import { showToast } from '@/components/ui/Toast';
import { superAdminEmailService as svc } from '@/services/super-admin-email.service';
import { handleBulkResult } from '@/lib/email-bulk';
import { useBulkSelect, downloadBlob } from '@/hooks/use-bulk-select';
import {
  useUrlNumber,
  useUrlPageSize,
  useUrlParam,
  useUrlSearch,
  useUrlServerSort,
} from '@/hooks/use-url-state';
import { DataTable, sortParams, type DataTableColumn } from '@/components/ui/data-table';
import {
  BulkBar,
  BulkButton,
  HeaderCheckbox,
  RowCheckbox,
} from '@/components/super-admin/email/bulk-ui';

/** Opt-out methods recorded by the backend. */
const METHOD_OPTIONS = ['link', 'one_click', 'reply_stop', 'manual'] as const;

export default function SuperAdminEmailUnsubscribesPage() {
  const qc = useQueryClient();
  // Search, filter, sort and page live in the address, so a reload or coming
  // back finds the list as it was left
  const [q, setQ] = useUrlSearch('q');
  const [method, setMethod] = useUrlParam<string>('method', '', ['', ...METHOD_OPTIONS]);
  const [page, setPage] = useUrlNumber('page', 1);
  const [limit, setLimit] = useUrlPageSize('size', 50);
  const [sort, setSort] = useUrlServerSort();
  const sel = useBulkSelect();
  const [confirmResubscribe, setConfirmResubscribe] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['email-unsubscribes', q, method, page, limit, sort],
    queryFn: () =>
      svc.listUnsubscribes({
        q: q || undefined,
        method: method || undefined,
        page,
        limit,
        ...sortParams(sort),
      }),
  });

  const rows = data?.data?.items ?? [];
  const total = data?.data?.total ?? 0;
  const totalPages = Math.ceil(total / limit);
  const pageIds = rows.map((r) => r.id);

  const columns: DataTableColumn<(typeof rows)[number]>[] = [
    {
      id: 'select',
      header: (
        <HeaderCheckbox
          checked={sel.allMatching || sel.allOnPage(pageIds)}
          indeterminate={sel.someOnPage(pageIds)}
          onChange={(on) => sel.setPage(pageIds, on)}
          title="Select page"
        />
      ),
      label: 'Select',
      pin: 'start',
      headerClassName: 'px-4 py-2.5',
      cellClassName: 'px-4 py-2.5',
      cell: (r) => <RowCheckbox checked={sel.isSelected(r.id)} onChange={() => sel.toggle(r.id)} />,
    },
    {
      id: 'email',
      header: 'Email',
      sortKey: 'email',
      value: (r) => r.email,
      headerClassName: 'px-4 py-2.5 font-semibold',
      cellClassName: 'px-4 py-2.5 font-medium text-[var(--text)]',
      cell: (r) => r.email,
    },
    {
      id: 'method',
      header: 'Method',
      type: 'enum',
      sortKey: 'method',
      value: (r) => r.method,
      headerClassName: 'px-4 py-2.5 font-semibold',
      cellClassName: 'px-4 py-2.5 text-[var(--text-secondary)]',
      cell: (r) => r.method,
    },
    {
      id: 'campaign',
      header: 'Campaign',
      sortKey: 'campaignId',
      value: (r) => r.campaignId,
      headerClassName: 'px-4 py-2.5 font-semibold',
      cellClassName: 'px-4 py-2.5 text-[var(--text-secondary)]',
      cell: (r) => r.campaignId ?? '—',
    },
    {
      id: 'date',
      header: 'Date',
      type: 'date',
      sortKey: 'createdAt',
      value: (r) => r.createdAt,
      headerClassName: 'px-4 py-2.5 font-semibold',
      cellClassName: 'px-4 py-2.5 text-[var(--text-secondary)]',
      cell: (r) => new Date(r.createdAt).toLocaleString(),
    },
  ];

  /** Current list filter (no pagination) — used for select-all-across-filter + export. */
  function currentFilter(): { q?: string; method?: string } {
    return { q: q || undefined, method: method || undefined };
  }
  /** Bulk scope: whole filter when "select all matching" is engaged, else the checked ids. */
  function scope(): { ids?: string[]; filter?: { q?: string; method?: string } } {
    return sel.allMatching ? { filter: currentFilter() } : { ids: sel.ids };
  }

  function clearAndRefresh() {
    sel.clear();
    qc.invalidateQueries({ queryKey: ['email-unsubscribes'] });
  }

  async function bulkResubscribe() {
    try {
      const res = await svc.bulkResubscribe(scope());
      handleBulkResult(res.data, { qc, label: 'Re-subscribed' });
      clearAndRefresh();
    } catch {
      showToast.error('Could not re-subscribe');
    } finally {
      setConfirmResubscribe(false);
    }
  }

  async function bulkDelete() {
    try {
      const res = await svc.bulkDeleteUnsubscribes(scope());
      handleBulkResult(res.data, { qc, label: 'Deleted unsubscribe records' });
      clearAndRefresh();
    } catch {
      showToast.error('Delete failed');
    } finally {
      setConfirmDelete(false);
    }
  }

  async function exportCsv() {
    try {
      downloadBlob(await svc.exportUnsubscribes(currentFilter()), 'email-unsubscribes.csv');
    } catch {
      showToast.error('Export failed');
    }
  }

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission="email.unsubscribes.view"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="flex items-center gap-2 text-2xl font-bold text-[var(--text)]">
            <MailX className="h-6 w-6 text-red-600" /> Unsubscribes
          </h1>
          <Button
            variant="secondary"
            leftIcon={<Download className="h-4 w-4" />}
            onClick={exportCsv}
          >
            Export
          </Button>
        </div>
        <p className="text-sm text-[var(--text-muted)]">
          Recipients who opted out of email. Records the opt-out method and, when available, the
          campaign that triggered it.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-auto">
            <Search className="absolute top-2.5 left-2.5 h-4 w-4 text-[var(--text-muted)]" />
            <input
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="Search email…"
              className="w-full rounded-lg border border-[var(--border)] bg-white py-2 pr-3 pl-8 text-sm sm:w-64"
            />
          </div>
          <div className="w-44">
            <Select
              options={METHOD_OPTIONS.map((m) => ({ value: m, label: m }))}
              value={method}
              onChange={(v) => {
                setMethod(v);
                setPage(1);
              }}
              placeholder="All methods"
            />
          </div>
        </div>

        {sel.active && (
          <BulkBar
            count={sel.count}
            allMatching={sel.allMatching}
            totalMatching={total}
            allOnPage={sel.allOnPage(pageIds)}
            entity="unsubscribes"
            onSelectAllMatching={sel.selectAllMatching}
            onClear={sel.clear}
          >
            <BulkButton icon={RotateCcw} onClick={() => setConfirmResubscribe(true)}>
              Re-subscribe
            </BulkButton>
            <BulkButton icon={Download} onClick={exportCsv}>
              Export
            </BulkButton>
            <BulkButton icon={Trash2} danger onClick={() => setConfirmDelete(true)}>
              Delete records
            </BulkButton>
          </BulkBar>
        )}

        <DataTable
          id="sa-email-unsubscribes"
          mode="server"
          data={rows}
          columns={columns}
          rowKey={(r) => r.id}
          serverSort={{
            value: sort,
            onChange: (next) => {
              setSort(next);
              setPage(1);
            },
          }}
          // The page's own export downloads every unsubscribe that matches
          exportCsv={false}
          className="overflow-x-auto rounded-xl border border-[var(--border)] bg-white"
          headRowClassName="border-b border-[var(--border)] bg-[var(--bg-secondary)] text-left text-[var(--text-muted)]"
          rowClassName="border-b border-[var(--border)] last:border-0 hover:bg-[var(--bg-secondary)]"
          renderBodyState={(colSpan) =>
            isLoading ? (
              <tr>
                <td colSpan={colSpan} className="px-4 py-6 text-center text-[var(--text-muted)]">
                  Loading…
                </td>
              </tr>
            ) : (
              rows.length === 0 && (
                <tr>
                  <td colSpan={colSpan} className="px-4 py-8 text-center text-[var(--text-muted)]">
                    No unsubscribes yet.
                  </td>
                </tr>
              )
            )
          }
        />

        <Pagination
          currentPage={page}
          totalPages={totalPages}
          onPageChange={setPage}
          totalItems={total}
          pageSize={limit}
          onPageSizeChange={(s) => {
            setLimit(s);
            setPage(1);
          }}
        />
      </div>

      <ConfirmDialog
        isOpen={confirmResubscribe}
        onClose={() => setConfirmResubscribe(false)}
        onConfirm={bulkResubscribe}
        title="Re-subscribe recipients"
        message={
          sel.allMatching
            ? `Re-subscribe all ${total.toLocaleString()} recipients matching the current filter? This opts them back in, lifts their suppression, and removes these unsubscribe records.`
            : `Re-subscribe ${sel.count} recipient${sel.count === 1 ? '' : 's'}? This opts them back in, lifts their suppression, and removes these unsubscribe records.`
        }
        confirmLabel="Re-subscribe"
      />
      <ConfirmDialog
        isOpen={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={bulkDelete}
        title="Delete unsubscribe records"
        message={
          sel.allMatching
            ? `Permanently delete all ${total.toLocaleString()} unsubscribe records matching the current filter? This cannot be undone.`
            : `Permanently delete ${sel.count} unsubscribe record${sel.count === 1 ? '' : 's'}? This cannot be undone.`
        }
        confirmLabel="Delete"
      />
    </DashboardLayout>
  );
}
