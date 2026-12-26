'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Plus, RefreshCw, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import {
  CountTabs,
  ErrorBox,
  Field,
  FilterSelect,
  Kpi,
  Loading,
  Notice,
  Pager,
  PAGER_SIZES,
  SearchBox,
  Section,
  T,
  T_DATA_TABLE,
  TableState,
  XjPage,
  fmtAgo,
  fmtDateTime,
  inputCls,
  textareaCls,
  useAct,
  useCan,
} from '@/components/super-admin/external-jobs/ui';
import {
  CaseStatusBadge,
  CompanyCell,
  SeverityBadge,
} from '@/components/company-integrity/admin/IntegrityBadges';
import {
  CaseLink,
  GroupCases,
  GroupCompanies,
  GroupToggle,
  Reasons,
  summaryOf,
} from '@/components/company-integrity/admin/CaseGroupRows';
import { PERM } from '@/constants/permissions';
import { DataTable, sortParams, type DataTableColumn } from '@/components/ui/data-table';
import { ROUTES } from '@/constants/routes';
import {
  useUrlNumber,
  useUrlPageSize,
  useUrlParam,
  useUrlSearch,
  useUrlServerSort,
} from '@/hooks/use-url-state';
import { superAdminIntegrityService } from '@/services/company-integrity.service';
import {
  CASE_KIND_LABEL,
  CASE_SOURCE_LABEL,
  reasonLabel,
  type BlockType,
  type CaseGroup,
  type CaseKind,
  type CaseSource,
  type CaseStatus,
  type IntegritySettings,
  type Severity,
} from '@/types/company-integrity';
import DatePicker from '@/components/ui/DatePicker';

/**
 * Super Admin → Company Integrity: duplicate and impersonating companies.
 * Cases come from the registration and profile checks, the nightly sweep,
 * verified owners ("that's not us") and public reports; reviewers decide
 * them and act on the company (hold, restrict, suspend, merge, block). Those
 * about the same companies are one row that unfolds.
 */

type Tab = 'cases' | 'matches' | 'blocklist' | 'settings';
const TABS: Tab[] = ['cases', 'matches', 'blocklist', 'settings'];

export default function CompanyIntegrityPage() {
  return (
    <Suspense fallback={null}>
      <IntegrityConsole />
    </Suspense>
  );
}

function IntegrityConsole() {
  const params = useSearchParams();
  const router = useRouter();
  // The tab lives in the URL (notifications link to ?tab=matches)
  const fromUrl = params.get('tab') as Tab | null;
  const tab: Tab = fromUrl && TABS.includes(fromUrl) ? fromUrl : 'cases';

  const { data: overview } = useQuery({
    queryKey: ['xj', 'integrity', 'overview'],
    queryFn: () => superAdminIntegrityService.overview(),
  });

  return (
    <XjPage
      title="Company Integrity"
      description="Duplicate and impersonating companies. Registration and every company save are checked against the companies already here; what gets through, the nightly sweep finds, and verified owners and the public can report. Decide each case and act on the company."
      permission={PERM.COMPANY_INTEGRITY_VIEW}
    >
      {overview && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Kpi
            label="Open: critical / high"
            value={`${overview.openBySeverity.CRITICAL} / ${overview.openBySeverity.HIGH}`}
            tone={
              overview.openBySeverity.CRITICAL + overview.openBySeverity.HIGH > 0
                ? 'error'
                : undefined
            }
          />
          <Kpi
            label="Open: medium / low"
            value={`${overview.openBySeverity.MEDIUM} / ${overview.openBySeverity.LOW}`}
          />
          <Kpi
            label="Held / restricted companies"
            value={`${overview.held.underReview} / ${overview.held.restricted}`}
            tone={overview.held.underReview > 0 ? 'warning' : undefined}
          />
          <Kpi
            label="Unclaimed pages to merge"
            value={overview.unclaimedMatches.open}
            hint={
              overview.unclaimedMatches.employerConfirmed
                ? `${overview.unclaimedMatches.employerConfirmed} confirmed by the employer`
                : undefined
            }
          />
          <Kpi
            label="Last sweep"
            value={overview.lastSweep ? fmtAgo(overview.lastSweep.at) : 'Never'}
            hint={
              overview.lastSweep
                ? `${overview.lastSweep.scanned} companies · ${overview.lastSweep.opened} new case(s)${overview.lastSweep.closed ? ` · ${overview.lastSweep.closed} closed` : ''}`
                : 'Runs daily at 09:10 IST'
            }
          />
        </div>
      )}
      {overview && !overview.registryConfigured && (
        <Notice tone="info">
          No GST registry is connected, so reviewers check GSTINs by hand on the GST portal. Set
          GST_REGISTRY_PROVIDER and its keys to see the registry&apos;s answer on every case,
          verification and claim.
        </Notice>
      )}

      <CountTabs
        value={tab}
        onChange={(t) => router.replace(`${ROUTES.SUPER_ADMIN.COMPANY_INTEGRITY}?tab=${t}`)}
        tabs={[
          { key: 'cases', label: 'Cases', count: overview?.byStatus.OPEN },
          { key: 'matches', label: 'Unclaimed pages', count: overview?.unclaimedMatches.open },
          { key: 'blocklist', label: 'Blocklist', count: overview?.blocklist },
          { key: 'settings', label: 'Settings' },
        ]}
      />
      {tab === 'cases' && <CasesTab />}
      {tab === 'matches' && <MatchesTab />}
      {tab === 'blocklist' && <BlocklistTab />}
      {tab === 'settings' && <SettingsTab />}
    </XjPage>
  );
}

// ── Cases ───────────────────────────────────────────────────────────────

const STATUS_TABS: Array<{ key: string; label: string; statuses: CaseStatus[] }> = [
  { key: 'open', label: 'Open', statuses: ['OPEN'] },
  { key: 'resolved', label: 'Resolved', statuses: ['RESOLVED'] },
  { key: 'dismissed', label: 'Dismissed', statuses: ['DISMISSED'] },
  { key: 'all', label: 'All', statuses: ['OPEN', 'RESOLVED', 'DISMISSED'] },
];
const CASE_STATUS_KEYS = STATUS_TABS.map((s) => s.key);
const SEVERITY_KEYS = ['', 'CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];
const CASE_KIND_KEYS = ['', ...Object.keys(CASE_KIND_LABEL)];
const CASE_SOURCE_KEYS = ['', ...Object.keys(CASE_SOURCE_LABEL)];
const CASE_ORDERS = ['severity', 'newest', 'oldest'] as const;
type CaseOrder = (typeof CASE_ORDERS)[number];

function CasesTab() {
  const { can } = useCan();
  // Kept in the address (the search after a pause); switching the console
  // tab starts the next one clean
  const [status, setStatus] = useUrlParam<string>('status', 'open', CASE_STATUS_KEYS);
  const [severity, setSeverity] = useUrlParam('severity', '', SEVERITY_KEYS);
  const [kind, setKind] = useUrlParam('kind', '', CASE_KIND_KEYS);
  const [source, setSource] = useUrlParam('source', '', CASE_SOURCE_KEYS);
  const [sort, setSort] = useUrlParam<CaseOrder>('order', 'severity', CASE_ORDERS);
  // A column picked in the table header; the sort menu clears it
  const [columnSort, setColumnSort] = useUrlServerSort();
  const [q, setQ, search] = useUrlSearch('q', { delay: 350 });
  const [page, setPage] = useUrlNumber('page', 1);
  const [limit, setLimit] = useUrlPageSize('size', 25, PAGER_SIZES);
  const [creating, setCreating] = useState(false);
  /** The groups unfolded, by id */
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  const statuses = STATUS_TABS.find((s) => s.key === status)?.statuses ?? ['OPEN'];

  const { data, isLoading, error } = useQuery({
    queryKey: [
      'xj',
      'integrity',
      'cases',
      { status, severity, kind, source, sort, columnSort, search, page, limit },
    ],
    queryFn: () =>
      superAdminIntegrityService.caseGroups({
        status: statuses,
        severity: severity ? [severity as Severity] : undefined,
        kind: kind ? [kind as CaseKind] : undefined,
        source: source ? [source as CaseSource] : undefined,
        q: search,
        sort,
        ...sortParams(columnSort),
        page,
        limit,
      }),
    placeholderData: (prev) => prev,
  });
  // A row is a group: a single case reads as it always did, more of them as
  // what they come to, unfolding to each
  const rows = (data?.items ?? []).map((group) => ({ group, sum: summaryOf(group) }));
  type GroupRow = { group: CaseGroup; sum: ReturnType<typeof summaryOf> };
  const only = ({ group }: GroupRow) => (group.total === 1 ? group.cases[0] : null);
  const toggle = (id: string) =>
    setUnfolded((was) => {
      const next = new Set(was);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const columns: DataTableColumn<GroupRow>[] = [
    {
      id: 'case',
      header: 'Case',
      sortKey: 'reference',
      value: ({ group }) => group.cases.map((c) => c.reference).join(', '),
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => {
        const one = only(r);
        return one ? (
          <CaseLink row={one} />
        ) : (
          <GroupToggle
            group={r.group}
            opened={r.sum.opened}
            open={unfolded.has(r.group.id)}
            onToggle={() => toggle(r.group.id)}
          />
        );
      },
    },
    {
      id: 'company',
      header: 'Company',
      sortKey: 'company',
      value: (r) =>
        only(r)?.subject.companyName ??
        (r.sum.others.length ? r.sum.others : [r.group.main]).map((c) => c.companyName).join(', '),
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => {
        const one = only(r);
        if (one) return <CompanyCell company={one.subject} />;
        // Several cases about one company and no other (reports)
        if (!r.sum.others.length) return <CompanyCell company={r.group.main} />;
        return <GroupCompanies others={r.sum.others} count={r.group.companies - 1} />;
      },
    },
    {
      id: 'matched',
      header: 'Looks like',
      sortKey: 'matched',
      value: (r) => {
        const one = only(r);
        if (one) return one.matched?.companyName;
        return r.sum.others.length ? r.group.main.companyName : null;
      },
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => {
        const one = only(r);
        if (one) return <CompanyCell company={one.matched} />;
        return <CompanyCell company={r.sum.others.length ? r.group.main : null} />;
      },
    },
    {
      id: 'kind',
      header: 'Kind',
      type: 'enum',
      sortKey: 'kind',
      value: ({ sum }) => sum.kinds.map((k) => CASE_KIND_LABEL[k]).join(', '),
      headerClassName: T.th,
      cellClassName: `${T.td} text-xs`,
      cell: ({ sum }) => sum.kinds.map((k) => CASE_KIND_LABEL[k]).join(', '),
    },
    {
      id: 'severity',
      header: 'Severity',
      type: 'enum',
      sortKey: 'severity',
      value: ({ sum }) => sum.severity,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: ({ sum }) => <SeverityBadge severity={sum.severity} />,
    },
    {
      id: 'reasons',
      header: 'What matched',
      value: ({ sum }) =>
        [...sum.reasons.map((c) => reasonLabel(c)), sum.notUs ? 'Owner: not us' : null]
          .filter(Boolean)
          .join(', '),
      headerClassName: T.th,
      cellClassName: T.td,
      cell: ({ sum }) => <Reasons codes={sum.reasons} notUs={sum.notUs} />,
    },
    {
      id: 'status',
      header: 'Status',
      type: 'enum',
      sortKey: 'status',
      value: ({ sum }) => sum.statuses.join(', '),
      headerClassName: T.th,
      cellClassName: T.td,
      cell: ({ sum }) => (
        <div className="flex flex-wrap gap-1">
          {sum.statuses.map((s) => (
            <CaseStatusBadge key={s} status={s} />
          ))}
        </div>
      ),
    },
    {
      id: 'updated',
      header: 'Updated',
      type: 'date',
      sortKey: 'updatedAt',
      value: ({ sum }) => sum.updated,
      headerClassName: T.th,
      cellClassName: `${T.td} text-xs text-[var(--text-muted)]`,
      cell: ({ sum }) => fmtAgo(sum.updated),
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <CountTabs
          value={status}
          onChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
          tabs={STATUS_TABS.map((s) => ({ key: s.key, label: s.label }))}
        />
        <SearchBox
          value={q}
          onChange={(v) => {
            setQ(v);
            setPage(1);
          }}
          placeholder="Reference, company or reporter email"
          className="w-full sm:w-72"
        />
        <FilterSelect
          value={severity}
          onChange={(v) => {
            setSeverity(v);
            setPage(1);
          }}
          placeholder="Any severity"
          options={['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].map((s) => ({ value: s, label: s }))}
          className="w-36"
        />
        <FilterSelect
          value={kind}
          onChange={(v) => {
            setKind(v);
            setPage(1);
          }}
          placeholder="Any kind"
          options={Object.entries(CASE_KIND_LABEL).map(([value, label]) => ({ value, label }))}
          className="w-40"
        />
        <FilterSelect
          value={source}
          onChange={(v) => {
            setSource(v);
            setPage(1);
          }}
          placeholder="Any source"
          options={Object.entries(CASE_SOURCE_LABEL).map(([value, label]) => ({ value, label }))}
          className="w-40"
        />
        <FilterSelect
          value={sort}
          onChange={(v) => {
            setSort((v || 'severity') as CaseOrder);
            setColumnSort(null);
          }}
          placeholder="Most severe first"
          options={[
            { value: 'severity', label: 'Most severe first' },
            { value: 'newest', label: 'Newest first' },
            { value: 'oldest', label: 'Oldest first' },
          ]}
          className="w-44"
        />
        {can(PERM.COMPANY_INTEGRITY_DECIDE) && (
          <Button
            size="sm"
            variant="outline"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={() => setCreating(true)}
          >
            Open a case
          </Button>
        )}
      </div>

      <DataTable
        id="sa-integrity-cases"
        mode="server"
        data={rows}
        columns={columns}
        rowKey={(r) => r.group.id}
        serverSort={{
          value: columnSort,
          onChange: (next) => {
            setColumnSort(next);
            setPage(1);
          },
        }}
        exportCsv="integrity-cases"
        {...T_DATA_TABLE}
        className={`${T.wrap} @container`}
        renderAfterRow={({ group }, _index, colSpan) =>
          group.total > 1 && unfolded.has(group.id) ? (
            <GroupCases group={group} colSpan={colSpan} />
          ) : null
        }
        renderBodyState={(colSpan) =>
          (isLoading || error || rows.length === 0) && (
            <TableState
              colSpan={colSpan}
              loading={isLoading}
              error={error}
              empty={!isLoading && rows.length === 0}
              emptyText="No cases here."
            />
          )
        }
      />
      {data && data.cases > data.total && (
        <p className="text-xs text-[var(--text-muted)]">
          {data.cases} cases in {data.total} {data.total === 1 ? 'row' : 'rows'}: those about the
          same companies share one.
          {data.partial &&
            ' There are too many to group them all: filter the list to see the rest.'}
        </p>
      )}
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
      {creating && <CreateCaseModal onClose={() => setCreating(false)} />}
    </div>
  );
}

function CreateCaseModal({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const { act, busy } = useAct();
  const [subjectId, setSubjectId] = useState('');
  const [matchedId, setMatchedId] = useState('');
  const [kind, setKind] = useState<CaseKind>('DUPLICATE');
  const [severity, setSeverity] = useState<Severity>('MEDIUM');
  const [note, setNote] = useState('');
  const uuid = /^[0-9a-f-]{36}$/i;
  const submit = async () => {
    const res = await act(
      'create',
      () =>
        superAdminIntegrityService.createCase({
          subjectCompanyId: subjectId.trim(),
          matchedCompanyId: matchedId.trim() || undefined,
          kind,
          severity,
          note: note.trim(),
        }),
      { success: 'Case opened' },
    );
    if (res) router.push(ROUTES.SUPER_ADMIN.COMPANY_INTEGRITY_CASE(res.id));
  };
  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Open a case"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            isLoading={busy === 'create'}
            disabled={!uuid.test(subjectId.trim()) || note.trim().length < 5}
            onClick={submit}
          >
            Open case
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <Field
          label="Company under suspicion (company id)"
          hint="From its page in Users or External Jobs → Companies."
        >
          <input
            className={inputCls}
            value={subjectId}
            onChange={(e) => setSubjectId(e.target.value)}
          />
        </Field>
        <Field label="Company it looks like (company id, optional)">
          <input
            className={inputCls}
            value={matchedId}
            onChange={(e) => setMatchedId(e.target.value)}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Kind">
            <select
              className={inputCls}
              value={kind}
              onChange={(e) => setKind(e.target.value as CaseKind)}
            >
              {Object.entries(CASE_KIND_LABEL).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Severity">
            <select
              className={inputCls}
              value={severity}
              onChange={(e) => setSeverity(e.target.value as Severity)}
            >
              {['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Why (internal)">
          <textarea
            className={textareaCls}
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
      </div>
    </Modal>
  );
}

// ── Unclaimed pages ─────────────────────────────────────────────────────

function MatchesTab() {
  const { can } = useCan();
  const { act, busy } = useAct();
  const [status, setStatus] = useUrlParam<'OPEN' | 'MERGED' | 'DISMISSED'>('status', 'OPEN', [
    'OPEN',
    'MERGED',
    'DISMISSED',
  ]);
  const [page, setPage] = useUrlNumber('page', 1);
  const [sort, setSort] = useUrlServerSort();
  const { data, isLoading, error } = useQuery({
    queryKey: ['xj', 'integrity', 'matches', { status, page, sort }],
    queryFn: () =>
      superAdminIntegrityService.matches({
        status: [status],
        page,
        limit: 50,
        ...sortParams(sort),
      }),
    placeholderData: (prev) => prev,
  });
  const rows = data?.items ?? [];
  const canDecide = can(PERM.COMPANY_INTEGRITY_DECIDE);
  type MatchRow = (typeof rows)[number];
  const columns: DataTableColumn<MatchRow>[] = [
    {
      id: 'unclaimed',
      header: 'Unclaimed page',
      sortKey: 'unclaimed',
      value: (m) => m.unclaimedCompany.companyName,
      searchText: (m) => m.unclaimedCompany.primaryDomain,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (m) => (
        <>
          {m.unclaimedCompany.slug ? (
            <Link
              href={ROUTES.PUBLIC.COMPANY_PUBLIC(m.unclaimedCompany.slug)}
              target="_blank"
              className={T.link}
            >
              {m.unclaimedCompany.companyName}
            </Link>
          ) : (
            m.unclaimedCompany.companyName
          )}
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
          <CompanyCell
            company={{
              companyName: m.employerCompany.companyName,
              logo: null,
              isVerified: m.employerCompany.isVerified,
              integrityStatus: m.employerCompany.integrityStatus,
            }}
          />
        ) : (
          <span className="text-xs text-[var(--text-muted)]">Profile not set up yet</span>
        ),
    },
    {
      id: 'matchedBy',
      header: 'Matched by',
      sortKey: 'matchedBy',
      value: (m) => `${m.matchedBy === 'DOMAIN' ? 'Domain' : 'Name'}: ${m.matchedValue}`,
      headerClassName: T.th,
      cellClassName: `${T.td} text-xs`,
      cell: (m) => (
        <>
          {m.matchedBy === 'DOMAIN' ? 'Domain' : 'Name'}: {m.matchedValue}
        </>
      ),
    },
    {
      id: 'confirmed',
      header: 'Employer says',
      type: 'date',
      sortKey: 'confirmed',
      value: (m) => m.employerConfirmedAt,
      headerClassName: T.th,
      cellClassName: `${T.td} text-xs`,
      cell: (m) =>
        m.employerConfirmedAt ? (
          <span className="font-medium text-emerald-700">
            It&apos;s ours ({fmtAgo(m.employerConfirmedAt)})
          </span>
        ) : (
          '—'
        ),
    },
    {
      id: 'found',
      header: 'Found',
      type: 'date',
      sortKey: 'createdAt',
      value: (m) => m.createdAt,
      headerClassName: T.th,
      cellClassName: `${T.td} text-xs text-[var(--text-muted)]`,
      cell: (m) => fmtAgo(m.createdAt),
    },
    ...(canDecide && status === 'OPEN'
      ? [
          {
            id: 'actions',
            header: '',
            label: 'Actions',
            pin: 'end',
            headerClassName: T.th,
            cellClassName: T.td,
            cell: (m) => (
              <div className="flex gap-2">
                <Button
                  size="sm"
                  disabled={!m.companyId}
                  isLoading={busy === `merge:${m.id}`}
                  onClick={() =>
                    act(
                      `merge:${m.id}`,
                      () =>
                        superAdminIntegrityService.decideMatch(m.id, {
                          decision: 'merge',
                          attachJobs: false,
                        }),
                      {
                        confirm: {
                          title: `Merge ${m.unclaimedCompany.companyName}`,
                          message: `Its followers, reviews and links move into ${m.employerCompany?.companyName ?? 'the employer'}'s profile, and its page points there. Its external jobs are suppressed unless the employer opted in.`,
                          confirmLabel: 'Merge',
                        },
                        success: 'Merged',
                      },
                    )
                  }
                >
                  Merge
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  isLoading={busy === `dismiss:${m.id}`}
                  onClick={() =>
                    act(
                      `dismiss:${m.id}`,
                      () =>
                        superAdminIntegrityService.decideMatch(m.id, {
                          decision: 'dismiss',
                          attachJobs: false,
                        }),
                      { success: 'Dismissed' },
                    )
                  }
                >
                  Not the same
                </Button>
              </div>
            ),
          } satisfies DataTableColumn<MatchRow>,
        ]
      : []),
  ];
  return (
    <div className="space-y-3">
      <p className="text-sm text-[var(--text-secondary)]">
        Pages made from public job listings that match a registered employer by domain or name.
        Merging moves the page&apos;s followers, reviews and links into the employer&apos;s profile
        and points the old page at it. Pages the employer confirmed are listed first.
      </p>
      <CountTabs
        value={status}
        onChange={(v) => {
          setStatus(v);
          setPage(1);
        }}
        tabs={[
          { key: 'OPEN', label: 'Open' },
          { key: 'MERGED', label: 'Merged' },
          { key: 'DISMISSED', label: 'Dismissed' },
        ]}
      />
      <DataTable
        id="sa-integrity-matches"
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
        exportCsv="unclaimed-matches"
        {...T_DATA_TABLE}
        renderBodyState={(colSpan) =>
          (isLoading || error || rows.length === 0) && (
            <TableState
              colSpan={colSpan}
              loading={isLoading}
              error={error}
              empty={!isLoading && rows.length === 0}
              emptyText="Nothing to merge."
            />
          )
        }
      />
      {data && data.pages > 1 && (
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

// ── Blocklist ───────────────────────────────────────────────────────────

const BLOCK_TYPES: Array<{ value: BlockType; label: string; hint: string }> = [
  { value: 'GSTIN', label: 'GSTIN', hint: '15 characters' },
  { value: 'PAN', label: 'PAN', hint: 'Blocks the legal entity' },
  { value: 'CIN', label: 'CIN', hint: '21 characters' },
  { value: 'LLPIN', label: 'LLPIN', hint: 'AAA-9999' },
  { value: 'DOMAIN', label: 'Domain', hint: 'A website or email domain, e.g. fake-acme.com' },
  { value: 'EMAIL', label: 'Email address', hint: 'One address' },
  { value: 'NAME', label: 'Company name', hint: 'Block it, or protect a brand (Review)' },
];
const BLOCK_TYPE_KEYS = ['', ...BLOCK_TYPES.map((t) => t.value)];

function BlocklistTab() {
  const { can } = useCan();
  const { act, busy } = useAct();
  // Kept in the address (the search after a pause), like the cases
  const [type, setType] = useUrlParam('type', '', BLOCK_TYPE_KEYS);
  const [q, setQ, search] = useUrlSearch('q', { delay: 350 });
  const [page, setPage] = useUrlNumber('page', 1);
  const [adding, setAdding] = useState(false);
  const [sort, setSort] = useUrlServerSort();
  const { data, isLoading, error } = useQuery({
    queryKey: ['xj', 'integrity', 'blocklist', { type, search, page, sort }],
    queryFn: () =>
      superAdminIntegrityService.blocklist({
        type: (type || undefined) as BlockType | undefined,
        q: search,
        page,
        limit: 50,
        ...sortParams(sort),
      }),
    placeholderData: (prev) => prev,
  });
  const rows = data?.items ?? [];
  const canEdit = can(PERM.COMPANY_INTEGRITY_BLOCKLIST);
  type BlockRow = (typeof rows)[number];
  const columns: DataTableColumn<BlockRow>[] = [
    {
      id: 'type',
      header: 'Type',
      type: 'enum',
      sortKey: 'type',
      value: (b) => BLOCK_TYPES.find((t) => t.value === b.type)?.label,
      headerClassName: T.th,
      cellClassName: `${T.td} text-xs`,
      cell: (b) => BLOCK_TYPES.find((t) => t.value === b.type)?.label,
    },
    {
      id: 'value',
      header: 'Value',
      sortKey: 'value',
      value: (b) => b.value,
      headerClassName: T.th,
      cellClassName: `${T.td} font-mono text-xs`,
      cell: (b) => b.value,
    },
    {
      id: 'action',
      header: 'Action',
      type: 'enum',
      sortKey: 'action',
      value: (b) => (b.action === 'BLOCK' ? 'Block' : 'Review (protected)'),
      headerClassName: T.th,
      cellClassName: `${T.td} text-xs`,
      cell: (b) => (b.action === 'BLOCK' ? 'Block' : 'Review (protected)'),
    },
    {
      id: 'reason',
      header: 'Reason',
      sortKey: 'reason',
      value: (b) => b.reason,
      headerClassName: T.th,
      cellClassName: `${T.td} text-xs`,
      cell: (b) => (
        <>
          {b.reason}
          {b.caseId && (
            <Link
              href={ROUTES.SUPER_ADMIN.COMPANY_INTEGRITY_CASE(b.caseId)}
              className={`${T.link} ml-1`}
            >
              case
            </Link>
          )}
        </>
      ),
    },
    {
      id: 'added',
      header: 'Added',
      type: 'date',
      sortKey: 'createdAt',
      value: (b) => b.createdAt,
      exportValue: (b) =>
        `${fmtDateTime(b.createdAt)}${b.createdByName ? ` · ${b.createdByName}` : ''}`,
      headerClassName: T.th,
      cellClassName: `${T.td} text-xs text-[var(--text-muted)]`,
      cell: (b) => (
        <>
          {fmtDateTime(b.createdAt)}
          {b.createdByName ? ` · ${b.createdByName}` : ''}
        </>
      ),
    },
    {
      id: 'expires',
      header: 'Expires',
      type: 'date',
      sortKey: 'expiresAt',
      value: (b) => b.expiresAt,
      exportValue: (b) => (b.expiresAt ? fmtDateTime(b.expiresAt) : 'Never'),
      headerClassName: T.th,
      cellClassName: `${T.td} text-xs`,
      cell: (b) => (b.expiresAt ? fmtDateTime(b.expiresAt) : 'Never'),
    },
    ...(canEdit
      ? [
          {
            id: 'remove',
            header: '',
            label: 'Remove',
            pin: 'end',
            headerClassName: T.th,
            cellClassName: T.td,
            cell: (b) => (
              <Button
                size="sm"
                variant="ghost"
                isLoading={busy === b.id}
                leftIcon={<Trash2 className="h-4 w-4" />}
                onClick={() =>
                  act(b.id, () => superAdminIntegrityService.removeBlock(b.id), {
                    confirm: {
                      title: 'Remove this entry',
                      message: `${b.value} can be used for new companies again.`,
                      confirmLabel: 'Remove',
                    },
                    success: 'Removed',
                  })
                }
              >
                Remove
              </Button>
            ),
          } satisfies DataTableColumn<BlockRow>,
        ]
      : []),
  ];
  return (
    <div className="space-y-3">
      <p className="text-sm text-[var(--text-secondary)]">
        <strong>Block</strong>: no new company, claim or verification may use the value.{' '}
        <strong>Review</strong> (names only): a protected brand. A company named with it or
        containing it must confirm it is a different business and is held for review.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox
          value={q}
          onChange={(v) => {
            setQ(v);
            setPage(1);
          }}
          placeholder="Search values"
          className="w-full sm:w-72"
        />
        <FilterSelect
          value={type}
          onChange={(v) => {
            setType(v);
            setPage(1);
          }}
          placeholder="Any type"
          options={BLOCK_TYPES.map((t) => ({ value: t.value, label: t.label }))}
          className="w-44"
        />
        {canEdit && (
          <Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>
            Add
          </Button>
        )}
      </div>
      <DataTable
        id="sa-integrity-blocklist"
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
        exportCsv="identity-blocklist"
        {...T_DATA_TABLE}
        renderBodyState={(colSpan) =>
          (isLoading || error || rows.length === 0) && (
            <TableState
              colSpan={colSpan}
              loading={isLoading}
              error={error}
              empty={!isLoading && rows.length === 0}
              emptyText="Nothing blocked."
            />
          )
        }
      />
      {data && data.pages > 1 && (
        <Pager
          page={data.page}
          pages={data.pages}
          total={data.total}
          limit={data.limit}
          onPage={setPage}
        />
      )}
      {adding && <AddBlockModal onClose={() => setAdding(false)} />}
    </div>
  );
}

function AddBlockModal({ onClose }: { onClose: () => void }) {
  const { act, busy } = useAct();
  const [type, setType] = useState<BlockType>('GSTIN');
  const [value, setValue] = useState('');
  const [action, setAction] = useState<'BLOCK' | 'REVIEW'>('BLOCK');
  const [reason, setReason] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const submit = async () => {
    const res = await act(
      'add',
      () =>
        superAdminIntegrityService.addBlock({
          type,
          value: value.trim(),
          action: type === 'NAME' ? action : 'BLOCK',
          reason: reason.trim(),
          expiresAt: expiresAt ? new Date(expiresAt).toISOString() : undefined,
        }),
      { success: 'Added' },
    );
    if (res) onClose();
  };
  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Add to the blocklist"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            isLoading={busy === 'add'}
            disabled={value.trim().length < 2 || reason.trim().length < 5}
            onClick={submit}
          >
            Add
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <Field label="Type" hint={BLOCK_TYPES.find((t) => t.value === type)?.hint}>
          <select
            className={inputCls}
            value={type}
            onChange={(e) => setType(e.target.value as BlockType)}
          >
            {BLOCK_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Value">
          <input className={inputCls} value={value} onChange={(e) => setValue(e.target.value)} />
        </Field>
        {type === 'NAME' && (
          <Field label="Action">
            <select
              className={inputCls}
              value={action}
              onChange={(e) => setAction(e.target.value as 'BLOCK' | 'REVIEW')}
            >
              <option value="BLOCK">Block: no company may use this name</option>
              <option value="REVIEW">Review: protect a brand (confirm + hold)</option>
            </select>
          </Field>
        )}
        <Field label="Reason (internal)">
          <textarea
            className={textareaCls}
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
        <Field label="Expires (optional)">
          <DatePicker
            value={expiresAt}
            onChange={setExpiresAt}
            clearable
            ariaLabel="Expires"
            placeholder="Never"
            inputSize="sm"
            className="h-9"
          />
        </Field>
      </div>
    </Modal>
  );
}

// ── Settings ────────────────────────────────────────────────────────────

function SettingsTab() {
  const { can } = useCan();
  const { act, busy } = useAct();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['xj', 'integrity', 'settings'],
    queryFn: () => superAdminIntegrityService.settings(),
  });
  // Unsaved edits over the stored settings
  const [edits, setEdits] = useState<IntegritySettings | null>(null);
  const draft = edits ?? data ?? null;
  const canEdit = can(PERM.COMPANY_INTEGRITY_SETTINGS);
  if (isLoading || !draft)
    return error ? <ErrorBox error={error} onRetry={() => refetch()} /> : <Loading />;

  const set = <K extends keyof IntegritySettings>(key: K, value: Partial<IntegritySettings[K]>) =>
    setEdits({ ...draft, [key]: { ...draft[key], ...value } });
  const toggle = (
    label: string,
    hint: string,
    checked: boolean,
    onChange: (v: boolean) => void,
  ) => (
    <label className="flex items-start gap-3 py-2">
      <input
        type="checkbox"
        className="accent-primary mt-0.5 h-4 w-4"
        checked={checked}
        disabled={!canEdit}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        <span className="block text-sm font-medium text-[var(--text)]">{label}</span>
        <span className="block text-xs text-[var(--text-secondary)]">{hint}</span>
      </span>
    </label>
  );

  return (
    <div className="space-y-4">
      <Section title="Registration and company saves">
        {toggle(
          'Check companies against the ones already here',
          'Registration and every company save. Off: only the hard rules stay (one GSTIN, CIN or LLPIN per company).',
          draft.enforcement.enabled,
          (v) => set('enforcement', { enabled: v }),
        )}
        {toggle(
          'Hold a company named like a verified one',
          'Once its owner confirms it is a different business, its open jobs pause and its page is hidden until a reviewer clears it or it is verified.',
          draft.enforcement.holdOnVerifiedNameMatch,
          (v) => set('enforcement', { holdOnVerifiedNameMatch: v }),
        )}
        {toggle(
          "Hold a company named like a known employer's unclaimed page",
          "Pages made from a real employer's public job listings (with its website): its name, or its website typed in, holds the new company the same way. Someone whose email is on that website's domain is offered the page instead.",
          draft.enforcement.holdOnUnclaimedNameMatch,
          (v) => set('enforcement', { holdOnUnclaimedNameMatch: v }),
        )}
        {toggle(
          "Refuse a verified company's website or email domain",
          'Someone on that domain works there: they ask to join its team instead.',
          draft.enforcement.blockVerifiedDomainReuse,
          (v) => set('enforcement', { blockVerifiedDomainReuse: v }),
        )}
        {toggle(
          "Refuse a verified company's PAN",
          'One legal entity, one company profile (also checked at verification and claims).',
          draft.enforcement.blockVerifiedPanReuse,
          (v) => set('enforcement', { blockVerifiedPanReuse: v }),
        )}
        <Field
          label="Similar-name threshold"
          hint="0.75–0.99. From this score a name counts as similar to a verified company's (a case, no hold)."
          className="mt-2 max-w-xs"
        >
          <input
            type="number"
            min={0.75}
            max={0.99}
            step={0.01}
            className={inputCls}
            disabled={!canEdit}
            value={draft.matching.similarNameThreshold}
            onChange={(e) => set('matching', { similarNameThreshold: Number(e.target.value) })}
          />
        </Field>
      </Section>
      <Section title="Alerts">
        {toggle(
          'Tell verified owners about look-alike companies',
          '"Is this you?" by email and in-app, once per case, from accounts that confirmed their email.',
          draft.alerts.notifyVerifiedOwners,
          (v) => set('alerts', { notifyVerifiedOwners: v }),
        )}
        {toggle(
          'Restrict at once when the owner says "not us"',
          'Only an unverified company; reviewers can lift it.',
          draft.alerts.restrictOnOwnerDenial,
          (v) => set('alerts', { restrictOnOwnerDenial: v }),
        )}
        <Field label="Email reviewers about cases from" className="mt-2 max-w-xs">
          <select
            className={inputCls}
            disabled={!canEdit}
            value={draft.alerts.emailReviewersFrom}
            onChange={(e) =>
              set('alerts', {
                emailReviewersFrom: e.target
                  .value as IntegritySettings['alerts']['emailReviewersFrom'],
              })
            }
          >
            {['LOW', 'MEDIUM', 'HIGH', 'CRITICAL', 'NONE'].map((s) => (
              <option key={s} value={s}>
                {s === 'NONE' ? 'Never (in-app only)' : `${s} and above`}
              </option>
            ))}
          </select>
        </Field>
      </Section>
      <Section title="Claims, registry, sweep, join requests">
        {toggle(
          'Refuse claims from throwaway inboxes',
          'Mailinator, Yopmail and the like.',
          draft.claims.blockDisposableEmail,
          (v) => set('claims', { blockDisposableEmail: v }),
        )}
        {toggle(
          'Ask the GST registry when a request or claim arrives',
          'Only with a registry provider configured; answers are kept for 30 days.',
          draft.registry.autoCheck,
          (v) => set('registry', { autoCheck: v }),
        )}
        {toggle(
          'Run the nightly sweep',
          'Finds duplicates the checks missed (09:10 IST).',
          draft.sweep.enabled,
          (v) => set('sweep', { enabled: v }),
        )}
        <Field label="Days a join request stays open" className="mt-2 max-w-xs">
          <input
            type="number"
            min={3}
            max={90}
            className={inputCls}
            disabled={!canEdit}
            value={draft.joinRequests.expiryDays}
            onChange={(e) => set('joinRequests', { expiryDays: Number(e.target.value) })}
          />
        </Field>
      </Section>
      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <Button
            isLoading={busy === 'save'}
            onClick={() =>
              act('save', () => superAdminIntegrityService.updateSettings(draft), {
                success: 'Settings saved',
              })
            }
          >
            Save settings
          </Button>
          <Button
            variant="outline"
            isLoading={busy === 'sweep'}
            leftIcon={<RefreshCw className="h-4 w-4" />}
            onClick={() =>
              act('sweep', () => superAdminIntegrityService.runSweep(), {
                success: (r) => {
                  const fixed = (r.enforced?.pausedJobs ?? 0) + (r.enforced?.hiddenCompanies ?? 0);
                  return `Sweep done: ${r.scanned} companies, ${r.opened} new case(s)${r.closed ? `, ${r.closed} closed` : ''}${fixed ? `, ${fixed} hold(s) put right` : ''}`;
                },
              })
            }
          >
            Run the sweep now
          </Button>
        </div>
      )}
    </div>
  );
}
