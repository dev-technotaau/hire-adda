'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { BadgeCheck, Building2, MailCheck } from 'lucide-react';
import {
  CountTabs,
  FilterSelect,
  Pager,
  SearchBox,
  T,
  T_DATA_TABLE,
  TableState,
  XjPage,
  fmtAgo,
  fmtDateTime,
  PAGER_SIZES,
} from '@/components/super-admin/external-jobs/ui';
import ClaimStatusBadge from '@/components/company-claim/ClaimStatusBadge';
import { DataTable, sortParams, type DataTableColumn } from '@/components/ui/data-table';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';
import {
  useUrlNumber,
  useUrlPageSize,
  useUrlParam,
  useUrlSearch,
  useUrlServerSort,
} from '@/hooks/use-url-state';
import { superAdminCompanyClaimsService } from '@/services/company-claim.service';
import {
  CLAIM_RELATIONSHIP_LABEL,
  CLAIM_SUBJECT_LABEL,
  type ClaimStatus,
  type ClaimSubject,
} from '@/types/company-claim';

/**
 * Super Admin → Company Claims: claims from people who represent a company
 * listed on Hire Adda, oldest first so the queue is worked in order.
 */

type Tab = 'review' | 'INFO_REQUESTED' | 'APPROVED' | 'COMPLETED' | 'REJECTED' | 'closed' | 'all';

const TAB_STATUSES: Record<Tab, ClaimStatus[]> = {
  review: ['SUBMITTED', 'RESUBMITTED'],
  INFO_REQUESTED: ['INFO_REQUESTED'],
  APPROVED: ['APPROVED'],
  COMPLETED: ['COMPLETED'],
  REJECTED: ['REJECTED'],
  closed: ['EXPIRED', 'CANCELLED'],
  all: [],
};
const TABS = Object.keys(TAB_STATUSES) as Tab[];

export default function CompanyClaimsPage() {
  const [tab, setTab] = useUrlParam<Tab>('tab', 'review', TABS);
  // Search, filters, sort and page live in the address (the search after a
  // pause), so a reload or coming back finds the list as it was left
  const [q, setQ, search] = useUrlSearch('q', { delay: 350 });
  const [subject, setSubject] = useUrlParam('subject', '', [
    '',
    'UNCLAIMED_PROFILE',
    'REGISTERED_ACCOUNT',
  ]);
  const [sort, setSort] = useUrlParam<'oldest' | 'newest'>('order', 'oldest', ['oldest', 'newest']);
  // A column picked in the table header; the sort menu clears it
  const [columnSort, setColumnSort] = useUrlServerSort();
  const [page, setPage] = useUrlNumber('page', 1);
  const [limit, setLimit] = useUrlPageSize('size', 25, PAGER_SIZES);

  const { data, isLoading, error } = useQuery({
    queryKey: ['company-claims', 'list', { tab, search, subject, sort, columnSort, page, limit }],
    queryFn: () =>
      superAdminCompanyClaimsService.list({
        status: TAB_STATUSES[tab],
        subject: (subject || undefined) as ClaimSubject | undefined,
        q: search,
        sort,
        ...sortParams(columnSort),
        page,
        limit,
      }),
    placeholderData: (prev) => prev,
  });
  const counts = data?.statusCounts ?? {};
  const count = (statuses: ClaimStatus[]) => statuses.reduce((sum, s) => sum + (counts[s] ?? 0), 0);
  const rows = data?.items ?? [];

  const columns: DataTableColumn<(typeof rows)[number]>[] = [
    {
      id: 'claim',
      header: 'Claim',
      sortKey: 'reference',
      value: (r) => r.reference,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => (
        <>
          <Link href={ROUTES.SUPER_ADMIN.COMPANY_CLAIM(r.id)} className={`${T.link} font-mono`}>
            {r.reference}
          </Link>
          <div className="text-xs text-[var(--text-muted)]">{fmtDateTime(r.createdAt)}</div>
        </>
      ),
    },
    {
      id: 'company',
      header: 'Company',
      sortKey: 'company',
      value: (r) => r.company.companyName,
      searchText: (r) => `${r.legalName} ${r.gstNumber ?? ''}`,
      exportValue: (r) =>
        `${r.company.companyName} (${r.legalName}${r.gstNumber ? `, ${r.gstNumber}` : ''})`,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => (
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-md bg-[var(--bg-secondary)]">
            {r.company.logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={r.company.logo} alt="" className="h-full w-full object-contain" />
            ) : (
              <Building2 className="h-4 w-4 text-[var(--text-muted)]" />
            )}
          </span>
          <div className="min-w-0">
            <div className="font-medium text-[var(--text)]">
              {r.company.companyName}
              {r.company.isVerified && (
                <BadgeCheck
                  className="ml-1 inline h-3.5 w-3.5 text-emerald-600"
                  aria-label="Verified"
                />
              )}
            </div>
            <div className="text-xs text-[var(--text-muted)]">
              {r.legalName}
              {r.gstNumber ? ` · ${r.gstNumber}` : r.hasGst ? '' : ' · no GST'}
            </div>
          </div>
        </div>
      ),
    },
    {
      id: 'claimant',
      header: 'Claimant',
      sortKey: 'claimant',
      value: (r) => `${r.firstName} ${r.lastName}`.trim(),
      exportValue: (r) =>
        `${r.firstName} ${r.lastName} <${r.email}>, ${r.designation} (${CLAIM_RELATIONSHIP_LABEL[r.relationship]})`,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => (
        <>
          <div className="text-[var(--text)]">
            {r.firstName} {r.lastName}
          </div>
          <div className="flex items-center gap-1 text-xs text-[var(--text-muted)]">
            {r.email}
            {r.emailDomainMatch && (
              <MailCheck
                className="h-3.5 w-3.5 text-emerald-600"
                aria-label="Email on the company's domain"
              />
            )}
          </div>
          <div className="text-xs text-[var(--text-muted)]">
            {r.designation} · {CLAIM_RELATIONSHIP_LABEL[r.relationship]}
          </div>
        </>
      ),
    },
    {
      id: 'type',
      header: 'Type',
      type: 'enum',
      sortKey: 'subject',
      value: (r) => CLAIM_SUBJECT_LABEL[r.subject],
      headerClassName: T.th,
      cellClassName: `${T.td} text-xs`,
      cell: (r) => CLAIM_SUBJECT_LABEL[r.subject],
    },
    {
      id: 'status',
      header: 'Status',
      type: 'enum',
      sortKey: 'status',
      value: (r) => r.status,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => <ClaimStatusBadge status={r.status} />,
    },
    {
      id: 'documents',
      header: 'Documents',
      type: 'number',
      sortKey: 'documents',
      value: (r) => r.documents,
      headerClassName: T.th,
      cellClassName: `${T.td} text-xs`,
      cell: (r) => r.documents,
    },
    {
      id: 'updated',
      header: 'Updated',
      type: 'date',
      sortKey: 'updatedAt',
      value: (r) => r.updatedAt,
      headerClassName: T.th,
      cellClassName: `${T.td} text-xs text-[var(--text-muted)]`,
      cell: (r) => fmtAgo(r.updatedAt),
    },
  ];

  return (
    <XjPage
      title="Company Claims"
      description="People who represent a company listed on Hire Adda — an unclaimed profile, or a registered company that isn't verified — prove it with GST, PAN and authorisation documents. Approve, reject or ask for more; an approved claimant sets up the company's account and it becomes verified."
      permission={PERM.COMPANY_CLAIMS_VIEW}
    >
      <CountTabs
        value={tab}
        onChange={(t) => {
          setTab(t);
          setPage(1);
        }}
        tabs={[
          { key: 'review', label: 'Needs review', count: count(TAB_STATUSES.review) },
          {
            key: 'INFO_REQUESTED',
            label: 'Waiting for claimant',
            count: count(TAB_STATUSES.INFO_REQUESTED),
          },
          { key: 'APPROVED', label: 'Approved', count: count(TAB_STATUSES.APPROVED) },
          { key: 'COMPLETED', label: 'Completed', count: count(TAB_STATUSES.COMPLETED) },
          { key: 'REJECTED', label: 'Rejected', count: count(TAB_STATUSES.REJECTED) },
          { key: 'closed', label: 'Expired / cancelled', count: count(TAB_STATUSES.closed) },
          { key: 'all', label: 'All' },
        ]}
      />
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox
          value={q}
          onChange={(v) => {
            setQ(v);
            setPage(1);
          }}
          placeholder="Reference, company, claimant, email, GSTIN or PAN"
          className="w-full sm:w-96"
        />
        <FilterSelect
          value={subject}
          onChange={(v) => {
            setSubject(v);
            setPage(1);
          }}
          placeholder="Any company type"
          options={[
            { value: 'UNCLAIMED_PROFILE', label: CLAIM_SUBJECT_LABEL.UNCLAIMED_PROFILE },
            { value: 'REGISTERED_ACCOUNT', label: CLAIM_SUBJECT_LABEL.REGISTERED_ACCOUNT },
          ]}
          className="w-60"
        />
        <FilterSelect
          value={sort}
          onChange={(v) => {
            setSort(v === 'newest' ? 'newest' : 'oldest');
            setColumnSort(null);
          }}
          placeholder="Oldest first"
          options={[
            { value: 'oldest', label: 'Oldest first' },
            { value: 'newest', label: 'Newest first' },
          ]}
          className="w-40"
        />
      </div>

      <DataTable
        id="sa-company-claims"
        mode="server"
        data={rows}
        columns={columns}
        rowKey={(r) => r.id}
        serverSort={{
          value: columnSort,
          onChange: (next) => {
            setColumnSort(next);
            setPage(1);
          },
        }}
        exportCsv="company-claims"
        {...T_DATA_TABLE}
        renderBodyState={(colSpan) =>
          (isLoading || error || rows.length === 0) && (
            <TableState
              colSpan={colSpan}
              loading={isLoading}
              error={error}
              empty={!isLoading && rows.length === 0}
              emptyText="No claims here."
            />
          )
        }
      />
      {data && (
        <Pager
          page={data.page}
          pages={data.totalPages}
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
