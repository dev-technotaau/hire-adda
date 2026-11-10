'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { EyeOff, Lock, Undo2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import { promptDialog } from '@/components/ui/dialog-service';
import { ROUTES } from '@/constants/routes';
import { PERM } from '@/constants/permissions';
import { useUrlDate, useUrlNumber, useUrlPageSize, useUrlParam } from '@/hooks/use-url-state';
import { xjService } from '@/services/super-admin-external-jobs.service';
import type { ChangeListItem, ChangeStatus } from '@/types/external-jobs';
import {
  DiffTable,
  FilterSelect,
  Pager,
  PAGER_SIZES,
  StatusBadge,
  XJ,
  XjPage,
  fmtAgo,
  fmtDateTime,
  humanise,
  inputCls,
  jobHref,
  useAct,
  useCan,
  useRouteOptions,
  useSourceOptions,
} from '@/components/super-admin/external-jobs/ui';

const R = ROUTES.SUPER_ADMIN;

const KINDS = [
  'TITLE',
  'SALARY',
  'LOCATION',
  'DESCRIPTION',
  'EXPIRY',
  'COMPANY',
  'CLOSED',
  'REOPENED',
  'OTHER',
];

/**
 * Automatic changes to live external jobs, newest first (free-routes §3.15):
 * revert (restore and lock the old values), lock (keep the new ones for
 * good), hide, or open the job.
 */
export default function ChangesPage() {
  const params = useSearchParams();
  // The filters and page live in the address (?sourceId= and ?notable= are
  // linked from elsewhere), so a reload or coming back keeps them
  const [routeId, setRouteId] = useUrlParam('routeId', '');
  const [sourceId, setSourceId] = useUrlParam('sourceId', '');
  const [kind, setKind] = useUrlParam('kind', '', ['', ...KINDS]);
  const [status, setStatus] = useUrlParam('status', '', ['', 'APPLIED', 'REVERTED', 'LOCKED']);
  const [notable, setNotable] = useUrlParam('notable', '', ['', 'yes', 'no']);
  const [from, setFrom] = useUrlDate('from');
  const [to, setTo] = useUrlDate('to');
  const [page, setPage] = useUrlNumber('page', 1);
  const [limit, setLimit] = useUrlPageSize('size', 50, PAGER_SIZES);
  const routeOptions = useRouteOptions();
  const sourceOptions = useSourceOptions(routeId || undefined);
  const { act, busy } = useAct();
  const { can } = useCan();
  const reset = () => setPage(1);
  const { data, isLoading, error } = useQuery({
    queryKey: [XJ, 'changes', routeId, sourceId, kind, status, notable, from, to, page, limit],
    queryFn: () =>
      xjService.changes({
        routeId: routeId || undefined,
        sourceId: sourceId || undefined,
        companyId: params.get('companyId') ?? undefined,
        jobPostId: params.get('jobPostId') ?? undefined,
        kind: kind ? [kind] : undefined,
        status: status ? [status as ChangeStatus] : undefined,
        notable: (notable || undefined) as 'yes' | 'no' | undefined,
        from: from ? new Date(`${from}T00:00:00+05:30`).toISOString() : undefined,
        to: to ? new Date(`${to}T23:59:59+05:30`).toISOString() : undefined,
        page,
        limit,
      }),
  });
  const rows = data?.items ?? [];

  async function action(c: ChangeListItem, kindOfAction: 'revert' | 'lock' | 'hide') {
    let note: string | undefined;
    if (kindOfAction === 'hide') {
      const n = await promptDialog({
        title: `Hide “${c.jobPost.title}”`,
        label: 'Why',
        confirmLabel: 'Hide',
        required: true,
      });
      if (n === null) return;
      note = n;
    }
    await act(`${kindOfAction}-${c.id}`, () => xjService.changeAction(c.id, kindOfAction, note), {
      confirm:
        kindOfAction === 'revert'
          ? {
              title: 'Revert this change',
              message: 'The previous values come back and those fields are locked against syncs.',
              confirmLabel: 'Revert',
            }
          : kindOfAction === 'lock'
            ? {
                title: 'Lock the new values',
                message: 'Future syncs stop changing these fields.',
                confirmLabel: 'Lock',
              }
            : undefined,
      success:
        kindOfAction === 'revert'
          ? 'Reverted and locked'
          : kindOfAction === 'lock'
            ? 'Locked'
            : 'Hidden',
    });
  }

  return (
    <XjPage
      title="Change feed"
      description="Every change a sync applied to a live job, without approval (D26). Choose in Settings which kinds notify you."
      permission={PERM.EXTERNAL_JOBS_CHANGES_VIEW}
    >
      <div className="flex flex-wrap items-center gap-2">
        <FilterSelect
          value={routeId}
          onChange={(v) => {
            setRouteId(v);
            setSourceId('');
            reset();
          }}
          options={routeOptions}
          placeholder="All routes"
          className="w-52"
        />
        <FilterSelect
          value={sourceId}
          onChange={(v) => {
            setSourceId(v);
            reset();
          }}
          options={sourceOptions}
          placeholder="All sources"
          className="w-60"
        />
        <FilterSelect
          value={kind}
          onChange={(v) => {
            setKind(v);
            reset();
          }}
          options={KINDS.map((k) => ({ value: k, label: humanise(k) }))}
          placeholder="Any kind"
          className="w-40"
        />
        <FilterSelect
          value={status}
          onChange={(v) => {
            setStatus(v);
            reset();
          }}
          options={[
            { value: 'APPLIED', label: 'Applied' },
            { value: 'REVERTED', label: 'Reverted' },
            { value: 'LOCKED', label: 'Locked' },
          ]}
          placeholder="Any status"
          className="w-40"
        />
        <FilterSelect
          value={notable}
          onChange={(v) => {
            setNotable(v);
            reset();
          }}
          options={[
            { value: 'yes', label: 'Notable only' },
            { value: 'no', label: 'Routine only' },
          ]}
          placeholder="Notable or not"
          className="w-40"
        />
        <input
          type="date"
          aria-label="From"
          className={`${inputCls} w-40`}
          value={from}
          onChange={(e) => {
            setFrom(e.target.value);
            reset();
          }}
        />
        <input
          type="date"
          aria-label="To"
          className={`${inputCls} w-40`}
          value={to}
          onChange={(e) => {
            setTo(e.target.value);
            reset();
          }}
        />
      </div>

      {isLoading && <p className="py-8 text-center text-sm text-[var(--text-muted)]">Loading…</p>}
      {error && (
        <p className="py-8 text-center text-sm text-red-600">Could not load the change feed.</p>
      )}
      {!isLoading && rows.length === 0 && (
        <p className="rounded-xl border border-[var(--border)] bg-white p-5 text-center text-sm text-[var(--text-muted)] sm:p-8">
          No changes match.
        </p>
      )}
      <div className="space-y-3">
        {rows.map((c) => (
          <div key={c.id} className="rounded-xl border border-[var(--border)] bg-white p-4">
            <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
              <div className="min-w-0 flex-1">
                <a
                  href={jobHref(c.jobPost.slug, c.jobPost.id)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-[var(--text)] hover:underline"
                >
                  {c.jobPost.title}
                </a>
                <div className="text-xs text-[var(--text-secondary)]">
                  {c.jobPost.company?.companyName ?? '—'} · {c.link.source.displayName} ·{' '}
                  <Link href={R.XJ_RECORD(c.link.id)} className="hover:underline">
                    record
                  </Link>
                  {c.runId && (
                    <>
                      {' · '}
                      <Link href={R.XJ_RUN(c.runId)} className="hover:underline">
                        run
                      </Link>
                    </>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {c.kinds.map((k) => (
                  <span
                    key={k}
                    className={`rounded-full px-2 py-0.5 text-xs ${c.notable ? 'bg-amber-50 text-amber-800' : 'bg-[var(--bg-tertiary)] text-[var(--text-secondary)]'}`}
                  >
                    {humanise(k)}
                  </span>
                ))}
                <StatusBadge value={c.status} />
                <span className="text-xs text-[var(--text-muted)]" title={fmtDateTime(c.createdAt)}>
                  {fmtAgo(c.createdAt)}
                </span>
              </div>
            </div>
            <div className="mt-3">
              <DiffTable diff={c.changes} />
            </div>
            {c.status === 'APPLIED' && (
              <div className="mt-3 flex flex-wrap gap-2">
                {can(PERM.EXTERNAL_JOBS_CHANGES_REVERT) && (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      leftIcon={<Undo2 className="h-3.5 w-3.5" />}
                      isLoading={busy === `revert-${c.id}`}
                      onClick={() => action(c, 'revert')}
                    >
                      Revert
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      leftIcon={<Lock className="h-3.5 w-3.5" />}
                      isLoading={busy === `lock-${c.id}`}
                      onClick={() => action(c, 'lock')}
                    >
                      Lock
                    </Button>
                  </>
                )}
                {can(PERM.EXTERNAL_JOBS_JOBS_HIDE) &&
                  (c.link.state === 'ACTIVE' || c.link.state === 'HIDDEN_TEMP') && (
                    <Button
                      size="sm"
                      variant="outline"
                      leftIcon={<EyeOff className="h-3.5 w-3.5" />}
                      isLoading={busy === `hide-${c.id}`}
                      onClick={() => action(c, 'hide')}
                    >
                      Hide
                    </Button>
                  )}
              </div>
            )}
            {c.status !== 'APPLIED' && c.actedAt && (
              <p className="mt-2 text-xs text-[var(--text-muted)]">
                {humanise(c.status)} {fmtDateTime(c.actedAt)}
              </p>
            )}
          </div>
        ))}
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
    </XjPage>
  );
}
