'use client';

import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  useUrlNumber,
  useUrlPageSize,
  useUrlParam,
  useUrlSearch,
  useUrlServerSort,
} from '@/hooks/use-url-state';
import { useQuery } from '@tanstack/react-query';
import { Plus, RotateCcw, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import { PERM } from '@/constants/permissions';
import { xjService } from '@/services/super-admin-external-jobs.service';
import {
  CountTabs,
  Field,
  FilterSelect,
  Pager,
  PAGER_SIZES,
  SearchBox,
  T,
  T_DATA_TABLE,
  TableState,
  XJ,
  XjPage,
  fmtAgo,
  fmtNum,
  textareaCls,
  useAct,
  useCan,
} from '@/components/super-admin/external-jobs/ui';
import { BoardsPanel } from '@/components/super-admin/external-jobs/BoardsPanel';
import { ConnectRequestsPanel } from '@/components/super-admin/external-jobs/ConnectRequestsPanel';
import { EmployerConnectionsPanel } from '@/components/super-admin/external-jobs/EmployerConnectionsPanel';
import { DataTable, sortParams, type DataTableColumn } from '@/components/ui/data-table';

type BoardsTab = 'boards' | 'employer' | 'connections' | 'seeds';

/**
 * Boards across every multi-board source (free-routes §4.7): the candidate
 * review queue, employers' own connections (Connect your ATS) and the asks
 * that wait for a reviewer, and the employers board discovery fingerprints
 * (seeds).
 */
export default function BoardsPage() {
  const params = useSearchParams();
  const [tab, setTab] = useUrlParam<BoardsTab>('tab', 'boards', [
    'boards',
    'employer',
    'connections',
    'seeds',
  ]);
  const sourceId = params.get('sourceId') ?? undefined;
  // How many Connect your ATS requests wait, for the tab's count
  const { data: waiting } = useQuery({
    queryKey: [XJ, 'connect-requests', 'waiting-count'],
    queryFn: () => xjService.connectRequests({ status: 'PENDING', limit: 1 }),
  });
  return (
    <XjPage
      title="Boards"
      description="One board per employer account on a multi-board provider. An approved board is listed until the employer opts out; a public careers API board's employer is sent the notice once its first job is live. A source can set a notice period to wait first."
      permission={PERM.EXTERNAL_JOBS_BOARDS_VIEW}
    >
      <CountTabs
        tabs={[
          { key: 'boards', label: 'Boards' },
          { key: 'employer', label: 'Employer connections' },
          { key: 'connections', label: 'Connection requests', count: waiting?.total },
          { key: 'seeds', label: 'Discovery seeds' },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === 'boards' ? (
        sourceId ? (
          <BoardsPanel sourceId={sourceId} initialStatus="ALL" />
        ) : (
          // ?status= deep links are read by the panel itself
          <BoardsPanel initialStatus="CANDIDATE" />
        )
      ) : tab === 'employer' ? (
        <EmployerConnectionsPanel />
      ) : tab === 'connections' ? (
        <ConnectRequestsPanel />
      ) : (
        <SeedsPanel />
      )}
    </XjPage>
  );
}

function SeedsPanel() {
  // Kept in the address under seeds.* (the boards tab keeps its own), the
  // search after a pause
  const [q, setQ, query] = useUrlSearch('seeds.q', { delay: 350 });
  const [found, setFound] = useUrlParam('seeds.found', '', ['', 'ats', 'none', 'jobboards']);
  const [origin, setOrigin] = useUrlParam('seeds.origin', '');
  const [page, setPage] = useUrlNumber('seeds.page', 1);
  const [limit, setLimit] = useUrlPageSize('seeds.size', 50, PAGER_SIZES);
  const [adding, setAdding] = useState(false);
  const [sort, setSort] = useUrlServerSort('seeds.sort');
  const { act, busy } = useAct();
  const { can } = useCan();
  const canEdit = can(PERM.EXTERNAL_JOBS_BOARDS_EDIT);
  const { data, isLoading, error } = useQuery({
    queryKey: [XJ, 'seeds', query, found, origin, page, limit, sort],
    queryFn: () =>
      xjService.seeds({
        q: query || undefined,
        found: (found || undefined) as 'ats' | 'none' | 'jobboards' | undefined,
        origin: origin || undefined,
        page,
        limit,
        ...sortParams(sort),
      }),
  });
  const rows = data?.items ?? [];
  type SeedRow = (typeof rows)[number];
  const refsOf = (s: SeedRow) =>
    Array.isArray(s.atsRefs)
      ? (s.atsRefs as Array<{ ats?: string; board?: string; url?: string }>)
      : [];
  // An employer's own careers site with JobPosting markup (D31), else the ATS
  const atsName = (ats?: string) => (ats === 'CAREERS_SITE' ? 'Careers site' : (ats ?? '?'));
  const columns: DataTableColumn<SeedRow>[] = [
    {
      id: 'employer',
      header: 'Employer',
      sortKey: 'name',
      value: (s) => s.name,
      searchText: (s) => `${s.domain ?? ''} ${s.scope}`,
      exportValue: (s) => `${s.name} (${s.domain ?? '—'}, ${s.scope})`,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (s) => (
        <>
          <div className="font-medium">{s.name}</div>
          <div className="text-xs text-[var(--text-muted)]">
            {s.domain ?? '—'} · {s.scope}
          </div>
          {s.careersUrl && (
            <a
              href={s.careersUrl}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="text-primary text-xs hover:underline"
            >
              Careers page
            </a>
          )}
        </>
      ),
    },
    {
      id: 'origin',
      header: 'Origin',
      type: 'enum',
      sortKey: 'origin',
      value: (s) => s.origin,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (s) => s.origin,
    },
    {
      id: 'found',
      header: 'Found',
      value: (s) =>
        refsOf(s)
          .map((r) => `${atsName(r.ats)}: ${r.board ?? '?'}`)
          .join(', ') || 'No ATS',
      exportValue: (s) =>
        [
          refsOf(s)
            .map((r) => `${atsName(r.ats)}: ${r.board ?? '?'}`)
            .join(', ') || 'No ATS',
          s.jobBoards.length ? `Job boards: ${s.jobBoards.join(', ')}` : null,
        ]
          .filter(Boolean)
          .join('; '),
      headerClassName: T.th,
      cellClassName: `${T.td} text-xs`,
      cell: (s) => {
        const refs = refsOf(s);
        return (
          <>
            {refs.length > 0 ? (
              refs.map((r, i) => (
                <div key={i} className="font-mono">
                  {r.url ? (
                    <a
                      href={r.url}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="hover:underline"
                    >
                      {atsName(r.ats)}: {r.board ?? '?'}
                    </a>
                  ) : (
                    `${atsName(r.ats)}: ${r.board ?? '?'}`
                  )}
                </div>
              ))
            ) : (
              <span className="text-[var(--text-muted)]">No ATS</span>
            )}
            {s.jobBoards.length > 0 && (
              <div className="text-amber-700">Job boards: {s.jobBoards.join(', ')}</div>
            )}
          </>
        );
      },
    },
    {
      id: 'probed',
      header: 'Probed',
      sortKey: 'lastProbeAt',
      value: (s) => s.probedKinds.join(', ') || null,
      headerClassName: T.th,
      cellClassName: `${T.td} text-xs`,
      cell: (s) => s.probedKinds.join(', ') || '—',
    },
    {
      id: 'lastFingerprint',
      header: 'Last fingerprint',
      type: 'date',
      sortKey: 'lastFingerprintAt',
      value: (s) => s.lastFingerprintAt,
      exportValue: (s) =>
        s.lastStatus ? `${s.lastFingerprintAt ?? ''} (${s.lastStatus})` : s.lastFingerprintAt,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (s) => (
        <>
          {fmtAgo(s.lastFingerprintAt)}
          {s.lastStatus && <div className="text-xs text-[var(--text-muted)]">{s.lastStatus}</div>}
        </>
      ),
    },
    {
      id: 'actions',
      header: '',
      label: 'Actions',
      pin: 'end',
      headerClassName: T.th,
      cellClassName: `${T.td} text-right whitespace-nowrap`,
      cell: (s) =>
        canEdit && (
          <div className="flex justify-end gap-1">
            <button
              type="button"
              title="Fingerprint again at the next discovery run"
              aria-label="Fingerprint again"
              className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]"
              disabled={busy === `reset-${s.id}`}
              onClick={() =>
                act(`reset-${s.id}`, () => xjService.resetSeed(s.id), {
                  success: 'Queued for the next discovery run',
                })
              }
            >
              <RotateCcw className="h-4 w-4" />
            </button>
            <button
              type="button"
              title="Delete"
              aria-label="Delete"
              className="rounded p-1.5 text-red-600 hover:bg-[var(--bg-tertiary)]"
              disabled={busy === `del-${s.id}`}
              onClick={() =>
                act(`del-${s.id}`, () => xjService.deleteSeed(s.id), {
                  confirm: {
                    title: `Delete ${s.name}`,
                    message: 'Discovery stops fingerprinting this employer.',
                    variant: 'danger',
                    confirmLabel: 'Delete',
                  },
                  success: 'Deleted',
                })
              }
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ),
    },
  ];

  return (
    <div className="space-y-3">
      <p className="text-sm text-[var(--text-secondary)]">
        Employers whose careers pages discovery fingerprints for an ATS board (task 1.8). A seed
        found on a job board is noted but never read (rule L2).
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox
          value={q}
          onChange={(v) => {
            setQ(v);
            setPage(1);
          }}
          placeholder="Name or domain…"
          className="w-60"
        />
        <FilterSelect
          value={found}
          onChange={(v) => {
            setFound(v);
            setPage(1);
          }}
          options={[
            { value: 'ats', label: 'ATS found' },
            { value: 'none', label: 'Nothing found' },
            { value: 'jobboards', label: 'Uses job boards' },
          ]}
          placeholder="Any result"
        />
        <FilterSelect
          value={origin}
          onChange={(v) => {
            setOrigin(v);
            setPage(1);
          }}
          options={Object.keys(data?.originCounts ?? {}).map((o) => ({
            value: o,
            label: `${o} (${data?.originCounts[o]})`,
          }))}
          placeholder="Any origin"
        />
        {canEdit && (
          <Button
            size="sm"
            className="ml-auto"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={() => setAdding(true)}
          >
            Add employers
          </Button>
        )}
      </div>
      <DataTable
        id="xj-discovery-seeds"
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
        exportCsv="discovery-seeds"
        {...T_DATA_TABLE}
        tableClassName={`${T.table} min-w-[900px]`}
        renderBodyState={(colSpan) =>
          (isLoading || error || rows.length === 0) && (
            <TableState
              colSpan={colSpan}
              loading={isLoading}
              error={error}
              empty={!rows.length}
              emptyText="No seeds yet."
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
      {adding && <AddSeedsModal onClose={() => setAdding(false)} />}
    </div>
  );
}

function AddSeedsModal({ onClose }: { onClose: () => void }) {
  const { act, busy } = useAct();
  const [text, setText] = useState('');
  const [scope, setScope] = useState<'INDIA' | 'GLOBAL'>('INDIA');
  const seeds = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name, website] = line.split(/\s*[,\t]\s*/);
      return { name: name?.trim() ?? '', website: website?.trim() || undefined, scope };
    })
    .filter((s) => s.name.length >= 2);

  async function save() {
    const res = await act('add', () => xjService.addSeeds(seeds), {
      success: (r) =>
        `${fmtNum(r.added)} added, ${fmtNum(r.skipped)} already known${r.refused.length ? `, ${r.refused.length} refused (job boards)` : ''}`,
    });
    if (res) onClose();
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Add employers to fingerprint"
      size="lg"
      footer={
        <div className="flex items-center justify-end gap-2">
          <span className="mr-auto text-xs text-[var(--text-muted)]">
            {fmtNum(seeds.length)} employer(s)
          </span>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!seeds.length || seeds.length > 5000}
            isLoading={busy === 'add'}
            onClick={save}
          >
            Add
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <Field
          label="Employers"
          hint="One per line: name, website. Up to 5,000. Known domains are skipped."
        >
          <textarea
            rows={10}
            className={`${textareaCls} font-mono text-xs`}
            placeholder={'Acme Technologies, acme.com\nGlobex India, https://globex.in'}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </Field>
        <Field label="Scope">
          <Select
            value={scope}
            onChange={(v) => setScope(v as 'INDIA' | 'GLOBAL')}
            options={[
              { value: 'INDIA', label: 'India employer' },
              { value: 'GLOBAL', label: 'Global employer hiring in India' },
            ]}
          />
        </Field>
      </div>
    </Modal>
  );
}
