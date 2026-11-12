'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { AlertTriangle, FileText, Loader2, Mail, Phone, Users } from 'lucide-react';
import Avatar from '@/components/ui/Avatar';
import Badge from '@/components/ui/Badge';
import Card from '@/components/ui/Card';
import Pagination from '@/components/ui/Pagination';
import {
  DataTable,
  STANDARD_TABLE,
  standardColumns,
  type DataTableColumn,
} from '@/components/ui/data-table';
import { cn } from '@/lib/utils';
import { ROUTES } from '@/constants/routes';
import type { DeskPage, DeskRow } from '@/types/candidate-data';

const PAGE_SIZES = [25, 50, 100];

const fmtDate = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : '—';

/** A checkbox that can also show "some" (part of the page ticked). */
function TriCheckbox({
  checked,
  partly,
  onChange,
  label,
}: {
  checked: boolean;
  partly: boolean;
  onChange: (on: boolean) => void;
  label: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = partly && !checked;
  }, [partly, checked]);
  return (
    <input
      ref={ref}
      type="checkbox"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      aria-label={label}
      className="h-4 w-4 cursor-pointer rounded border-[var(--border)] accent-[var(--primary)]"
    />
  );
}

interface Props {
  data: DeskPage | undefined;
  loading: boolean;
  failed: boolean;
  selected: ReadonlyMap<string, DeskRow>;
  onToggle: (row: DeskRow, on: boolean) => void;
  onTogglePage: (rows: DeskRow[], on: boolean) => void;
  /** May open the candidate's account page */
  canOpen: boolean;
  page: number;
  pageSize: number;
  onPage: (page: number) => void;
  onPageSize: (size: number) => void;
}

export default function Results({
  data,
  loading,
  failed,
  selected,
  onToggle,
  onTogglePage,
  canOpen,
  page,
  pageSize,
  onPage,
  onPageSize,
}: Props) {
  const rows = data?.items ?? [];
  const ticked = rows.filter((r) => selected.has(r.userId)).length;

  const columns: DataTableColumn<DeskRow>[] = [
    {
      id: 'select',
      header: () => (
        <TriCheckbox
          checked={rows.length > 0 && ticked === rows.length}
          partly={ticked > 0}
          onChange={(on) => onTogglePage(rows, on)}
          label="Tick everyone on this page"
        />
      ),
      label: 'Select',
      hideable: false,
      exportable: false,
      pin: 'start',
      headerClassName: 'w-10',
      cell: (r) => (
        <input
          type="checkbox"
          checked={selected.has(r.userId)}
          onChange={(e) => onToggle(r, e.target.checked)}
          aria-label={`Tick ${r.name ?? 'candidate'}`}
          className="h-4 w-4 cursor-pointer rounded border-[var(--border)] accent-[var(--primary)]"
        />
      ),
    },
    {
      id: 'candidate',
      header: 'Candidate',
      hideable: false,
      cell: (r) => {
        const [first, ...rest] = (r.name ?? '').split(' ');
        return (
          <div className="flex min-w-[15rem] items-start gap-2.5">
            <Avatar src={r.avatar} firstName={first} lastName={rest.join(' ')} size="sm" />
            <div className="min-w-0">
              {canOpen ? (
                <Link
                  href={ROUTES.SUPER_ADMIN.USER_DETAIL(r.userId)}
                  target="_blank"
                  className="text-primary font-medium hover:underline"
                >
                  {r.name ?? 'No name'}
                </Link>
              ) : (
                <span className="font-medium text-[var(--text)]">{r.name ?? 'No name'}</span>
              )}
              {r.status !== 'Active' && (
                <Badge
                  variant={r.status === 'Suspended' ? 'error' : 'neutral'}
                  size="sm"
                  className="ml-1.5"
                >
                  {r.status}
                </Badge>
              )}
              {r.headline && (
                <p className="line-clamp-2 text-xs text-[var(--text-muted)]">{r.headline}</p>
              )}
              {(r.email || r.mobile) && (
                <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-[var(--text-secondary)]">
                  {r.email && (
                    <span className="inline-flex items-center gap-1">
                      <Mail className="h-3 w-3" aria-hidden="true" />
                      {r.email}
                    </span>
                  )}
                  {r.mobile && (
                    <span className="inline-flex items-center gap-1">
                      <Phone className="h-3 w-3" aria-hidden="true" />
                      {r.mobile}
                    </span>
                  )}
                </p>
              )}
            </div>
          </div>
        );
      },
    },
    {
      id: 'current',
      header: 'Now',
      cell: (r) =>
        r.currentRole || r.currentCompany ? (
          <div className="min-w-[10rem] text-sm">
            <p className="text-[var(--text)]">{r.currentRole ?? '—'}</p>
            {r.currentCompany && (
              <p className="text-xs text-[var(--text-muted)]">{r.currentCompany}</p>
            )}
          </div>
        ) : (
          <span className="text-[var(--text-muted)]">—</span>
        ),
    },
    {
      id: 'experience',
      header: 'Experience',
      cellClassName: 'whitespace-nowrap',
      cell: (r) => (r.experienceYears > 0 ? `${r.experienceYears} yrs` : 'Fresher'),
    },
    {
      id: 'location',
      header: 'Location',
      cell: (r) => <span className="min-w-[8rem]">{r.location ?? '—'}</span>,
    },
    {
      id: 'skills',
      header: 'Skills',
      cell: (r) =>
        r.skills.length ? (
          <div className="flex min-w-[12rem] flex-wrap gap-1">
            {r.skills.map((s) => (
              <span
                key={s}
                className="rounded bg-[var(--bg-secondary)] px-1.5 py-0.5 text-xs text-[var(--text-secondary)]"
              >
                {s}
              </span>
            ))}
            {r.moreSkills > 0 && (
              <span className="px-1 py-0.5 text-xs text-[var(--text-muted)]">+{r.moreSkills}</span>
            )}
          </div>
        ) : (
          <span className="text-[var(--text-muted)]">—</span>
        ),
    },
    {
      id: 'notice',
      header: 'Notice',
      cell: (r) => (
        <div className="min-w-[7rem] text-sm">
          <p>{r.noticePeriod ?? '—'}</p>
          {r.openToWork && <p className="text-xs text-[var(--text-muted)]">{r.openToWork}</p>}
        </div>
      ),
    },
    {
      id: 'cv',
      header: 'CV',
      cell: (r) =>
        r.cv ? (
          <Badge variant={r.cv === 'uploaded' ? 'success' : 'info'} size="sm">
            <FileText className="mr-1 inline h-3 w-3" aria-hidden="true" />
            {r.cv === 'uploaded' ? 'Uploaded' : 'Built here'}
          </Badge>
        ) : (
          <span className="text-xs text-[var(--text-muted)]">None</span>
        ),
    },
    {
      id: 'complete',
      header: 'Profile',
      cellClassName: 'whitespace-nowrap',
      cell: (r) => `${r.completeness}%`,
    },
    {
      id: 'dates',
      header: 'Signed up · active',
      cell: (r) => (
        <div className="text-xs whitespace-nowrap text-[var(--text-secondary)]">
          <p>{fmtDate(r.registeredAt)}</p>
          <p className="text-[var(--text-muted)]">
            {r.lastActiveAt ? `Active ${fmtDate(r.lastActiveAt)}` : 'Not active yet'}
          </p>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-3">
      {/* The site's usual admin table (Super Admin → Users): padded cells,
          lines between rows, in a card */}
      <Card padding="sm">
        <DataTable
          id="candidate-data-desk"
          mode="server"
          data={rows}
          columns={standardColumns(columns)}
          rowKey={(r) => r.userId}
          // Every export goes through the desk's own (audited) export
          exportCsv={false}
          tableClassName="w-full min-w-[1100px] text-sm"
          {...STANDARD_TABLE}
          rowClassName={(r) =>
            cn(STANDARD_TABLE.rowClassName, selected.has(r.userId) && 'bg-[var(--primary)]/5')
          }
          renderBodyState={(colSpan) =>
            loading || failed || rows.length === 0 ? (
              <tr>
                <td
                  colSpan={colSpan}
                  className="px-4 py-12 text-center text-sm text-[var(--text-muted)]"
                >
                  {loading ? (
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin" /> Finding candidates…
                    </span>
                  ) : failed ? (
                    <span className="inline-flex items-center gap-2 text-[var(--error)]">
                      <AlertTriangle className="h-4 w-4" /> The candidates couldn’t be loaded. Try
                      again.
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-2">
                      <Users className="h-4 w-4" /> No candidates match these filters.
                    </span>
                  )}
                </td>
              </tr>
            ) : null
          }
        />
      </Card>
      {data && data.total > 0 && (
        <Pagination
          currentPage={page}
          totalPages={data.pages}
          onPageChange={onPage}
          totalItems={data.total}
          pageSize={pageSize}
          onPageSizeChange={onPageSize}
          pageSizeOptions={PAGE_SIZES}
        />
      )}
    </div>
  );
}
