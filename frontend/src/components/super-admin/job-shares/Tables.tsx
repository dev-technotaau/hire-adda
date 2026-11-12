'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Repeat2 } from 'lucide-react';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import Pagination from '@/components/ui/Pagination';
import {
  DataTable,
  STANDARD_TABLE,
  standardColumns,
  type DataTableColumn,
  type DataTableProps,
  type ServerSort,
} from '@/components/ui/data-table';
import { fmtNum } from '@/components/super-admin/resume-insights/Overview';
import { ROUTES } from '@/constants/routes';
import type {
  JobShareList,
  JobShareRow,
  JobSharesLists,
  TopSharedJob,
  TopSharer,
} from '@/types/job-shares';
import { CHANNEL_LABEL, ROLE_LABEL, SURFACE_LABEL, fmtWhen, labelOf, sharerLabel } from './labels';

/** The site's admin table in a card, client-sorted, with a CSV of what it shows. */
function ListTable<T>({ columns, ...props }: DataTableProps<T>) {
  return (
    <Card padding="sm">
      <DataTable<T> {...STANDARD_TABLE} {...props} columns={standardColumns(columns)} />
    </Card>
  );
}

function empty(text: string) {
  return function EmptyBody(colSpan: number) {
    return (
      <tr>
        <td colSpan={colSpan} className="px-4 py-10 text-center text-sm text-[var(--text-muted)]">
          {text}
        </td>
      </tr>
    );
  };
}

const jobCell = (job: { id: string; title: string; company: string | null; origin: string }) => (
  <div className="min-w-[12rem]">
    <Link
      href={ROUTES.SUPER_ADMIN.JOB_DETAIL(job.id)}
      onClick={(e) => e.stopPropagation()}
      className="hover:text-primary font-medium break-words text-[var(--text)]"
    >
      {job.title}
    </Link>
    <p className="text-xs text-[var(--text-muted)]">
      {job.company ?? 'Confidential company'}
      {job.origin === 'EXTERNAL' ? ' · from another source' : ''}
    </p>
  </div>
);

const count = (n: number) => (n ? fmtNum(n) : <span className="text-[var(--text-muted)]">0</span>);

// ── Every shared link ───────────────────────────────────────────────────

const linkColumns: DataTableColumn<JobShareRow>[] = [
  {
    id: 'createdAt',
    header: 'Shared',
    type: 'date',
    sortKey: 'createdAt',
    value: (r) => r.createdAt,
    cell: (r) => (
      <div className="whitespace-nowrap">
        <p>{fmtWhen(r.createdAt)}</p>
        <p className="font-mono text-xs text-[var(--text-muted)]">{r.code}</p>
      </div>
    ),
  },
  {
    id: 'job',
    header: 'Job',
    value: (r) => r.job.title,
    cell: (r) => jobCell(r.job),
  },
  {
    id: 'sharer',
    header: 'Shared by',
    value: (r) => sharerLabel(r.sharer, r.guestTag),
    exportValue: (r) =>
      r.sharer ? `${r.sharer.name} <${r.sharer.email}>` : sharerLabel(null, r.guestTag),
    cell: (r) =>
      r.sharer ? (
        <div className="min-w-[10rem]">
          <Link
            href={ROUTES.SUPER_ADMIN.USER_DETAIL(r.sharer.id)}
            onClick={(e) => e.stopPropagation()}
            className="hover:text-primary font-medium text-[var(--text)]"
          >
            {r.sharer.name}
          </Link>
          <p className="text-xs text-[var(--text-muted)]">
            {labelOf(ROLE_LABEL, r.sharer.role)} · {r.sharer.email}
          </p>
        </div>
      ) : (
        <span className="text-[var(--text-secondary)]">{sharerLabel(null, r.guestTag)}</span>
      ),
  },
  {
    id: 'channel',
    header: 'Shared to',
    sortKey: 'channel',
    value: (r) => labelOf(CHANNEL_LABEL, r.channel),
    cell: (r) => (
      <div className="whitespace-nowrap">
        <p>{labelOf(CHANNEL_LABEL, r.channel)}</p>
        <p className="text-xs text-[var(--text-muted)]">{labelOf(SURFACE_LABEL, r.surface)}</p>
        {r.fromShare && (
          <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-[var(--text-secondary)]">
            <Repeat2 className="h-3 w-3" aria-hidden /> passed on
          </p>
        )}
      </div>
    ),
  },
  {
    id: 'opens',
    header: 'Opens',
    type: 'number',
    sortKey: 'opens',
    value: (r) => r.opens,
    cell: (r) => (
      <div>
        <p className="font-medium">{fmtNum(r.opens)}</p>
        <p className="text-xs text-[var(--text-muted)]">
          {fmtNum(r.people)} {r.people === 1 ? 'person' : 'people'}
        </p>
      </div>
    ),
  },
  {
    id: 'lastOpenedAt',
    header: 'Last opened',
    type: 'date',
    sortKey: 'lastOpenedAt',
    value: (r) => r.lastOpenedAt ?? '',
    cell: (r) => <span className="whitespace-nowrap">{fmtWhen(r.lastOpenedAt)}</span>,
  },
  {
    id: 'signedUp',
    header: 'Signed up',
    type: 'number',
    value: (r) => r.signedUp,
    cell: (r) => count(r.signedUp),
  },
  {
    id: 'applied',
    header: 'Applied',
    type: 'number',
    value: (r) => r.applied,
    cell: (r) => count(r.applied),
  },
  {
    id: 'clickedOut',
    header: 'Went to apply',
    label: 'Went to the employer’s site to apply',
    type: 'number',
    value: (r) => r.clickedOut,
    cell: (r) => count(r.clickedOut),
  },
  {
    id: 'saved',
    header: 'Saved',
    type: 'number',
    value: (r) => r.saved,
    cell: (r) => count(r.saved),
  },
  {
    id: 'reshares',
    header: 'Passed on',
    label: 'Shared again by people who opened it',
    type: 'number',
    value: (r) => r.reshares,
    cell: (r) => count(r.reshares),
  },
];

/** Every shared link, a page at a time; a row opens its whole story. */
export function LinksTab({
  data,
  sort,
  onSort,
  page,
  onPage,
  pageSize,
  onPageSize,
  cancelled,
}: {
  data: JobShareList;
  sort: ServerSort | null;
  onSort: (next: ServerSort | null) => void;
  page: number;
  onPage: (page: number) => void;
  pageSize: number;
  onPageSize: (size: number) => void;
  /** Share sheets closed without sharing: no opens to show */
  cancelled: boolean;
}) {
  const router = useRouter();
  const columns = cancelled
    ? linkColumns.filter((c) => ['createdAt', 'job', 'sharer', 'channel'].includes(c.id))
    : linkColumns;
  return (
    <Card padding="sm">
      <DataTable<JobShareRow>
        {...STANDARD_TABLE}
        id={cancelled ? 'sa-job-shares-cancelled' : 'sa-job-shares-links'}
        mode="server"
        data={data.items}
        columns={standardColumns(columns)}
        rowKey={(r) => r.id}
        serverSort={{ value: sort, onChange: onSort }}
        onRowClick={(r) => router.push(ROUTES.SUPER_ADMIN.JOB_SHARE(r.id))}
        rowClassName="cursor-pointer transition-colors hover:bg-[var(--bg-secondary)]"
        exportCsv={cancelled ? 'job-share-sheets-closed' : 'job-share-links'}
        renderBodyState={
          data.items.length === 0
            ? empty(
                cancelled ? 'No share sheets closed without sharing.' : 'No shared links match.',
              )
            : undefined
        }
      />
      {data.total > 0 && (
        <div className="mt-4 border-t border-[var(--border)] pt-4">
          <Pagination
            currentPage={page}
            totalPages={data.totalPages}
            onPageChange={onPage}
            totalItems={data.total}
            pageSize={pageSize}
            onPageSizeChange={onPageSize}
          />
        </div>
      )}
    </Card>
  );
}

// ── The most shared jobs ────────────────────────────────────────────────

const jobColumns: DataTableColumn<TopSharedJob>[] = [
  {
    id: 'job',
    header: 'Job',
    value: (r) => r.title,
    cell: (r) => (
      <div className="flex flex-wrap items-center gap-2">
        {jobCell({ id: r.jobId, title: r.title, company: r.company, origin: r.origin })}
        {r.status !== 'OPEN' && (
          <Badge variant="neutral" size="sm">
            {r.status.toLowerCase()}
          </Badge>
        )}
      </div>
    ),
  },
  {
    id: 'shares',
    header: 'Shared',
    type: 'number',
    value: (r) => r.shares,
    cell: (r) => fmtNum(r.shares),
  },
  {
    id: 'opens',
    header: 'Opens',
    type: 'number',
    value: (r) => r.opens,
    cell: (r) => fmtNum(r.opens),
  },
  {
    id: 'people',
    header: 'People',
    type: 'number',
    value: (r) => r.people,
    cell: (r) => fmtNum(r.people),
  },
  {
    id: 'applied',
    header: 'Applied',
    type: 'number',
    value: (r) => r.applied,
    cell: (r) => count(r.applied),
  },
  {
    id: 'clickedOut',
    header: 'Went to apply',
    label: 'Went to the employer’s site to apply',
    type: 'number',
    value: (r) => r.clickedOut,
    cell: (r) => count(r.clickedOut),
  },
  {
    id: 'saved',
    header: 'Saved',
    type: 'number',
    value: (r) => r.saved,
    cell: (r) => count(r.saved),
  },
];

/** The jobs shared most in the period, and what their links brought. */
export function JobsTab({
  data,
  onPick,
}: {
  data: JobSharesLists;
  onPick: (jobId: string) => void;
}) {
  return (
    <ListTable<TopSharedJob>
      id="sa-job-shares-jobs"
      data={data.jobs}
      columns={jobColumns}
      rowKey={(r) => r.jobId}
      exportCsv="most-shared-jobs"
      onRowClick={(r) => onPick(r.jobId)}
      rowClassName="cursor-pointer transition-colors hover:bg-[var(--bg-secondary)]"
      defaultSort={[{ id: 'shares', desc: true }]}
      renderBodyState={
        data.jobs.length === 0 ? empty('No job was shared in this period.') : undefined
      }
    />
  );
}

// ── The people who share most ───────────────────────────────────────────

const sharerColumns: DataTableColumn<TopSharer>[] = [
  {
    id: 'sharer',
    header: 'Person',
    value: (r) => r.name,
    exportValue: (r) => `${r.name} <${r.email}>`,
    cell: (r) => (
      <div className="min-w-[12rem]">
        <Link
          href={ROUTES.SUPER_ADMIN.USER_DETAIL(r.userId)}
          onClick={(e) => e.stopPropagation()}
          className="hover:text-primary font-medium text-[var(--text)]"
        >
          {r.name}
        </Link>
        <p className="text-xs text-[var(--text-muted)]">
          {labelOf(ROLE_LABEL, r.role)} · {r.email}
        </p>
      </div>
    ),
  },
  {
    id: 'shares',
    header: 'Shared',
    type: 'number',
    value: (r) => r.shares,
    cell: (r) => fmtNum(r.shares),
  },
  {
    id: 'opens',
    header: 'Opens',
    type: 'number',
    value: (r) => r.opens,
    cell: (r) => fmtNum(r.opens),
  },
  {
    id: 'people',
    header: 'People reached',
    type: 'number',
    value: (r) => r.people,
    cell: (r) => fmtNum(r.people),
  },
  {
    id: 'applied',
    header: 'Applied',
    type: 'number',
    value: (r) => r.applied,
    cell: (r) => count(r.applied),
  },
  {
    id: 'clickedOut',
    header: 'Went to apply',
    label: 'Went to the employer’s site to apply',
    type: 'number',
    value: (r) => r.clickedOut,
    cell: (r) => count(r.clickedOut),
  },
];

/** The people who shared most in the period (guests aren't people we know), and what followed. */
export function PeopleTab({
  data,
  onPick,
}: {
  data: JobSharesLists;
  onPick: (userId: string) => void;
}) {
  return (
    <ListTable<TopSharer>
      id="sa-job-shares-people"
      data={data.sharers}
      columns={sharerColumns}
      rowKey={(r) => r.userId}
      exportCsv="top-job-sharers"
      onRowClick={(r) => onPick(r.userId)}
      rowClassName="cursor-pointer transition-colors hover:bg-[var(--bg-secondary)]"
      defaultSort={[{ id: 'shares', desc: true }]}
      renderBodyState={
        data.sharers.length === 0
          ? empty('No signed-in person shared a job in this period.')
          : undefined
      }
    />
  );
}
