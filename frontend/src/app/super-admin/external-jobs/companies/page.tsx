'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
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
  useDebounced,
} from '@/components/super-admin/external-jobs/ui';

const R = ROUTES.SUPER_ADMIN;

type Tab = 'profiles' | 'matches' | 'leads';

/** Auto-created company profiles, registrations that match one, and sales leads (free-routes §3.18). */
export default function CompaniesPage() {
  const params = useSearchParams();
  const [tab, setTab] = useState<Tab>((params.get('tab') as Tab | null) ?? 'profiles');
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
  const [q, setQ] = useState('');
  const [claim, setClaim] = useState('');
  const [hidden, setHidden] = useState('');
  const [merged, setMerged] = useState<'yes' | 'no'>('no');
  const [sort, setSort] = useState<'jobs' | 'name' | 'created'>('jobs');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(50);
  const query = useDebounced(q);
  const { data, isLoading, error } = useQuery({
    queryKey: [XJ, 'companies', query, claim, hidden, merged, sort, page, limit],
    queryFn: () =>
      xjService.companies({
        q: query || undefined,
        claimStatus: claim ? [claim as ClaimStatus] : undefined,
        hidden: (hidden || undefined) as 'yes' | 'no' | undefined,
        merged,
        sort,
        page,
        limit,
      }),
  });
  const rows = data?.items ?? [];
  const reset = () => setPage(1);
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
          onChange={(v) => setSort((v || 'jobs') as 'jobs' | 'name' | 'created')}
          options={[
            { value: 'jobs', label: 'Most jobs' },
            { value: 'name', label: 'Name' },
            { value: 'created', label: 'Newest' },
          ]}
          placeholder="Sort"
          className="w-36"
        />
      </div>
      <div className={T.wrap}>
        <table className={`${T.table} min-w-[1000px]`}>
          <thead className={T.head}>
            <tr>
              <th className={T.th}>Company</th>
              <th className={T.th}>Claim</th>
              <th className={T.th}>Live jobs</th>
              <th className={T.th}>Boards</th>
              <th className={T.th}>Aliases</th>
              <th className={T.th}>Followers</th>
              <th className={T.th}>Matches</th>
              <th className={T.th}>Created</th>
            </tr>
          </thead>
          <tbody>
            <TableState
              colSpan={8}
              loading={isLoading}
              error={error}
              empty={!rows.length}
              emptyText="No companies match."
            />
            {rows.map((c) => (
              <tr key={c.id} className={T.row}>
                <td className={T.td}>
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
                </td>
                <td className={T.td}>
                  <StatusBadge value={c.claimStatus} />
                  {!c.publicSearchable && (
                    <div className="mt-0.5 text-xs text-amber-700">Hidden</div>
                  )}
                  {c.mergedIntoId && (
                    <div className="mt-0.5 text-xs text-[var(--text-muted)]">Merged</div>
                  )}
                </td>
                <td className={T.td}>{fmtNum(c.liveJobs)}</td>
                <td className={T.td}>{fmtNum(c._count.sourceBoards)}</td>
                <td className={T.td}>{fmtNum(c._count.aliases)}</td>
                <td className={T.td}>{fmtNum(c._count.followers)}</td>
                <td className={T.td}>
                  {c._count.registrationMatches ? (
                    <span className="font-medium text-amber-700">
                      {c._count.registrationMatches}
                    </span>
                  ) : (
                    '0'
                  )}
                </td>
                <td className={T.td}>{fmtDate(c.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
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
  const [status, setStatus] = useState<CompanyMatchStatus>('OPEN');
  const [page, setPage] = useState(1);
  const [deciding, setDeciding] = useState<RegistrationMatchRow | null>(null);
  const { can } = useCan();
  const { data, isLoading, error } = useQuery({
    queryKey: [XJ, 'company-matches', status, page],
    queryFn: () => xjService.registrationMatches({ status: [status], page, limit: 50 }),
  });
  const rows = data?.items ?? [];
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
      <div className={T.wrap}>
        <table className={`${T.table} min-w-[900px]`}>
          <thead className={T.head}>
            <tr>
              <th className={T.th}>Unclaimed profile</th>
              <th className={T.th}>Registered employer</th>
              <th className={T.th}>Matched on</th>
              <th className={T.th}>When</th>
              <th className={T.th} />
            </tr>
          </thead>
          <tbody>
            <TableState
              colSpan={5}
              loading={isLoading}
              error={error}
              empty={!rows.length}
              emptyText="No matches here."
            />
            {rows.map((m) => (
              <tr key={m.id} className={T.row}>
                <td className={T.td}>
                  <Link href={R.XJ_COMPANY(m.unclaimedCompany.id)} className={T.link}>
                    {m.unclaimedCompany.companyName}
                  </Link>
                  <div className="text-xs text-[var(--text-muted)]">
                    {m.unclaimedCompany.primaryDomain ?? '—'}
                  </div>
                </td>
                <td className={T.td}>
                  {m.employerCompany ? (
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
                  )}
                </td>
                <td className={T.td}>
                  {humanise(m.matchedBy)}:{' '}
                  <span className="font-mono text-xs">{m.matchedValue}</span>
                </td>
                <td className={T.td}>
                  {fmtAgo(m.createdAt)}
                  {m.note && <div className="text-xs text-[var(--text-muted)]">{m.note}</div>}
                </td>
                <td className={`${T.td} text-right`}>
                  {m.status === 'OPEN' && can(PERM.EXTERNAL_JOBS_COMPANIES_CLAIMS) && (
                    <Button size="sm" onClick={() => setDeciding(m)}>
                      Decide
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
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
  const [page, setPage] = useState(1);
  const { data, isLoading, error } = useQuery({
    queryKey: [XJ, 'company-leads', page],
    queryFn: () => xjService.salesLeads({ page, limit: 50 }),
  });
  const rows = data?.items ?? [];
  return (
    <div className="space-y-3">
      <p className="text-sm text-[var(--text-secondary)]">
        Registered employers whose jobs the engine found on other sites and suppressed: they post
        elsewhere but not here.
      </p>
      <div className={T.wrap}>
        <table className={T.table}>
          <thead className={T.head}>
            <tr>
              <th className={T.th}>Employer</th>
              <th className={T.th}>Jobs found elsewhere</th>
              <th className={T.th}>Last seen</th>
            </tr>
          </thead>
          <tbody>
            <TableState
              colSpan={3}
              loading={isLoading}
              error={error}
              empty={!rows.length}
              emptyText="No leads yet."
            />
            {rows.map((l, i) => (
              <tr key={l.company?.id ?? i} className={T.row}>
                <td className={T.td}>
                  {l.company ? (
                    <>
                      <Link href={R.XJ_COMPANY(l.company.id)} className={T.link}>
                        {l.company.companyName}
                      </Link>
                      <div className="text-xs text-[var(--text-muted)]">
                        {l.company.website ?? '—'}
                      </div>
                    </>
                  ) : (
                    '—'
                  )}
                </td>
                <td className={T.td}>
                  {l.company ? (
                    <Link
                      href={`${R.XJ_WAREHOUSE}?companyId=${l.company.id}&state=SUPPRESSED`}
                      className="hover:underline"
                    >
                      {fmtNum(l.jobs)}
                    </Link>
                  ) : (
                    fmtNum(l.jobs)
                  )}
                </td>
                <td className={T.td}>{fmtAgo(l.lastSeenAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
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
