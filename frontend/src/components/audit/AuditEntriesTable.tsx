'use client';

import Link from 'next/link';
import Checkbox from '@/components/ui/Checkbox';
import Tooltip from '@/components/ui/Tooltip';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { formatDate } from '@/lib/utils';
import type { ServerSort } from '@/components/ui/data-table/types';
import type { AuditEntry } from '@/types/audit';
import {
  CATEGORY_LABEL,
  CategoryDot,
  INTEGRITY,
  IntegrityBadge,
  OutcomeBadge,
  actorFallback,
  entityLabel,
  personName,
} from './audit-labels';

const th = 'px-3 py-3 text-left font-medium text-[var(--text-secondary)]';
const td = 'px-3 py-2.5 align-top';

/** The trail's entries as a table: a click opens one; bulk-select for Verify. */
export default function AuditEntriesTable({
  id,
  entries,
  sort,
  onSort,
  onOpen,
  selected,
  onSelect,
  showRecord = true,
}: {
  id: string;
  entries: AuditEntry[];
  sort?: ServerSort | null;
  onSort?: (next: ServerSort | null) => void;
  onOpen: (id: string) => void;
  /** With these, rows can be ticked (for Verify) */
  selected?: Set<string>;
  onSelect?: (ids: string[], on: boolean) => void;
  showRecord?: boolean;
}) {
  const selectable = Boolean(selected && onSelect);
  const allOn = selectable && entries.length > 0 && entries.every((e) => selected!.has(e.id));

  const columns: DataTableColumn<AuditEntry>[] = [
    ...(selectable
      ? [
          {
            id: 'select',
            header: (
              <Checkbox
                aria-label="Select all on this page"
                checked={allOn}
                onChange={(e) =>
                  onSelect!(
                    entries.map((x) => x.id),
                    e.target.checked,
                  )
                }
              />
            ),
            exportable: false,
            headerClassName: 'w-10 px-3 py-3',
            cellClassName: 'w-10 px-3 py-2.5',
            cell: (e: AuditEntry) => (
              <span onClick={(ev) => ev.stopPropagation()}>
                <Checkbox
                  aria-label="Select entry"
                  checked={selected!.has(e.id)}
                  onChange={(ev) => onSelect!([e.id], ev.target.checked)}
                />
              </span>
            ),
          } as DataTableColumn<AuditEntry>,
        ]
      : []),
    {
      id: 'createdAt',
      header: 'When',
      type: 'date',
      sortKey: 'createdAt',
      value: (e) => e.createdAt,
      headerClassName: th,
      cellClassName: `${td} whitespace-nowrap text-[var(--text-muted)]`,
      cell: (e) => formatDate(e.createdAt, 'MMM dd, yyyy HH:mm:ss'),
    },
    {
      id: 'action',
      header: 'Action',
      sortKey: 'action',
      value: (e) => e.label,
      exportValue: (e) => `${e.label} (${e.action})`,
      headerClassName: th,
      cellClassName: td,
      cell: (e) => (
        <div className="min-w-[12rem]">
          <span className="inline-flex flex-wrap items-center gap-2 font-medium text-[var(--text)]">
            {e.label}
            <OutcomeBadge outcome={e.outcome} status={e.details?.status} />
          </span>
          <div className="font-mono text-[11px] text-[var(--text-muted)]">{e.action}</div>
          {e.reason && (
            <div className="mt-0.5 line-clamp-1 text-xs text-[var(--text-secondary)]">
              {e.reason}
            </div>
          )}
        </div>
      ),
    },
    {
      id: 'category',
      header: 'Kind',
      sortKey: 'category',
      value: (e) => CATEGORY_LABEL[e.category],
      headerClassName: th,
      cellClassName: td,
      cell: (e) => <CategoryDot category={e.category} />,
    },
    {
      id: 'user',
      header: 'Who',
      sortKey: 'user',
      value: (e) => e.user?.email ?? actorFallback(e),
      headerClassName: th,
      cellClassName: `${td} text-[var(--text-secondary)]`,
      cell: (e) =>
        e.user ? (
          <div>
            <div className="text-[var(--text)]">{personName(e)}</div>
            <div className="text-xs text-[var(--text-muted)]">
              {e.user.email}
              {e.actorRole ? ` · ${e.actorRole}` : ''}
            </div>
          </div>
        ) : (
          <span className="text-xs">{actorFallback(e)}</span>
        ),
    },
    ...(showRecord
      ? [
          {
            id: 'record',
            header: 'Record',
            sortKey: 'entity',
            value: (e: AuditEntry) => `${e.entity}${e.entityId ? ` ${e.entityId}` : ''}`,
            headerClassName: th,
            cellClassName: td,
            cell: (e: AuditEntry) => (
              <div>
                <div className="text-[var(--text-secondary)]">{entityLabel(e.entity)}</div>
                {e.entityId && (
                  <Tooltip content={`History of ${e.entityId}`}>
                    <Link
                      onClick={(ev) => ev.stopPropagation()}
                      href={`/admin/audit-logs/record/${encodeURIComponent(e.entityId)}?entity=${encodeURIComponent(e.entity)}`}
                      className="text-primary font-mono text-xs hover:underline"
                    >
                      {e.entityId.length > 14 ? `${e.entityId.slice(0, 14)}…` : e.entityId}
                    </Link>
                  </Tooltip>
                )}
              </div>
            ),
          } as DataTableColumn<AuditEntry>,
        ]
      : []),
    {
      id: 'ipAddress',
      header: 'From',
      sortKey: 'ipAddress',
      value: (e) => e.ipAddress,
      exportValue: (e) => [e.ipAddress, e.city, e.country].filter(Boolean).join(' '),
      headerClassName: th,
      cellClassName: `${td} text-xs text-[var(--text-muted)]`,
      cell: (e) => (
        <div>
          <div>{e.ipAddress ?? e.source ?? '-'}</div>
          {(e.city || e.country) && <div>{[e.city, e.country].filter(Boolean).join(', ')}</div>}
        </div>
      ),
    },
    {
      id: 'integrity',
      header: 'Integrity',
      value: (e) => (e.integrity ? INTEGRITY[e.integrity.status].label : null),
      headerClassName: th,
      cellClassName: td,
      cell: (e) => <IntegrityBadge status={e.integrity?.status} />,
    },
  ];

  return (
    <DataTable
      id={id}
      mode="server"
      data={entries}
      columns={columns}
      rowKey={(e) => e.id}
      serverSort={
        sort !== undefined && onSort ? { value: sort ?? null, onChange: onSort } : undefined
      }
      exportCsv={false}
      onRowClick={(e) => onOpen(e.id)}
      headRowClassName="border-b border-[var(--border)]"
      bodyClassName="divide-y divide-[var(--border)]"
      rowClassName="cursor-pointer transition-colors hover:bg-[var(--bg-secondary)]"
    />
  );
}
