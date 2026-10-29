'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  useUrlNumber,
  useUrlPageSize,
  useUrlParam,
  useUrlSearch,
  useUrlServerSort,
} from '@/hooks/use-url-state';
import { useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import { ROUTES } from '@/constants/routes';
import { PERM } from '@/constants/permissions';
import { xjService } from '@/services/super-admin-external-jobs.service';
import type { ClaimStatus, CompanyMatchStatus, RegistrationMatchRow } from '@/types/external-jobs';
import {
  CountTabs,
  Field,
  FilterSelect,
  Notice,
  Pager,
  SearchBox,
  StatusBadge,
  T,
  T_DATA_TABLE,
  TableState,
  XJ,
  XjPage,
  fmtAgo,
  fmtDate,
  fmtNum,
  humanise,
  textareaCls,
  useAct,
  useCan,
  PAGER_SIZES,
} from '@/components/super-admin/external-jobs/ui';
import { DataTable, sortParams, type DataTableColumn } from '@/components/ui/data-table';

const R = ROUTES.SUPER_ADMIN;

type Tab = 'profiles' | 'matches' | 'leads';
const TABS: readonly Tab[] = ['profiles', 'matches', 'leads'];

/** Auto-created company profiles, registrations that match one, and sales leads (free-routes §3.18). */
export default function CompaniesPage() {
  const [tab, setTab] = useUrlParam<Tab>('tab', 'profiles', TABS);
  return (
    <XjPage
      title="Companies"
      description="Profiles the engine created for employers of external jobs. An unclaimed page is in the directory and the sitemaps and is indexed, like any company page, until the employer opts out; an opt-out hides it."
      permission={PERM.EXTERNAL_JOBS_COMPANIES_VIEW}
    >
      <CountTabs
        tabs={[
          { key: 'profiles', label: 'Profiles' },
          { key: 'matches', label: 'Registration matches' },
          { key: 'leads', label: 'Sales leads' },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === 'profiles' && <ProfilesTab />}
      {tab === 'matches' && <MatchesTab />}
      {tab === 'leads' && <LeadsTab />}
    </XjPage>
  );
}

function ProfilesTab() {
  // Kept in the address under "profiles." (each tab has its own), so a reload
  // or coming back from a company finds the list as it was left
  const [q, setQ, query] = useUrlSearch('profiles.q', { delay: 350 });
  const [claim, setClaim] = useUrlParam('profiles.claim', '', [
    '',
    'UNCLAIMED',
    'CLAIM_PENDING',
    'OWNED',
  ]);
  const [hidden, setHidden] = useUrlParam('profiles.hidden', '', ['', 'no', 'yes']);
  const [merged, setMerged] = useUrlParam<'yes' | 'no'>('profiles.merged', 'no', ['yes', 'no']);
  const [sort, setSort] = useUrlParam<'jobs' | 'name' | 'created'>('profiles.order', 'jobs', [
    'jobs',
    'name',
    'created',
  ]);
  // A column picked in the table header; the sort menu clears it
  const [columnSort, setColumnSort] = useUrlServerSort('profiles.sort');
  const [page, setPage] = useUrlNumber('profiles.page', 1);
  const [limit, setLimit] = useUrlPageSize('profiles.size', 50, PAGER_SIZES);
  const { data, isLoading, error } = useQuery({
    queryKey: [XJ, 'companies', query, claim, hidden, merged, sort, columnSort, page, limit],
    queryFn: () =>
      xjService.companies({
        q: query || undefined,
        claimStatus: claim ? [claim as ClaimStatus] : undefined,
        hidden: (hidden || undefined) as 'yes' | 'no' | undefined,
        merged,
        sort,
        ...sortParams(columnSort),
        page,
        limit,
      }),
  });
  const rows = data?.items ?? [];
  const reset = () => setPage(1);
  type CompanyRow = (typeof rows)[number];
  const tally = (
    id: string,
    header: string,
    pick: (c: CompanyRow) => number,
    sortKey?: string,
  ): DataTableColumn<CompanyRow> => ({
    id,
    header,
    type: 'number',
    sortKey,
    value: pick,
    headerClassName: T.th,
    cellClassName: T.td,
    cell: (c) => fmtNum(pick(c)),
  });
  const columns: DataTableColumn<CompanyRow>[] = [
    {
      id: 'company',
      header: 'Company',
      sortKey: 'company',
      value: (c) => c.companyName,
      searchText: (c) => c.primaryDomain ?? c.website,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (c) => (
        <div className="flex items-center gap-2">
          {c.logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={c.logo} alt="" className="h-7 w-7 rounded object-contain" />
          ) : (
            <span className="flex h-7 w-7 items-center justify-center rounded bg-[var(--bg-tertiary)] text-xs font-semibold">
              {c.companyName.charAt(0)}
            </span>
          )}
          <div>
            <Link href={R.XJ_COMPANY(c.id)} className={T.link}>
              {c.companyName}
            </Link>
            <div className="text-xs text-[var(--text-muted)]">
              {c.primaryDomain ?? c.website ?? '—'}
            </div>
          </div>
        </div>
      ),
    },
    {
      id: 'claim',
      header: 'Claim',
      type: 'enum',
      sortKey: 'claim',
      value: (c) => c.claimStatus,
      exportValue: (c) =>
        [c.claimStatus, c.publicSearchable ? null : 'hidden', c.mergedIntoId ? 'merged' : null]
          .filter(Boolean)
          .join(', '),
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (c) => (
        <>
          <StatusBadge value={c.claimStatus} />
          {!c.publicSearchable && <div className="mt-0.5 text-xs text-amber-700">Hidden</div>}
          {c.mergedIntoId && <div className="mt-0.5 text-xs text-[var(--text-muted)]">Merged</div>}
        </>
      ),
    },
    tally('liveJobs', 'Live jobs', (c) => c.liveJobs, 'liveJobs'),
    tally('boards', 'Boards', (c) => c._count.sourceBoards, 'boards'),
    tally('aliases', 'Aliases', (c) => c._count.aliases, 'aliases'),
    tally('followers', 'Followers', (c) => c._count.followers, 'followers'),
    {
      ...tally('matches', 'Matches', (c) => c._count.registrationMatches),
      cell: (c) =>
        c._count.registrationMatches ? (
          <span className="font-medium text-amber-700">{c._count.registrationMatches}</span>
        ) : (
          '0'
        ),
    },
    {
      id: 'created',
      header: 'Created',
      type: 'date',
      sortKey: 'createdAt',
      value: (c) => c.createdAt,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (c) => fmtDate(c.createdAt),
    },
  ];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox
          value={q}
          onChange={(v) => {
            setQ(v);
            reset();
          }}
          placeholder="Name, domain or slug…"
          className="w-64"
        />
        <FilterSelect
          value={claim}
          onChange={(v) => {
            setClaim(v);
            reset();
          }}
          options={[
            { value: 'UNCLAIMED', label: 'Unclaimed' },
            { value: 'CLAIM_PENDING', label: 'Claim pending' },
            { value: 'OWNED', label: 'Owned' },
          ]}
          placeholder="Any claim status"
        />
        <FilterSelect
          value={hidden}
          onChange={(v) => {
            setHidden(v);
            reset();
          }}
          options={[
            { value: 'no', label: 'Visible' },
            { value: 'yes', label: 'Hidden' },
          ]}
          placeholder="Visible or hidden"
          className="w-44"
        />
        <FilterSelect
          value={merged === 'yes' ? 'yes' : ''}
          onChange={(v) => {
            setMerged(v === 'yes' ? 'yes' : 'no');
            reset();
          }}
          options={[{ value: 'yes', label: 'Merged away' }]}
          placeholder="Current profiles"
          className="w-44"
        />
        <FilterSelect
          value={sort}
          onChange={(v) => {
            setSort((v || 'jobs') as 'jobs' | 'name' | 'created');
            setColumnSort(null);
          }}
          options={[
            { value: 'jobs', label: 'Most jobs' },
            { value: 'name', label: 'Name' },
            { value: 'created', label: 'Newest' },
          ]}
          placeholder="Sort"
          className="w-36"
        />
      </div>
      <DataTable
        id="xj-companies"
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
        exportCsv="external-companies"
        {...T_DATA_TABLE}
        tableClassName={`${T.table} min-w-[1000px]`}
        renderBodyState={(colSpan) =>
          (isLoading || error || rows.length === 0) && (
            <TableState
              colSpan={colSpan}
              loading={isLoading}
              error={error}
              empty={!rows.length}
              emptyText="No companies match."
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
    </div>
  );
}

function MatchesTab() {
  const [status, setStatus] = useUrlParam<CompanyMatchStatus>('matches.status', 'OPEN', [
    'OPEN',
    'MERGED',
    'DISMISSED',
  ]);
  const [page, setPage] = useUrlNumber('matches.page', 1);
  const [deciding, setDeciding] = useState<RegistrationMatchRow | null>(null);
  const [sort, setSort] = useUrlServerSort('matches.sort');
  const { can } = useCan();
  const { data, isLoading, error } = useQuery({
    queryKey: [XJ, 'company-matches', status, page, sort],
    queryFn: () =>
      xjService.registrationMatches({ status: [status], page, limit: 50, ...sortParams(sort) }),
  });
  const rows = data?.items ?? [];
  const matchColumns: DataTableColumn<RegistrationMatchRow>[] = [
    {
      id: 'unclaimed',
      header: 'Unclaimed profile',
      sortKey: 'unclaimed',
      value: (m) => m.unclaimedCompany.companyName,
      searchText: (m) => m.unclaimedCompany.primaryDomain,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (m) => (
        <>
          <Link href={R.XJ_COMPANY(m.unclaimedCompany.id)} className={T.link}>
            {m.unclaimedCompany.companyName}
          </Link>
          <div className="text-xs text-[var(--text-muted)]">
            {m.unclaimedCompany.primaryDomain ?? '—'}
          </div>
        </>
      ),
    },
    {
      id: 'employer',
      header: 'Registered employer',
      value: (m) => m.employerCompany?.companyName,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (m) =>
        m.employerCompany ? (
          <>
            <div className="font-medium">
              {m.employerCompany.companyName}
              {m.employerCompany.isVerified && (
                <span className="ml-1 text-xs text-emerald-700">verified</span>
              )}
            </div>
            <div className="text-xs text-[var(--text-muted)]">
              {m.employerCompany.website ?? '—'}
            </div>
          </>
        ) : (
          <span className="text-xs text-[var(--text-muted)]">No company profile yet</span>
        ),
    },
    {
      id: 'matchedOn',
      header: 'Matched on',
      sortKey: 'matchedOn',
      value: (m) => `${humanise(m.matchedBy)}: ${m.matchedValue}`,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (m) => (
        <>
          {humanise(m.matchedBy)}: <span className="font-mono text-xs">{m.matchedValue}</span>
        </>
      ),
    },
    {
      id: 'when',
      header: 'When',
      type: 'date',
      sortKey: 'createdAt',
      value: (m) => m.createdAt,
      exportValue: (m) => (m.note ? `${m.createdAt} (${m.note})` : m.createdAt),
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (m) => (
        <>
          {fmtAgo(m.createdAt)}
          {m.note && <div className="text-xs text-[var(--text-muted)]">{m.note}</div>}
        </>
      ),
    },
    {
      id: 'decide',
      header: '',
      label: 'Decide',
      pin: 'end',
      headerClassName: T.th,
      cellClassName: `${T.td} text-right`,
      cell: (m) =>
        m.status === 'OPEN' &&
        can(PERM.EXTERNAL_JOBS_COMPANIES_CLAIMS) && (
          <Button size="sm" onClick={() => setDeciding(m)}>
            Decide
          </Button>
        ),
    },
  ];
  return (
    <div className="space-y-3">
      <p className="text-sm text-[var(--text-secondary)]">
        An employer who registered matches an unclaimed profile on domain or name. Merge the
        unclaimed profile into the employer&apos;s own (its aliases, boards, follows and reviews
        move); its live jobs are suppressed as sales leads unless the employer opted in to having
        them on its page.
      </p>
      <CountTabs
        tabs={[
          { key: 'OPEN', label: 'Open' },
          { key: 'MERGED', label: 'Merged' },
          { key: 'DISMISSED', label: 'Dismissed' },
        ]}
        value={status}
        onChange={(k) => {
          setStatus(k);
          setPage(1);
        }}
      />
      <DataTable
        id="xj-company-matches"
        mode="server"
        data={rows}
        columns={matchColumns}
        rowKey={(m) => m.id}
        serverSort={{
          value: sort,
          onChange: (next) => {
            setSort(next);
            setPage(1);
          },
        }}
        exportCsv="registration-matches"
        {...T_DATA_TABLE}
        tableClassName={`${T.table} min-w-[900px]`}
        renderBodyState={(colSpan) =>
          (isLoading || error || rows.length === 0) && (
            <TableState
              colSpan={colSpan}
              loading={isLoading}
              error={error}
              empty={!rows.length}
              emptyText="No matches here."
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
        />
      )}
      {deciding && <MatchDecisionModal match={deciding} onClose={() => setDeciding(null)} />}
    </div>
  );
}

function MatchDecisionModal({
  match,
  onClose,
}: {
  match: RegistrationMatchRow;
  onClose: () => void;
}) {
  const { act, busy } = useAct();
  const [decision, setDecision] = useState<'merge' | 'dismiss'>('merge');
  const [attachJobs, setAttachJobs] = useState(false);
  const [note, setNote] = useState('');
  async function save() {
    const res = await act(
      'decide',
      () =>
        xjService.decideMatch(match.id, { decision, attachJobs, note: note.trim() || undefined }),
      {
        success: decision === 'merge' ? 'Merged' : 'Dismissed',
      },
    );
    if (res) onClose();
  }
  return (
    <Modal
      isOpen
      onClose={onClose}
      size="lg"
      title={`${match.unclaimedCompany.companyName} → ${match.employerCompany?.companyName ?? 'the employer'}`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            isLoading={busy === 'decide'}
            disabled={decision === 'merge' && !match.employerCompany}
            onClick={save}
          >
            {decision === 'merge' ? 'Merge' : 'Dismiss'}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              checked={decision === 'merge'}
              onChange={() => setDecision('merge')}
              className="accent-primary"
            />
            The same company: merge the unclaimed profile into the employer&apos;s
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              checked={decision === 'dismiss'}
              onChange={() => setDecision('dismiss')}
              className="accent-primary"
            />
            A different company: dismiss
          </label>
        </div>
        {decision === 'merge' && !match.employerCompany && (
          <Notice tone="warning">
            The employer has not created its company profile yet; merge once it has.
          </Notice>
        )}
        {decision === 'merge' && (
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={attachJobs}
              onChange={(e) => setAttachJobs(e.target.checked)}
              className="accent-primary mt-0.5 h-4 w-4"
            />
            <span>
              The employer opted in to showing these external jobs on its page.
              <span className="block text-xs text-[var(--text-muted)]">
                Otherwise its live external jobs are suppressed and recorded as sales leads.
              </span>
            </span>
          </label>
        )}
        <Field label="Note">
          <textarea
            rows={2}
            className={textareaCls}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
      </div>
    </Modal>
  );
}

function LeadsTab() {
  const [page, setPage] = useUrlNumber('leads.page', 1);
  const { data, isLoading, error } = useQuery({
    queryKey: [XJ, 'company-leads', page],
    queryFn: () => xjService.salesLeads({ page, limit: 50 }),
  });
  const rows = data?.items ?? [];
  const leadColumns: DataTableColumn<(typeof rows)[number]>[] = [
    {
      id: 'employer',
      header: 'Employer',
      value: (l) => l.company?.companyName,
      searchText: (l) => l.company?.website,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (l) =>
        l.company ? (
          <>
            <Link href={R.XJ_COMPANY(l.company.id)} className={T.link}>
              {l.company.companyName}
            </Link>
            <div className="text-xs text-[var(--text-muted)]">{l.company.website ?? '—'}</div>
          </>
        ) : (
          '—'
        ),
    },
    {
      id: 'jobs',
      header: 'Jobs found elsewhere',
      type: 'number',
      value: (l) => l.jobs,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (l) =>
        l.company ? (
          <Link
            href={`${R.XJ_WAREHOUSE}?companyId=${l.company.id}&state=SUPPRESSED`}
            className="hover:underline"
          >
            {fmtNum(l.jobs)}
          </Link>
        ) : (
          fmtNum(l.jobs)
        ),
    },
    {
      id: 'lastSeen',
      header: 'Last seen',
      type: 'date',
      value: (l) => l.lastSeenAt,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (l) => fmtAgo(l.lastSeenAt),
    },
  ];
  return (
    <div className="space-y-3">
      <p className="text-sm text-[var(--text-secondary)]">
        Registered employers whose jobs the engine found on other sites and suppressed: they post
        elsewhere but not here.
      </p>
      <DataTable
        id="xj-company-leads"
        data={rows}
        columns={leadColumns}
        rowKey={(l, i) => l.company?.id ?? String(i)}
        exportCsv="sales-leads"
        search={false}
        {...T_DATA_TABLE}
        renderBodyState={(colSpan) =>
          (isLoading || error || rows.length === 0) && (
            <TableState
              colSpan={colSpan}
              loading={isLoading}
              error={error}
              empty={!rows.length}
              emptyText="No leads yet."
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
        />
      )}
    </div>
  );
}
