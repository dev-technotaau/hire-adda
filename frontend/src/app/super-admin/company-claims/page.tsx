'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { BadgeCheck, Building2, MailCheck } from 'lucide-react';
import {
  CountTabs,
  FilterSelect,
  Pager,
  SearchBox,
  T,
  TableState,
  XjPage,
  fmtAgo,
  fmtDateTime,
  useDebounced,
} from '@/components/super-admin/external-jobs/ui';
import ClaimStatusBadge from '@/components/company-claim/ClaimStatusBadge';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';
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

export default function CompanyClaimsPage() {
  const [tab, setTab] = useState<Tab>('review');
  const [q, setQ] = useState('');
  const [subject, setSubject] = useState('');
  const [sort, setSort] = useState<'oldest' | 'newest'>('oldest');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const search = useDebounced(q);

  const { data, isLoading, error } = useQuery({
    queryKey: ['company-claims', 'list', { tab, search, subject, sort, page, limit }],
    queryFn: () =>
      superAdminCompanyClaimsService.list({
        status: TAB_STATUSES[tab],
        subject: (subject || undefined) as ClaimSubject | undefined,
        q: search,
        sort,
        page,
        limit,
      }),
    placeholderData: (prev) => prev,
  });
  const counts = data?.statusCounts ?? {};
  const count = (statuses: ClaimStatus[]) => statuses.reduce((sum, s) => sum + (counts[s] ?? 0), 0);
  const rows = data?.items ?? [];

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
          onChange={(v) => setSort(v === 'newest' ? 'newest' : 'oldest')}
          placeholder="Oldest first"
          options={[
            { value: 'oldest', label: 'Oldest first' },
            { value: 'newest', label: 'Newest first' },
          ]}
          className="w-40"
        />
      </div>

      <div className={T.wrap}>
        <table className={T.table}>
          <thead className={T.head}>
            <tr>
              <th className={T.th}>Claim</th>
              <th className={T.th}>Company</th>
              <th className={T.th}>Claimant</th>
              <th className={T.th}>Type</th>
              <th className={T.th}>Status</th>
              <th className={T.th}>Documents</th>
              <th className={T.th}>Updated</th>
            </tr>
          </thead>
          <tbody>
            <TableState
              colSpan={7}
              loading={isLoading}
              error={error}
              empty={!isLoading && rows.length === 0}
              emptyText="No claims here."
            />
            {rows.map((r) => (
              <tr key={r.id} className={T.row}>
                <td className={T.td}>
                  <Link
                    href={ROUTES.SUPER_ADMIN.COMPANY_CLAIM(r.id)}
                    className={`${T.link} font-mono`}
                  >
                    {r.reference}
                  </Link>
                  <div className="text-xs text-[var(--text-muted)]">{fmtDateTime(r.createdAt)}</div>
                </td>
                <td className={T.td}>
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
                </td>
                <td className={T.td}>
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
                </td>
                <td className={`${T.td} text-xs`}>{CLAIM_SUBJECT_LABEL[r.subject]}</td>
                <td className={T.td}>
                  <ClaimStatusBadge status={r.status} />
                </td>
                <td className={`${T.td} text-xs`}>{r.documents}</td>
                <td className={`${T.td} text-xs text-[var(--text-muted)]`}>
                  {fmtAgo(r.updatedAt)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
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
