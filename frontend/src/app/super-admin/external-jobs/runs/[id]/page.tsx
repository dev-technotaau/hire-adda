'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Ban, CalendarClock, Check, RotateCcw, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import { ROUTES } from '@/constants/routes';
import { PERM } from '@/constants/permissions';
import { xjService } from '@/services/super-admin-external-jobs.service';
import type { RunDetail } from '@/types/external-jobs';
import {
  ErrorBox,
  Field,
  FilterSelect,
  JsonBlock,
  KV,
  Loading,
  Notice,
  Pager,
  Section,
  StatusBadge,
  T,
  XJ,
  XjPage,
  fmtBytes,
  fmtDateTime,
  fmtDuration,
  fmtNum,
  inputCls,
  useAct,
  useCan,
} from '@/components/super-admin/external-jobs/ui';
import {
  OPERATION_LABEL,
  RUN_STATUS_LABEL,
  TRIGGER_LABEL,
} from '@/components/super-admin/external-jobs/labels';

const R = ROUTES.SUPER_ADMIN;

interface DryRunPreview {
  sample?: Array<{
    externalId: string;
    title: string;
    company: string;
    location: string;
    outcome: string;
    reason?: string;
  }>;
  unmapped?: Array<{ field: string; value: string; count: number }> | Record<string, unknown>;
  rejectCounts?: Record<string, number>;
  wouldClose?: number;
  counters?: Record<string, number>;
}

const RERUNNABLE = ['FAILED', 'PARTIAL', 'CANCELLED', 'ABORTED', 'SUCCEEDED'];

/** One run: counters, issues by code, the dry-run preview, re-runs, and the suspect-run decision. */
export default function RunDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [code, setCode] = useState('');
  const [severity, setSeverity] = useState('');
  const [page, setPage] = useState(1);
  const [scheduling, setScheduling] = useState(false);
  const { act, busy } = useAct();
  const { can } = useCan();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: [XJ, 'run', id, code, severity, page],
    queryFn: () =>
      xjService.run(id, {
        code: code || undefined,
        severity: (severity || undefined) as 'INFO' | 'WARN' | 'ERROR' | undefined,
        page,
        limit: 50,
      }),
    refetchInterval: (q) => {
      const st = (q.state.data as RunDetail | undefined)?.run.status;
      return st === 'RUNNING' || st === 'QUEUED' ? 5_000 : false;
    },
  });

  if (isLoading) {
    return (
      <XjPage title="Run" permission={PERM.EXTERNAL_JOBS_RUNS_VIEW}>
        <Loading />
      </XjPage>
    );
  }
  if (error || !data) {
    return (
      <XjPage
        title="Run"
        permission={PERM.EXTERNAL_JOBS_RUNS_VIEW}
        back={{ href: R.XJ_RUNS, label: 'Runs' }}
      >
        <ErrorBox error={error ?? new Error('Run not found')} onRetry={() => refetch()} />
      </XjPage>
    );
  }

  const run = data.run;
  const preview = (run.preview ?? null) as DryRunPreview | null;
  const undecidedSuspect = run.status === 'SUSPECT' && !run.suspectDecision;

  async function rerunNow() {
    const res = await act('rerun', () => xjService.rerun(id), {
      success: (r) => (r.duplicate ? 'That run is already queued' : 'Re-run queued'),
    });
    if (res?.runId) router.push(R.XJ_RUN(res.runId));
  }

  return (
    <XjPage
      title={
        <span className="flex flex-wrap items-center gap-3">
          {OPERATION_LABEL[run.operation]} — {run.source.displayName}
          <StatusBadge value={run.status} label={RUN_STATUS_LABEL[run.status]} />
          {run.dryRun && <StatusBadge value="TESTING" label="Dry run" />}
        </span>
      }
      description={
        <span>
          {TRIGGER_LABEL[run.trigger]} · started {fmtDateTime(run.startedAt)}
          {run.board ? ` · board ${run.board.displayName ?? run.board.boardKey}` : ''} ·{' '}
          <Link href={R.XJ_SOURCE(run.source.id)} className="underline">
            source
          </Link>
        </span>
      }
      permission={PERM.EXTERNAL_JOBS_RUNS_VIEW}
      back={{ href: R.XJ_RUNS, label: 'Runs' }}
      actions={
        <>
          {can(PERM.EXTERNAL_JOBS_RUNS_RETRY) && RERUNNABLE.includes(run.status) && (
            <>
              <Button
                size="sm"
                leftIcon={<RotateCcw className="h-4 w-4" />}
                isLoading={busy === 'rerun'}
                onClick={rerunNow}
              >
                Re-run now
              </Button>
              <Button
                size="sm"
                variant="outline"
                leftIcon={<CalendarClock className="h-4 w-4" />}
                onClick={() => setScheduling(true)}
              >
                Schedule re-run
              </Button>
            </>
          )}
          {can(PERM.EXTERNAL_JOBS_RUNS_RETRY) &&
            (run.status === 'QUEUED' || run.status === 'RUNNING') && (
              <Button
                size="sm"
                variant="outline"
                leftIcon={<Ban className="h-4 w-4" />}
                isLoading={busy === 'cancel'}
                disabled={run.cancelRequested}
                onClick={() =>
                  act('cancel', () => xjService.cancelRun(id), {
                    confirm: {
                      title: 'Cancel this run',
                      message:
                        'A queued run stops at once; a running one at its next batch boundary.',
                      confirmLabel: 'Cancel run',
                      variant: 'warning',
                    },
                    success: (r) => (r.cancelled ? 'Cancelled' : 'Cancelling at the next batch'),
                  })
                }
              >
                {run.cancelRequested ? 'Cancelling…' : 'Cancel'}
              </Button>
            )}
        </>
      }
    >
      {undecidedSuspect && (
        <Notice tone="warning">
          <p className="font-medium">
            This run looks wrong, so its changes are held: {run.suspectReason ?? 'unusual changes'}.
          </p>
          <p className="mt-1">
            {fmtNum(data.pendingChanges)} record(s) wait on your decision. Confirm applies the
            changes and closes what the run found missing; ignore discards them and keeps the live
            jobs as they are.
          </p>
          {can(PERM.EXTERNAL_JOBS_RUNS_DECIDE) && (
            <div className="mt-3 flex gap-2">
              <Button
                size="sm"
                leftIcon={<Check className="h-4 w-4" />}
                isLoading={busy === 'confirm'}
                onClick={() =>
                  act('confirm', () => xjService.decideRun(id, 'confirm'), {
                    confirm: {
                      title: 'Confirm the suspect run',
                      message:
                        'Its held changes are applied to the live jobs, and jobs it found missing are closed.',
                      confirmLabel: 'Apply changes',
                      variant: 'warning',
                    },
                    success: 'Applied',
                  })
                }
              >
                Confirm and apply
              </Button>
              <Button
                size="sm"
                variant="outline"
                leftIcon={<X className="h-4 w-4" />}
                isLoading={busy === 'ignore'}
                onClick={() =>
                  act('ignore', () => xjService.decideRun(id, 'ignore'), {
                    confirm: {
                      title: 'Ignore the suspect run',
                      message: 'Its held changes are discarded.',
                      confirmLabel: 'Ignore',
                    },
                    success: 'Ignored',
                  })
                }
              >
                Ignore
              </Button>
            </div>
          )}
        </Notice>
      )}
      {run.suspectDecision && (
        <Notice tone="info">
          Suspect run {run.suspectDecision === 'CONFIRMED' ? 'confirmed' : 'ignored'}{' '}
          {fmtDateTime(run.decidedAt)}.
        </Notice>
      )}
      {run.errorMessage && <Notice tone="error">{run.errorMessage}</Notice>}

      <Section title="Counters">
        <KV
          cols={4}
          items={[
            ['Fetched', fmtNum(run.fetched)],
            ['Parsed', fmtNum(run.parsed)],
            ['In scope', fmtNum(run.inScope)],
            ['New', fmtNum(run.created)],
            ['Updated', fmtNum(run.updated)],
            ['Unchanged', fmtNum(run.unchanged)],
            ['Published', fmtNum(run.published)],
            ['Staged', fmtNum(run.staged)],
            ['Held', fmtNum(run.held)],
            ['Quarantined', fmtNum(run.quarantined)],
            ['Rejected', fmtNum(run.rejected)],
            ['Duplicates', fmtNum(run.duplicates)],
            ['Closed', fmtNum(run.closed)],
            ['Reopened', fmtNum(run.reopened)],
            ['Errors', fmtNum(run.errors)],
            ['Boards discovered', fmtNum(run.boardsDiscovered)],
            ['Duration', fmtDuration(run.durationMs)],
            ['Downloaded', fmtBytes(run.bytes)],
            ['Complete snapshot', run.complete ? 'Yes' : 'No'],
            ['Item limit', run.itemLimit ? fmtNum(run.itemLimit) : 'None'],
          ]}
        />
        {run.httpSummary && Object.keys(run.httpSummary).length > 0 && (
          <p className="mt-3 text-sm text-[var(--text-secondary)]">
            HTTP:{' '}
            {Object.entries(run.httpSummary)
              .map(([k, n]) => `${k} × ${n}`)
              .join(' · ')}
          </p>
        )}
        {run.rerunOfId && (
          <p className="mt-2 text-sm">
            A re-run of{' '}
            <Link href={R.XJ_RUN(run.rerunOfId)} className="text-primary underline">
              this run
            </Link>
            .
          </p>
        )}
        {data.reruns.length > 0 && (
          <p className="mt-2 text-sm">
            Re-runs:{' '}
            {data.reruns.map((r, i) => (
              <span key={r.id}>
                {i > 0 && ', '}
                <Link href={R.XJ_RUN(r.id)} className="text-primary underline">
                  {fmtDateTime(r.startedAt)}
                </Link>{' '}
                ({RUN_STATUS_LABEL[r.status]})
              </span>
            ))}
          </p>
        )}
      </Section>

      {run.dryRun && preview && (
        <Section
          title="Dry-run preview"
          description={`What a real run would have done. It would have closed ${fmtNum(preview.wouldClose ?? 0)} live job(s).`}
          bodyClassName="p-0"
        >
          <div className="max-h-[480px] overflow-auto">
            <table className={T.table}>
              <thead className={`${T.head} sticky top-0`}>
                <tr>
                  <th className={T.th}>Id</th>
                  <th className={T.th}>Title</th>
                  <th className={T.th}>Company</th>
                  <th className={T.th}>Location</th>
                  <th className={T.th}>Would</th>
                </tr>
              </thead>
              <tbody>
                {(preview.sample ?? []).map((p, i) => (
                  <tr key={`${p.externalId}-${i}`} className={T.row}>
                    <td className={`${T.td} font-mono text-xs`}>{p.externalId}</td>
                    <td className={T.td}>{p.title}</td>
                    <td className={T.td}>{p.company}</td>
                    <td className={T.td}>{p.location}</td>
                    <td className={T.td}>
                      <span className="font-medium">{p.outcome}</span>
                      {p.reason && (
                        <div className="text-xs text-[var(--text-muted)]">{p.reason}</div>
                      )}
                    </td>
                  </tr>
                ))}
                {(preview.sample ?? []).length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-[var(--text-muted)]">
                      No items read.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {preview.unmapped && (
            <div className="border-t border-[var(--border)] p-4">
              <p className="mb-2 text-sm font-semibold">Values no mapping rule covers</p>
              <JsonBlock value={preview.unmapped} maxHeight={200} />
            </div>
          )}
        </Section>
      )}

      <Section
        title="Issues"
        description="Grouped by code; open a code to see its items."
        bodyClassName="p-0"
      >
        {data.issuesByCode.length > 0 && (
          <div className="flex flex-wrap gap-2 border-b border-[var(--border)] p-4">
            {data.issuesByCode.map((g) => (
              <button
                key={`${g.code}-${g.stage}-${g.severity}`}
                type="button"
                onClick={() => {
                  setCode(code === g.code ? '' : g.code);
                  setPage(1);
                }}
                className={`rounded-full border px-3 py-1 text-xs ${
                  code === g.code
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-[var(--border)] hover:bg-[var(--bg-secondary)]'
                } ${g.severity === 'ERROR' ? 'text-red-700' : g.severity === 'WARN' ? 'text-amber-800' : ''}`}
              >
                {g.code} · {g.stage} · {fmtNum(g.count)}
              </button>
            ))}
          </div>
        )}
        <div className="flex items-center gap-2 px-4 pt-3">
          <FilterSelect
            value={severity}
            onChange={(v) => {
              setSeverity(v);
              setPage(1);
            }}
            options={[
              { value: 'ERROR', label: 'Errors' },
              { value: 'WARN', label: 'Warnings' },
              { value: 'INFO', label: 'Info' },
            ]}
            placeholder="Any severity"
            className="w-40"
          />
        </div>
        <div className="overflow-x-auto p-4 pt-3">
          <table className={T.table}>
            <thead className={T.head}>
              <tr>
                <th className={T.th}>Item</th>
                <th className={T.th}>Stage</th>
                <th className={T.th}>Code</th>
                <th className={T.th}>Message</th>
              </tr>
            </thead>
            <tbody>
              {data.issues.items.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-[var(--text-muted)]">
                    No issues.
                  </td>
                </tr>
              )}
              {data.issues.items.map((i) => (
                <tr key={i.id} className={T.row}>
                  <td className={`${T.td} font-mono text-xs`}>{i.externalId ?? '—'}</td>
                  <td className={T.td}>{i.stage}</td>
                  <td className={T.td}>
                    <span
                      className={
                        i.severity === 'ERROR'
                          ? 'text-red-700'
                          : i.severity === 'WARN'
                            ? 'text-amber-800'
                            : ''
                      }
                    >
                      {i.code}
                    </span>
                  </td>
                  <td className={T.td}>
                    {i.message}
                    {i.excerpt && (
                      <pre className="mt-1 max-w-2xl overflow-x-auto rounded bg-[var(--bg-secondary)] p-2 text-xs">
                        {i.excerpt}
                      </pre>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pager
            page={data.issues.page}
            pages={data.issues.pages}
            total={data.issues.total}
            limit={data.issues.limit}
            onPage={setPage}
          />
        </div>
      </Section>

      {scheduling && <ScheduleRerunModal runId={id} onClose={() => setScheduling(false)} />}
    </XjPage>
  );
}

function ScheduleRerunModal({ runId, onClose }: { runId: string; onClose: () => void }) {
  const { act, busy } = useAct();
  const [at, setAt] = useState('');
  const [note, setNote] = useState('');
  async function save() {
    const res = await act(
      'save',
      () =>
        xjService.rerun(runId, {
          at: new Date(`${at}:00+05:30`).toISOString(),
          note: note.trim() || undefined,
        }),
      {
        success: 'Re-run scheduled',
      },
    );
    if (res) onClose();
  }
  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Schedule the re-run"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!at} isLoading={busy === 'save'} onClick={save}>
            Schedule
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <Field label="When (IST)">
          <input
            type="datetime-local"
            className={inputCls}
            value={at}
            onChange={(e) => setAt(e.target.value)}
          />
        </Field>
        <Field label="Note">
          <input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
