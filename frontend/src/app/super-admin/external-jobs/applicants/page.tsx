'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import Button from '@/components/ui/Button';
import { ROUTES } from '@/constants/routes';
import { PERM } from '@/constants/permissions';
import {
  useUrlNumber,
  useUrlPageSize,
  useUrlParam,
  useUrlSearch,
  useUrlServerSort,
} from '@/hooks/use-url-state';
import { useAuthStore } from '@/store/auth.store';
import { xjService } from '@/services/super-admin-external-jobs.service';
import type { ApplicantKind, ApplicantRow } from '@/types/external-jobs';
import {
  CountTabs,
  FilterSelect,
  Pager,
  PAGER_SIZES,
  SearchBox,
  StatusBadge,
  T,
  T_DATA_TABLE,
  TableState,
  XJ,
  XjPage,
  fmtDateTime,
  jobHref,
  saveBlob,
  useAct,
  useCan,
  useSourceOptions,
} from '@/components/super-admin/external-jobs/ui';
import { DataTable, sortParams, type DataTableColumn } from '@/components/ui/data-table';

const R = ROUTES.SUPER_ADMIN;

type Tab = 'ALL' | ApplicantKind;
const TABS: readonly Tab[] = ['ALL', 'GUEST', 'CANDIDATE'];

/** Where on the site the click came from. */
const SURFACE_LABEL: Record<string, string> = {
  card: 'Job card',
  detail: 'Job page',
  alert_email: 'Job alert email',
  digest: 'Digest email',
  recommendation: 'Recommendations',
  company_page: 'Company page',
  compare: 'Compare',
  saved: 'Saved jobs',
  other: 'Other',
};

/**
 * Applicants (9 Nov 2026): who went to apply on an employer's site through
 * Hire Adda. Guests gave their name, email and, if they liked, a mobile number
 * and location before going on; candidates' come from their account and
 * profile (backend ingest/apply-leads.ts). One row a person and job; going
 * through again counts another click.
 */
export default function ApplicantsPage() {
  // One job's applicants, from its record or the live jobs list
  const jobPostId = useSearchParams().get('jobPostId') ?? undefined;
  const [tab, setTab] = useUrlParam<Tab>('tab', 'ALL', TABS);
  const [qInput, setQ, q] = useUrlSearch('q', { resetKeys: ['page'] });
  const [sourceId, setSourceId] = useUrlParam('source', '');
  const [page, setPage] = useUrlNumber('page', 1);
  const [limit, setLimit] = useUrlPageSize('size', 50, PAGER_SIZES);
  const [sort, setSort] = useUrlServerSort();
  const sourceOptions = useSourceOptions();
  const { can } = useCan();
  const { act, busy } = useAct();
  const role = useAuthStore((s) => s.user?.role);
  const reset = () => setPage(1);

  const filter = {
    kind: tab === 'ALL' ? undefined : tab,
    q: q || undefined,
    sourceId: sourceId || undefined,
    jobPostId,
  };
  const { data, isLoading, error } = useQuery({
    queryKey: [XJ, 'applicants', filter, page, limit, sort],
    queryFn: () => xjService.applicants({ ...filter, page, limit, ...sortParams(sort) }),
    refetchInterval: 60_000,
  });
  const rows = data?.items ?? [];
  const counts = data?.counts ?? {};

  async function exportFile(format: 'csv' | 'xlsx') {
    const blob = await act('export', () => xjService.exportApplicants(filter, format), {
      refresh: false,
    });
    if (blob) saveBlob(blob, `external-job-applicants.${format}`);
  }

  const userHref = (id: string) =>
    role === 'SUPER_ADMIN' ? R.USER_DETAIL(id) : ROUTES.ADMIN.USER_DETAIL(id);

  const columns: DataTableColumn<ApplicantRow>[] = [
    {
      id: 'lastAt',
      header: 'When',
      sortKey: 'lastAt',
      value: (r) => r.lastAt,
      exportValue: (r) => fmtDateTime(r.lastAt),
      headerClassName: T.th,
      cellClassName: `${T.td} whitespace-nowrap`,
      cell: (r) => (
        <>
          <div>{fmtDateTime(r.lastAt)}</div>
          {r.clicks > 1 && (
            <div className="text-xs text-[var(--text-secondary)]">
              First {fmtDateTime(r.firstAt)}
            </div>
          )}
        </>
      ),
    },
    {
      id: 'name',
      header: 'Applicant',
      sortKey: 'name',
      value: (r) => r.name,
      searchText: (r) => r.email,
      exportValue: (r) => r.name,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => (
        <>
          {r.userId ? (
            <Link href={userHref(r.userId)} className={T.link}>
              {r.name}
            </Link>
          ) : (
            <span className="font-medium">{r.name}</span>
          )}
          <div className="mt-0.5">
            <span
              className={
                r.kind === 'CANDIDATE'
                  ? 'bg-primary/10 text-primary rounded-full px-2 py-0.5 text-[11px] font-semibold'
                  : 'rounded-full bg-[var(--bg-tertiary)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)]'
              }
            >
              {r.kind === 'CANDIDATE' ? 'Candidate' : 'Guest'}
            </span>
          </div>
        </>
      ),
    },
    {
      id: 'email',
      header: 'Email',
      sortKey: 'email',
      value: (r) => r.email,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => (
        <a href={`mailto:${r.email}`} className={T.link}>
          {r.email}
        </a>
      ),
    },
    {
      // A guest's from the form, a candidate's from their account or profile (13 Nov 2026)
      id: 'mobile',
      header: 'Mobile',
      sortKey: 'mobile',
      value: (r) => r.mobileNumber ?? '',
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) =>
        r.mobileNumber ? (
          <a href={`tel:${r.mobileNumber}`} className={`${T.link} whitespace-nowrap tabular-nums`}>
            {r.mobileNumber}
          </a>
        ) : (
          <span className="text-[var(--text-muted)]">—</span>
        ),
    },
    {
      id: 'location',
      header: 'Location',
      sortKey: 'location',
      value: (r) => r.location ?? '',
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => r.location ?? <span className="text-[var(--text-muted)]">—</span>,
    },
    {
      id: 'job',
      header: 'Job',
      sortKey: 'job',
      value: (r) => r.jobPost.title,
      searchText: (r) => r.jobPost.company?.companyName,
      exportValue: (r) =>
        `${r.jobPost.title} (${r.jobPost.company?.companyName ?? '—'}${r.jobPost.source ? `, ${r.jobPost.source.displayName}` : ''})`,
      headerClassName: T.th,
      cellClassName: `${T.td} max-w-md`,
      cell: (r) => (
        <>
          <a
            href={jobHref(r.jobPost.slug, r.jobPost.id)}
            target="_blank"
            rel="noopener noreferrer"
            className={T.link}
          >
            {r.jobPost.title}
          </a>
          <div className="text-xs text-[var(--text-secondary)]">
            {r.jobPost.company?.companyName ?? '—'}
            {r.jobPost.source ? ` · ${r.jobPost.source.displayName}` : ''}
          </div>
          <div className="mt-0.5 flex items-center gap-2 text-xs">
            <StatusBadge value={r.jobPost.status} />
            {!jobPostId && (
              <Link
                href={`${R.XJ_APPLICANTS}?jobPostId=${r.jobPost.id}`}
                className="text-primary hover:underline"
              >
                Everyone for this job
              </Link>
            )}
          </div>
        </>
      ),
    },
    {
      id: 'clicks',
      header: 'Clicks',
      sortKey: 'clicks',
      type: 'number',
      value: (r) => r.clicks,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => r.clicks,
    },
    {
      id: 'surface',
      header: 'From',
      value: (r) => (r.surface ? (SURFACE_LABEL[r.surface] ?? r.surface) : ''),
      headerClassName: T.th,
      cellClassName: `${T.td} whitespace-nowrap`,
      cell: (r) =>
        r.surface ? (
          (SURFACE_LABEL[r.surface] ?? r.surface)
        ) : (
          <span className="text-[var(--text-muted)]">—</span>
        ),
    },
  ];

  return (
    <XjPage
      title="Applicants"
      description="People who went to apply on an employer's site through Hire Adda. Guests gave their name, email and, if they liked, a mobile number and location first; candidates' come from their account and profile. One row a person and job; going through again counts another click."
      permission={PERM.EXTERNAL_JOBS_APPLICANTS_VIEW}
      actions={
        can(PERM.EXTERNAL_JOBS_APPLICANTS_EXPORT) && (
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => exportFile('csv')}
              isLoading={busy === 'export'}
            >
              <Download className="h-4 w-4" />
              CSV
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => exportFile('xlsx')}
              disabled={busy === 'export'}
            >
              <Download className="h-4 w-4" />
              Excel
            </Button>
          </div>
        )
      }
    >
      {jobPostId && (
        <p className="text-sm text-[var(--text-secondary)]">
          One job&apos;s applicants only.{' '}
          <Link href={R.XJ_APPLICANTS} className="text-primary underline">
            Show everyone
          </Link>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <CountTabs
          tabs={[
            {
              key: 'ALL' as Tab,
              label: 'Everyone',
              count: (counts.GUEST ?? 0) + (counts.CANDIDATE ?? 0),
            },
            { key: 'GUEST' as Tab, label: 'Guests', count: counts.GUEST ?? 0 },
            { key: 'CANDIDATE' as Tab, label: 'Candidates', count: counts.CANDIDATE ?? 0 },
          ]}
          value={tab}
          onChange={(k) => {
            setTab(k);
            reset();
          }}
        />
        <SearchBox
          value={qInput}
          onChange={setQ}
          placeholder="Name, email, mobile, place, job or company"
          className="w-72"
        />
        <FilterSelect
          value={sourceId}
          onChange={(v) => {
            setSourceId(v);
            reset();
          }}
          options={sourceOptions}
          placeholder="All sources"
          className="w-56"
        />
      </div>

      <DataTable
        id="xj-applicants"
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
        exportCsv="external-job-applicants"
        {...T_DATA_TABLE}
        tableClassName={`${T.table} min-w-[1000px]`}
        renderBodyState={(colSpan) =>
          (isLoading || error || rows.length === 0) && (
            <TableState
              colSpan={colSpan}
              loading={isLoading}
              error={error}
              empty={!rows.length}
              emptyText="No one has gone to apply yet."
            />
          )
        }
      />
      {data && (
        <Pager
          page={data.page}
          pages={data.pages}
          total={data.total}
          limit={data.limit}
          onPage={setPage}
          onLimit={(l) => {
            setLimit(l);
            setPage(1);
          }}
        />
      )}
    </XjPage>
  );
}
