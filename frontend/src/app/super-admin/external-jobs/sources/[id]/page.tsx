'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  EyeOff,
  FlaskConical,
  Pause,
  Play,
  PlugZap,
  Power,
  RefreshCw,
  Trash2,
  Zap,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import { promptDialog } from '@/components/ui/dialog-service';
import { ROUTES } from '@/constants/routes';
import { useUrlParam } from '@/hooks/use-url-state';
import { PERM } from '@/constants/permissions';
import { xjService } from '@/services/super-admin-external-jobs.service';
import type { Operation, SourceDetail, TestResult } from '@/types/external-jobs';
import {
  CountTabs,
  ErrorBox,
  Field,
  JsonBlock,
  KV,
  Loading,
  Notice,
  Section,
  StatusBadge,
  XJ,
  XjPage,
  fmtAgo,
  fmtDateTime,
  fmtNum,
  humanise,
  inputCls,
  useAct,
  useCan,
} from '@/components/super-admin/external-jobs/ui';
import {
  FieldPolicyEditor,
  PolicyEditor,
} from '@/components/super-admin/external-jobs/PolicyEditor';
import { BoardsPanel } from '@/components/super-admin/external-jobs/BoardsPanel';
import {
  ConnectionTab,
  CredentialsTab,
  HistoryTab,
  LicenceTab,
  OperationsTab,
  RunsTab,
} from '@/components/super-admin/external-jobs/SourceTabs';
import { ImportTab, ManualTab } from '@/components/super-admin/external-jobs/SourceEntry';
import {
  BOARD_STATUS_LABEL,
  CATEGORY_LABEL,
  LEGAL_BASIS_LABEL,
  MEDIUM_LABEL,
  OPERATION_LABEL,
  PUBLISH_MODE_LABEL,
  RECORD_STATES,
  SEO_MODE_LABEL,
} from '@/components/super-admin/external-jobs/labels';
import { RECORD_STATE_LABEL } from '@/components/super-admin/external-jobs/ui';

const R = ROUTES.SUPER_ADMIN;

type TabKey =
  | 'overview'
  | 'connection'
  | 'credentials'
  | 'licence'
  | 'policy'
  | 'fields'
  | 'operations'
  | 'boards'
  | 'import'
  | 'manual'
  | 'runs'
  | 'history';
const TAB_KEYS: readonly TabKey[] = [
  'overview',
  'connection',
  'credentials',
  'licence',
  'policy',
  'fields',
  'operations',
  'boards',
  'import',
  'manual',
  'runs',
  'history',
];

/** One source (free-routes §3.13; every policy tab of master §9.1). */
export default function SourceDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [tab, setTab] = useUrlParam<TabKey>('tab', 'overview', TAB_KEYS);
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: [XJ, 'source', id],
    queryFn: () => xjService.source(id),
    // While a run is going its counts keep up, but only on the tabs with no form:
    // the forms start again from the source whenever it changes.
    refetchInterval: (q) =>
      (tab === 'overview' || tab === 'runs') &&
      q.state.data?.lastRuns.some((r) => r.status === 'QUEUED' || r.status === 'RUNNING')
        ? 10_000
        : false,
  });
  const { act, busy } = useAct();
  const { can, isSuperAdmin } = useCan();
  const [testResult, setTestResult] = useState<TestResult | null>(null);
  const [runOpen, setRunOpen] = useState(false);

  if (isLoading) {
    return (
      <XjPage title="Source" permission={PERM.EXTERNAL_JOBS_SOURCES_VIEW}>
        <Loading />
      </XjPage>
    );
  }
  if (error || !data) {
    return (
      <XjPage
        title="Source"
        permission={PERM.EXTERNAL_JOBS_SOURCES_VIEW}
        back={{ href: R.XJ_SOURCES, label: 'Sources' }}
      >
        <ErrorBox error={error ?? new Error('Source not found')} onRetry={() => refetch()} />
      </XjPage>
    );
  }

  const d: SourceDetail = data;
  const s = d.source;
  const multiBoard = d.connector.multiBoard;
  const canRun = can(PERM.EXTERNAL_JOBS_SOURCES_RUN);
  const canEdit = can(PERM.EXTERNAL_JOBS_SOURCES_EDIT);
  const effectiveMode = s.publishMode ?? s.route.publishMode;
  const removed = s.status === 'REMOVED' || s.status === 'PURGING';

  async function test() {
    let boardKey: string | undefined;
    if (multiBoard) {
      const k = await promptDialog({
        title: 'Test the connection',
        message: `Read one board to check the connector${d.connector.boardUrlExample ? ` (a board looks like ${d.connector.boardUrlExample})` : ''}.`,
        label: 'Board key',
        defaultValue: String((s.config as { testBoardKey?: string }).testBoardKey ?? ''),
        confirmLabel: 'Test',
        required: true,
      });
      if (k === null) return;
      boardKey = k.trim();
    }
    const res = await act('test', () => xjService.testSource(s.id, boardKey));
    if (res) setTestResult(res);
  }

  async function dryRun() {
    await act('dry', () => xjService.runSource(s.id, { operation: 'FETCH_NEW', dryRun: true }), {
      success: (r) =>
        `${r.runIds.length} dry run(s) queued: nothing is published; the results show on the run page`,
    });
  }

  async function pause() {
    const reason = await promptDialog({
      title: `Pause ${s.displayName}`,
      message: 'Fetching stops; its jobs stay live until the staleness fuse soft-hides them.',
      label: 'Reason',
      confirmLabel: 'Pause',
    });
    if (reason === null) return;
    await act('pause', () => xjService.pauseSource(s.id, { reason: reason || undefined }), {
      success: 'Source paused',
    });
  }

  async function purge() {
    const key = await promptDialog({
      title: `Purge ${s.displayName}`,
      message: `Every job from this source is closed and its descriptions dropped. This cannot be undone. Type the source key (${s.key}) to confirm.`,
      label: 'Source key',
      confirmLabel: 'Purge',
      required: true,
    });
    if (key === null) return;
    const wipe = await promptDialog({
      title: 'Also wipe its credentials?',
      message:
        'Type WIPE to delete the stored credentials and partner key too, or leave empty to keep them.',
      label: 'WIPE (optional)',
      confirmLabel: 'Continue',
    });
    if (wipe === null) return;
    await act('purge', () => xjService.purgeSource(s.id, key.trim(), wipe.trim() === 'WIPE'), {
      success: (r) => `${fmtNum(r.purged)} record(s) purged`,
    });
  }

  async function remove() {
    const choice = await promptDialog({
      title: `Remove ${s.displayName}`,
      message:
        'Type PURGE to close its jobs now, or EXPIRE to let them run out on their time-to-live. Its history stays under the route.',
      label: 'PURGE or EXPIRE',
      confirmLabel: 'Remove',
      required: true,
    });
    if (choice === null) return;
    const c = choice.trim().toUpperCase();
    if (c !== 'PURGE' && c !== 'EXPIRE') return;
    const done = await act('remove', () => xjService.removeSource(s.id, c === 'PURGE'), {
      success: 'Source removed',
    });
    if (done) router.push(R.XJ_SOURCES);
  }

  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: 'overview', label: 'Overview' },
    { key: 'connection', label: 'Connection' },
    { key: 'credentials', label: s.medium === 'PUSH_API' ? 'Credentials & key' : 'Credentials' },
    { key: 'licence', label: 'Licence' },
    { key: 'policy', label: 'Policy' },
    { key: 'fields', label: 'Fields' },
    { key: 'operations', label: 'Operations' },
    ...(multiBoard ? [{ key: 'boards' as const, label: 'Boards' }] : []),
    ...(s.medium === 'FILE_IMPORT' ? [{ key: 'import' as const, label: 'Import' }] : []),
    ...(s.medium === 'MANUAL' ? [{ key: 'manual' as const, label: 'Enter jobs' }] : []),
    { key: 'runs', label: 'Runs' },
    { key: 'history', label: 'History' },
  ];
  // A tab this source does not have (an old link, a changed medium) opens Overview
  const shown = tabs.some((t) => t.key === tab) ? tab : 'overview';

  return (
    <XjPage
      title={
        <span className="flex flex-wrap items-center gap-3">
          {s.displayName} <StatusBadge value={s.status} />
        </span>
      }
      description={
        <span>
          <span className="font-mono">{s.key}</span> · {d.connector.label} ·{' '}
          {MEDIUM_LABEL[s.medium]} · route{' '}
          <Link href={R.XJ_ROUTE(s.route.id)} className="underline">
            {s.route.key}
          </Link>
        </span>
      }
      permission={PERM.EXTERNAL_JOBS_SOURCES_VIEW}
      back={{ href: R.XJ_SOURCES, label: 'Sources' }}
      actions={
        removed ? null : (
          <>
            {canRun && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  leftIcon={<PlugZap className="h-4 w-4" />}
                  isLoading={busy === 'test'}
                  onClick={test}
                >
                  Test connection
                </Button>
                {s.medium !== 'PUSH_API' && s.medium !== 'MANUAL' && (
                  <Button
                    size="sm"
                    variant="outline"
                    leftIcon={<FlaskConical className="h-4 w-4" />}
                    isLoading={busy === 'dry'}
                    onClick={dryRun}
                  >
                    Dry run
                  </Button>
                )}
                {s.medium !== 'PUSH_API' && s.medium !== 'MANUAL' && (
                  <Button
                    size="sm"
                    variant="outline"
                    leftIcon={<RefreshCw className="h-4 w-4" />}
                    onClick={() => setRunOpen(true)}
                  >
                    Run…
                  </Button>
                )}
              </>
            )}
            {canEdit && (s.status === 'DRAFT' || s.status === 'TESTING') && (
              <Button
                size="sm"
                leftIcon={<Zap className="h-4 w-4" />}
                isLoading={busy === 'activate'}
                disabled={!s.dryRunPassedAt}
                tooltip={s.dryRunPassedAt ? undefined : 'Run a dry run first'}
                onClick={() =>
                  act('activate', () => xjService.activateSource(s.id), {
                    confirm: {
                      title: `Activate ${s.displayName}`,
                      message: `It starts running on its schedule. Publish mode: ${PUBLISH_MODE_LABEL[effectiveMode]}.`,
                      confirmLabel: 'Activate',
                    },
                    success: 'Source activated',
                  })
                }
              >
                Activate
              </Button>
            )}
            {can(PERM.EXTERNAL_JOBS_SOURCES_PAUSE) && s.status === 'ACTIVE' && (
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<Pause className="h-4 w-4" />}
                isLoading={busy === 'pause'}
                onClick={pause}
              >
                Pause
              </Button>
            )}
            {can(PERM.EXTERNAL_JOBS_SOURCES_PAUSE) &&
              (s.status === 'PAUSED' || s.status === 'HIDDEN') && (
                <Button
                  size="sm"
                  leftIcon={<Play className="h-4 w-4" />}
                  isLoading={busy === 'resume'}
                  onClick={() =>
                    act('resume', () => xjService.resumeSource(s.id), {
                      success:
                        s.status === 'HIDDEN'
                          ? 'Resumed; its hidden jobs are back'
                          : 'Source resumed',
                    })
                  }
                >
                  Resume
                </Button>
              )}
            {can(PERM.EXTERNAL_JOBS_SOURCES_HIDE) && s.status !== 'HIDDEN' && (
              <Button
                size="sm"
                variant="outline"
                leftIcon={<EyeOff className="h-4 w-4" />}
                isLoading={busy === 'hide'}
                onClick={() =>
                  act('hide', () => xjService.hideSource(s.id), {
                    confirm: {
                      title: `Hide ${s.displayName}`,
                      message:
                        'Fetching stops and every job from this source is soft-hidden at once. Resume brings them back.',
                      confirmLabel: 'Hide',
                      variant: 'warning',
                    },
                    success: (r) => `${fmtNum(r.hidden)} job(s) hidden`,
                  })
                }
              >
                Hide
              </Button>
            )}
            {isSuperAdmin && can(PERM.EXTERNAL_JOBS_SOURCES_PURGE) && (
              <Button
                size="sm"
                variant="destructive"
                leftIcon={<Trash2 className="h-4 w-4" />}
                isLoading={busy === 'purge'}
                onClick={purge}
              >
                Purge
              </Button>
            )}
            {can(PERM.EXTERNAL_JOBS_SOURCES_DELETE) && s.status !== 'ACTIVE' && (
              <Button
                size="sm"
                variant="outline"
                leftIcon={<Power className="h-4 w-4" />}
                isLoading={busy === 'remove'}
                onClick={remove}
              >
                Remove
              </Button>
            )}
          </>
        )
      }
    >
      {d.legalGate && (
        <Notice tone="warning">
          <span className="inline-flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> Runs are blocked: {d.legalGate}
          </span>
        </Notice>
      )}
      {(s.status === 'DRAFT' || s.status === 'TESTING') && (
        <Notice tone="info">
          To go live: store its credentials if it needs any, test the connection, run a dry run
          {multiBoard ? ' (it reads up to three of its boards)' : ''}, then activate.{' '}
          {s.dryRunPassedAt
            ? `A dry run passed ${fmtAgo(s.dryRunPassedAt)}.`
            : 'No dry run has passed yet.'}
        </Notice>
      )}
      {s.status === 'PAUSED' && s.pauseReason && (
        <Notice tone="warning">
          Paused {fmtAgo(s.pausedAt)}: {s.pauseReason}
        </Notice>
      )}
      {s.blockedSince && (
        <Notice tone="error">
          The source has blocked us since {fmtDateTime(s.blockedSince)} (403 or a challenge page).
        </Notice>
      )}

      <CountTabs tabs={tabs} value={shown} onChange={setTab} />

      {shown === 'overview' && <OverviewTab d={d} />}
      {shown === 'connection' && (
        <Section>
          <ConnectionTab detail={d} canEdit={canEdit && !removed} />
        </Section>
      )}
      {shown === 'credentials' && (
        <Section>
          <CredentialsTab
            detail={d}
            canManage={isSuperAdmin && can(PERM.EXTERNAL_JOBS_SOURCES_CREDENTIALS)}
          />
        </Section>
      )}
      {shown === 'licence' && (
        <Section>
          <LicenceTab detail={d} canEdit={can(PERM.EXTERNAL_JOBS_SOURCES_LICENCE)} />
        </Section>
      )}
      {shown === 'policy' && (
        <Section
          title="Policy"
          description="Caps, filters, expiry, ranking, surfaces, SEO, fan-out, attribution, apply, boards and quality for this source."
        >
          <PolicyEditor
            value={s.policy}
            effective={d.effectivePolicy}
            disabled={!canEdit}
            saving={busy === 'policy'}
            onSave={(policy) =>
              act('policy', () => xjService.updateSource(s.id, { policy }), {
                success:
                  'Policy saved; live jobs follow it (over-cap jobs go back to the warehouse)',
              })
            }
          />
        </Section>
      )}
      {shown === 'fields' && (
        <Section
          title="Field publish policy"
          description="What goes into this source's public jobs. Overrides the route's; a single record can override it again."
        >
          <FieldPolicyEditor
            value={s.fieldPolicy?.fields}
            effective={d.effectiveFields}
            disabled={!canEdit}
            saving={busy === 'fields'}
            onSave={(fields) =>
              act('fields', () => xjService.setSourceFieldPolicy(s.id, fields), {
                success: 'Field policy saved',
              })
            }
          />
        </Section>
      )}
      {shown === 'operations' && (
        <Section>
          <OperationsTab detail={d} canEdit={can(PERM.EXTERNAL_JOBS_SCHEDULES_EDIT)} />
        </Section>
      )}
      {shown === 'boards' && multiBoard && (
        <BoardsPanel
          sourceId={s.id}
          initialStatus="ALL"
          canAdd
          careersSites={s.kind === 'JSONLD'}
        />
      )}
      {shown === 'import' && (
        <Section>
          <ImportTab detail={d} canRun={canRun} />
        </Section>
      )}
      {shown === 'manual' && (
        <Section>
          <ManualTab detail={d} canRun={canRun} />
        </Section>
      )}
      {shown === 'runs' && (
        <Section>
          <RunsTab detail={d} />
        </Section>
      )}
      {shown === 'history' && (
        <Section>
          <HistoryTab sourceId={s.id} />
        </Section>
      )}

      {testResult && (
        <Modal isOpen onClose={() => setTestResult(null)} title="Connection test" size="lg">
          <Notice tone={testResult.ok ? 'success' : 'error'}>
            {testResult.ok ? 'The connection works.' : 'The connection failed.'}{' '}
            {testResult.message ?? ''}
          </Notice>
          <div className="mt-3">
            <JsonBlock value={testResult} maxHeight={360} />
          </div>
        </Modal>
      )}
      {runOpen && <RunModal d={d} onClose={() => setRunOpen(false)} />}
    </XjPage>
  );
}

function OverviewTab({ d }: { d: SourceDetail }) {
  const s = d.source;
  const p = d.effectivePolicy;
  const caps = d.connector.capabilities as {
    snapshot?: string;
    expirySignal?: string;
    fullDescription?: boolean;
  };
  return (
    <div className="space-y-4">
      <Section title="Source">
        <KV
          cols={4}
          items={[
            ['Category', CATEGORY_LABEL[s.category]],
            ['Legal basis', LEGAL_BASIS_LABEL[s.legalBasis]],
            ['Licence', s.licenceRef ?? '—'],
            ['Licence ends', s.licenceEndsAt ? fmtDateTime(s.licenceEndsAt) : '—'],
            [
              'Publish mode',
              `${PUBLISH_MODE_LABEL[s.publishMode ?? s.route.publishMode]}${s.publishMode ? '' : ' (route)'}`,
            ],
            ['Live jobs', fmtNum(d.live)],
            ['Last run', fmtAgo(s.lastRunAt)],
            ['Last success', fmtAgo(s.lastSuccessAt)],
            ['Failures in a row', fmtNum(s.consecutiveFailures)],
            ['Circuit open until', s.circuitOpenUntil ? fmtDateTime(s.circuitOpenUntil) : '—'],
            ['Dry run passed', s.dryRunPassedAt ? fmtDateTime(s.dryRunPassedAt) : 'Not yet'],
            ['Created', fmtDateTime(s.createdAt)],
          ]}
        />
        {s.lastError && (
          <div className="mt-3">
            <Notice tone="error">Last error: {s.lastError}</Notice>
          </div>
        )}
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Records in the warehouse">
          <div className="flex flex-wrap gap-2">
            {RECORD_STATES.filter((st) => d.records[st]).map((st) => (
              <Link
                key={st}
                href={`${R.XJ_WAREHOUSE}?sourceId=${s.id}&state=${st}`}
                className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm hover:bg-[var(--bg-secondary)]"
              >
                <div className="text-xs text-[var(--text-secondary)]">{RECORD_STATE_LABEL[st]}</div>
                <div className="font-semibold">{fmtNum(d.records[st])}</div>
              </Link>
            ))}
            {Object.keys(d.records).length === 0 && (
              <p className="text-sm text-[var(--text-muted)]">Nothing fetched yet.</p>
            )}
          </div>
        </Section>
        <Section title="What it reads">
          <KV
            cols={2}
            items={[
              ['Snapshot', caps.snapshot ? humanise(String(caps.snapshot)) : '—'],
              ['Expiry signal', caps.expirySignal ? humanise(String(caps.expirySignal)) : '—'],
              [
                'Full descriptions',
                caps.fullDescription === undefined ? '—' : caps.fullDescription ? 'Yes' : 'No',
              ],
              ['Boards', d.connector.multiBoard ? 'One per employer account' : 'None'],
            ]}
          />
          {d.connector.multiBoard && Object.keys(d.boards).length > 0 && (
            <p className="mt-3 text-sm text-[var(--text-secondary)]">
              {Object.entries(d.boards)
                .map(
                  ([st, n]) =>
                    `${BOARD_STATUS_LABEL[st as keyof typeof BOARD_STATUS_LABEL] ?? st} ${n}`,
                )
                .join(' · ')}
            </p>
          )}
        </Section>
      </div>

      <Section
        title="In force now"
        description="The resolved policy (category, route, this source, then the licence cap)."
      >
        <KV
          cols={4}
          items={[
            ['SEO', SEO_MODE_LABEL[p.seo.mode]],
            ['Search weight', String(p.ranking.weight)],
            ['Live cap', fmtNum(p.caps.maxActive)],
            ['New a day', fmtNum(p.caps.maxNewPerDay)],
            ['Full text', p.permissions.displayFullText ? 'Yes' : 'Snippet and link'],
            ['Alerts', p.surfaces.alerts && p.permissions.allowAlerts ? 'Yes' : 'No'],
            ['Homepage', p.surfaces.homepage ? 'Yes' : 'No'],
            ['Admits jobs posted within', `${p.expiry.maxAgeDays} days`],
            ['Close after missing', `${p.expiry.missingRunsToClose} complete run(s)`],
            ['Minimum quality', String(p.quality.minQualityScore)],
            ['Card label', p.attribution.cardLabel],
            ['Apply needs sign-in', p.apply.requireLogin ? 'Yes' : 'No'],
          ]}
        />
      </Section>
    </div>
  );
}

const RUN_OPS: Operation[] = ['FETCH_NEW', 'REFRESH', 'CHECK_EXPIRY', 'REMOVE', 'DISCOVER'];

/** Run now: an operation, optionally on one board, with an item limit, as a backfill. */
function RunModal({ d, onClose }: { d: SourceDetail; onClose: () => void }) {
  const { act, busy } = useAct();
  const [operation, setOperation] = useState<Operation>('FETCH_NEW');
  const [boardId, setBoardId] = useState('');
  const [limit, setLimit] = useState('');
  const [dryRun, setDryRun] = useState(false);
  const [backfill, setBackfill] = useState(false);
  const { data: boards } = useQuery({
    queryKey: [XJ, 'boards', 'run-picker', d.source.id],
    queryFn: () =>
      xjService.boards({
        sourceId: d.source.id,
        status: ['ACTIVE', 'PAUSED'],
        limit: 200,
        sort: 'name',
      }),
    enabled: d.connector.multiBoard,
  });

  async function run() {
    const res = await act(
      'run',
      () =>
        xjService.runSource(d.source.id, {
          operation,
          boardId: boardId || null,
          dryRun,
          itemLimit: limit ? Number(limit) : null,
          backfill,
        }),
      {
        success: (r) =>
          r.duplicate
            ? 'That run is already queued'
            : `${r.runIds.length} run(s) queued${dryRun ? ' (dry run)' : ''}`,
      },
    );
    if (res) onClose();
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`Run ${d.source.displayName}`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button isLoading={busy === 'run'} onClick={run}>
            Run now
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <Field label="Operation">
          <Select
            value={operation}
            onChange={(v) => setOperation(v as Operation)}
            options={RUN_OPS.filter((o) => o !== 'DISCOVER' || d.connector.multiBoard).map((o) => ({
              value: o,
              label: OPERATION_LABEL[o],
            }))}
          />
        </Field>
        {d.connector.multiBoard && operation !== 'DISCOVER' && (
          <Field label="Board" hint="Empty: every active board, each its own run.">
            <Select
              value={boardId}
              onChange={setBoardId}
              searchable
              clearable
              placeholder="Every active board"
              options={(boards?.items ?? []).map((b) => ({
                value: b.id,
                label: b.displayName ?? b.boardKey,
              }))}
            />
          </Field>
        )}
        <Field label="Items, at most" hint="Empty: no limit.">
          <input
            type="number"
            min={1}
            className={inputCls}
            value={limit}
            onChange={(e) => setLimit(e.target.value)}
          />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={dryRun}
            onChange={(e) => setDryRun(e.target.checked)}
            className="accent-primary h-4 w-4"
          />
          Dry run (read and check; publish nothing)
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={backfill}
            onChange={(e) => setBackfill(e.target.checked)}
            className="accent-primary h-4 w-4"
          />
          Record it as a backfill (a first or catch-up load; the filters still apply)
        </label>
      </div>
    </Modal>
  );
}
