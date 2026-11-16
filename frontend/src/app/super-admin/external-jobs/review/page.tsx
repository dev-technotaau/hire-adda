'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useUrlNumber, useUrlPageSize, useUrlParam, useUrlServerSort } from '@/hooks/use-url-state';
import { useQuery } from '@tanstack/react-query';
import { Check, ExternalLink, RotateCcw, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import { promptDialog } from '@/components/ui/dialog-service';
import { ROUTES } from '@/constants/routes';
import { PERM } from '@/constants/permissions';
import { xjService } from '@/services/super-admin-external-jobs.service';
import type { ReviewItem, ReviewQueueKey } from '@/types/external-jobs';
import {
  CountTabs,
  Field,
  FilterSelect,
  Pager,
  T,
  T_DATA_TABLE,
  TableState,
  XJ,
  XjPage,
  fmtAgo,
  fmtNum,
  inputCls,
  useAct,
  useCan,
  PAGER_SIZES,
  useSourceOptions,
  useWatchBulkJob,
} from '@/components/super-admin/external-jobs/ui';
import { CompanyPicker } from '@/components/super-admin/external-jobs/RecordsPanel';
import { MAPPING_FIELD_LABEL } from '@/components/super-admin/external-jobs/labels';
import { DataTable, sortParams, type DataTableColumn } from '@/components/ui/data-table';
import Tooltip from '@/components/ui/Tooltip';

const R = ROUTES.SUPER_ADMIN;

type Tab = ReviewQueueKey | 'unmapped';
const TABS: readonly Tab[] = ['quarantine', 'company', 'low-quality', 'unmapped'];

interface Candidate {
  id: string;
  name: string;
  slug: string | null;
  score: number;
}

/** The quarantine, company decisions, low-quality records and unmapped values (master §9.13). */
export default function ReviewPage() {
  const [tab, setTab] = useUrlParam<Tab>('tab', 'quarantine', TABS);
  // The source filter, sort and page live in the address, so a reload or
  // coming back finds the queue as it was left
  const [sourceId, setSourceId] = useUrlParam('source', '');
  const [page, setPage] = useUrlNumber('page', 1);
  const [limit, setLimit] = useUrlPageSize('size', 50, PAGER_SIZES);
  const [deciding, setDeciding] = useState<ReviewItem | null>(null);
  const [sort, setSort] = useUrlServerSort();
  const sourceOptions = useSourceOptions();
  const { act, busy } = useAct();
  const watchBulkJob = useWatchBulkJob();
  const { can } = useCan();
  const canDecide = can(PERM.EXTERNAL_JOBS_REVIEW_DECIDE);

  const queue = useQuery({
    queryKey: [XJ, 'review', tab, sourceId, page, limit, sort],
    queryFn: () =>
      xjService.review({
        queue: tab as ReviewQueueKey,
        sourceId: sourceId || undefined,
        page,
        limit,
        ...sortParams(sort),
      }),
    enabled: tab !== 'unmapped',
  });
  const unmapped = useQuery({
    queryKey: [XJ, 'review-unmapped', sourceId],
    queryFn: () => xjService.reviewUnmapped({ sourceId: sourceId || undefined }),
    enabled: tab === 'unmapped',
  });
  const counts = queue.data?.queueCounts;
  const rows = queue.data?.items ?? [];

  async function quarantine(item: ReviewItem, decision: 'approve' | 'reject' | 'reprocess') {
    let note: string | undefined;
    if (decision === 'reject') {
      const n = await promptDialog({
        title: 'Reject',
        message: 'It is never published, and later runs do not bring it back.',
        label: 'Note',
        confirmLabel: 'Reject',
      });
      if (n === null) return;
      note = n || undefined;
    }
    await act(`${decision}-${item.id}`, () => xjService.decideQuarantine(item.id, decision, note), {
      confirm:
        decision === 'approve'
          ? {
              title: 'Publish it',
              message: 'You checked it and it is a genuine job. It goes live (within the caps).',
              confirmLabel: 'Publish',
            }
          : undefined,
      success:
        decision === 'approve'
          ? 'Published'
          : decision === 'reject'
            ? 'Rejected'
            : 'Queued to process again',
    });
  }

  type UnmappedRow = NonNullable<typeof unmapped.data>['values'][number];
  const unmappedField = (u: UnmappedRow) =>
    MAPPING_FIELD_LABEL[u.field as keyof typeof MAPPING_FIELD_LABEL] ?? u.field;
  const unmappedColumns: DataTableColumn<UnmappedRow>[] = [
    {
      id: 'field',
      header: 'Field',
      type: 'enum',
      filter: true,
      value: (u) => unmappedField(u),
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (u) => unmappedField(u),
    },
    {
      id: 'value',
      header: 'Value',
      value: (u) => u.value,
      headerClassName: T.th,
      cellClassName: `${T.td} font-mono text-xs`,
      cell: (u) => u.value,
    },
    {
      id: 'records',
      header: 'Records',
      type: 'number',
      value: (u) => u.count,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (u) => fmtNum(u.count),
    },
    {
      id: 'sources',
      header: 'Sources',
      value: (u) => u.sources.join(', '),
      headerClassName: T.th,
      cellClassName: `${T.td} text-xs`,
      cell: (u) => u.sources.join(', '),
    },
    {
      id: 'rule',
      header: '',
      label: 'Write a rule',
      pin: 'end',
      headerClassName: T.th,
      cellClassName: `${T.td} text-right`,
      cell: (u) => (
        <Link
          href={`${R.XJ_RULES}?tab=mapping&field=${encodeURIComponent(u.field)}&pattern=${encodeURIComponent(u.value)}`}
          className="text-primary text-sm hover:underline"
        >
          Write a rule
        </Link>
      ),
    },
  ];
  const decisionsOf = (item: ReviewItem) =>
    (item.decisions ?? {}) as {
      reason?: string;
      scamRules?: Array<{ rule: string; score: number; evidence?: string }>;
      companyReview?: Candidate[];
    };
  const reviewColumns: DataTableColumn<ReviewItem>[] = [
    {
      id: 'job',
      header: 'Job',
      sortKey: 'job',
      value: (item) => item.displayTitle ?? item.title,
      // The source's own title stays searchable (requisition numbers, codes).
      searchText: (item) =>
        `${item.title} ${item.companyName} ${item.locationText ?? ''} ${item.applyHost}`,
      exportValue: (item) =>
        `${item.displayTitle ?? item.title} (${item.companyName}, ${item.locationText ?? '—'})`,
      headerClassName: T.th,
      cellClassName: `${T.td} max-w-md`,
      cell: (item) => (
        <>
          <Tooltip
            content={
              item.displayTitle && item.displayTitle !== item.title
                ? `Source title: ${item.title}`
                : undefined
            }
            inline
          >
            <Link href={R.XJ_RECORD(item.id)} className={T.link}>
              {item.displayTitle ?? item.title}
            </Link>
          </Tooltip>
          <div className="text-xs text-[var(--text-secondary)]">
            {item.companyName} · {item.locationText ?? '—'}
          </div>
          <a
            href={item.applyUrl}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)] hover:underline"
          >
            {item.applyHost} <ExternalLink className="h-3 w-3" />
          </a>
        </>
      ),
    },
    {
      id: 'source',
      header: 'Source',
      sortKey: 'source',
      value: (item) => item.source.displayName,
      searchText: (item) => item.board?.boardKey,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (item) => (
        <>
          {item.source.displayName}
          {item.board && (
            <div className="text-xs text-[var(--text-muted)]">{item.board.boardKey}</div>
          )}
        </>
      ),
    },
    {
      id: 'detail',
      header: tab === 'company' ? 'Possible companies' : tab === 'quarantine' ? 'Why' : 'Quality',
      label: tab === 'company' ? 'Possible companies' : tab === 'quarantine' ? 'Why' : 'Quality',
      type: tab === 'company' ? 'text' : 'number',
      sortKey:
        tab === 'quarantine' ? 'scamScore' : tab === 'low-quality' ? 'qualityScore' : undefined,
      value: (item) =>
        tab === 'quarantine'
          ? item.scamScore
          : tab === 'low-quality'
            ? item.qualityScore
            : (decisionsOf(item).companyReview ?? []).map((c) => c.name).join(', ') || null,
      headerClassName: T.th,
      cellClassName: `${T.td} text-xs`,
      cell: (item) => {
        const dec = decisionsOf(item);
        return (
          <>
            {tab === 'quarantine' && (
              <>
                <div className="font-medium text-red-700">Scam score {item.scamScore}</div>
                {(dec.scamRules ?? []).map((h, i) => (
                  <div key={i}>
                    <span className="font-mono">{h.rule}</span> ({h.score})
                    {h.evidence ? `: ${h.evidence}` : ''}
                  </div>
                ))}
                {!dec.scamRules?.length && dec.reason && <div>{dec.reason}</div>}
                {item.flags.length > 0 && (
                  <div className="text-amber-700">{item.flags.join(', ')}</div>
                )}
              </>
            )}
            {tab === 'company' &&
              ((dec.companyReview ?? []).length ? (
                (dec.companyReview ?? []).map((c) => (
                  <div key={c.id}>
                    {c.name}{' '}
                    <span className="text-[var(--text-muted)]">({Math.round(c.score * 100)}%)</span>
                  </div>
                ))
              ) : (
                <span className="text-[var(--text-muted)]">No candidates recorded</span>
              ))}
            {tab === 'low-quality' && (
              <>
                <div>Quality {item.qualityScore}</div>
                {item.flags.length > 0 && (
                  <div className="text-amber-700">{item.flags.join(', ')}</div>
                )}
              </>
            )}
          </>
        );
      },
    },
    {
      id: 'seen',
      header: 'Seen',
      type: 'date',
      sortKey: 'firstSeenAt',
      value: (item) => item.firstSeenAt,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (item) => fmtAgo(item.firstSeenAt),
    },
    {
      id: 'actions',
      header: '',
      label: 'Actions',
      pin: 'end',
      headerClassName: T.th,
      cellClassName: `${T.td} text-right whitespace-nowrap`,
      cell: (item) => (
        <>
          {canDecide && tab === 'quarantine' && (
            <div className="flex justify-end gap-1">
              <Button
                size="sm"
                variant="outline"
                leftIcon={<Check className="h-3.5 w-3.5" />}
                isLoading={busy === `approve-${item.id}`}
                onClick={() => quarantine(item, 'approve')}
              >
                Publish
              </Button>
              <Button
                size="sm"
                variant="outline"
                leftIcon={<X className="h-3.5 w-3.5" />}
                isLoading={busy === `reject-${item.id}`}
                onClick={() => quarantine(item, 'reject')}
              >
                Reject
              </Button>
              <Button
                size="sm"
                variant="ghost"
                leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
                isLoading={busy === `reprocess-${item.id}`}
                onClick={() => quarantine(item, 'reprocess')}
              >
                Again
              </Button>
            </div>
          )}
          {canDecide && tab === 'company' && (
            <Button size="sm" onClick={() => setDeciding(item)}>
              Decide
            </Button>
          )}
          {tab === 'low-quality' && can(PERM.EXTERNAL_JOBS_WAREHOUSE_PUBLISH) && (
            <div className="flex justify-end gap-1">
              <Button
                size="sm"
                variant="outline"
                isLoading={busy === `pub-${item.id}`}
                onClick={() =>
                  act(
                    `pub-${item.id}`,
                    () => xjService.recordAction(item.id, { action: 'publish' }),
                    {
                      success: 'Published',
                    },
                  )
                }
              >
                Publish
              </Button>
              <Button
                size="sm"
                variant="outline"
                isLoading={busy === `rej-${item.id}`}
                onClick={() =>
                  act(
                    `rej-${item.id}`,
                    () =>
                      xjService.recordAction(item.id, { action: 'reject', note: 'Low quality' }),
                    { success: 'Rejected' },
                  )
                }
              >
                Reject
              </Button>
            </div>
          )}
        </>
      ),
    },
  ];

  return (
    <XjPage
      title="Review"
      description="Records the engine would not decide alone: quarantined for scam signals, waiting on a company match, or below the quality minimum; and the values no mapping rule covers yet."
      permission={PERM.EXTERNAL_JOBS_REVIEW_VIEW}
    >
      <div className="flex flex-wrap items-center gap-2">
        <CountTabs
          tabs={[
            { key: 'quarantine', label: 'Quarantine', count: counts?.quarantine },
            { key: 'company', label: 'Company to confirm', count: counts?.company },
            { key: 'low-quality', label: 'Low quality', count: counts?.['low-quality'] },
            { key: 'unmapped', label: 'Unmapped values' },
          ]}
          value={tab}
          onChange={(k) => {
            setTab(k);
            setPage(1);
          }}
        />
        <FilterSelect
          value={sourceId}
          onChange={(v) => {
            setSourceId(v);
            setPage(1);
          }}
          options={sourceOptions}
          placeholder="All sources"
          className="w-60"
        />
      </div>

      {tab === 'unmapped' ? (
        <div className="space-y-3">
          <p className="text-sm text-[var(--text-secondary)]">
            Values seen in the last 14 days that no mapping rule turns into a category, job type or
            the like. Write a rule for the common ones on the{' '}
            <Link href={`${R.XJ_RULES}?tab=unmapped`} className="text-primary underline">
              Rules page
            </Link>
            .
          </p>
          {unmapped.data && (
            <div className="flex flex-wrap gap-2 text-xs">
              {Object.entries(unmapped.data.byField).map(([f, n]) => (
                <span key={f} className="rounded-full bg-[var(--bg-tertiary)] px-2 py-0.5">
                  {MAPPING_FIELD_LABEL[f as keyof typeof MAPPING_FIELD_LABEL] ?? f}: {fmtNum(n)}
                </span>
              ))}
            </div>
          )}
          <DataTable
            id="xj-review-unmapped"
            data={unmapped.data?.values ?? []}
            columns={unmappedColumns}
            rowKey={(u) => `${u.field}-${u.value}`}
            exportCsv="unmapped-values"
            searchPlaceholder="Search values…"
            pageSize={50}
            {...T_DATA_TABLE}
            renderBodyState={(colSpan) =>
              (unmapped.isLoading || unmapped.error || !unmapped.data?.values.length) && (
                <TableState
                  colSpan={colSpan}
                  loading={unmapped.isLoading}
                  error={unmapped.error}
                  empty={!unmapped.data?.values.length}
                  emptyText="Every value is mapped."
                />
              )
            }
          />
        </div>
      ) : (
        <>
          <DataTable
            id="xj-review-queue"
            mode="server"
            data={rows}
            columns={reviewColumns}
            rowKey={(item) => item.id}
            serverSort={{
              value: sort,
              onChange: (next) => {
                setSort(next);
                setPage(1);
              },
            }}
            exportCsv="review-queue"
            {...T_DATA_TABLE}
            tableClassName={`${T.table} min-w-[1000px]`}
            renderBodyState={(colSpan) =>
              (queue.isLoading || queue.error || rows.length === 0) && (
                <TableState
                  colSpan={colSpan}
                  loading={queue.isLoading}
                  error={queue.error}
                  empty={!rows.length}
                  emptyText="Nothing to review."
                />
              )
            }
          />
          {queue.data && (
            <Pager
              page={queue.data.page}
              pages={queue.data.pages}
              total={queue.data.total}
              limit={queue.data.limit}
              onPage={setPage}
              onLimit={(l) => {
                setLimit(l);
                setPage(1);
              }}
            />
          )}
        </>
      )}
      {deciding && (
        <CompanyDecisionModal
          item={deciding}
          onClose={() => setDeciding(null)}
          onPublishing={watchBulkJob}
        />
      )}
    </XjPage>
  );
}

function CompanyDecisionModal({
  item,
  onClose,
  onPublishing,
}: {
  item: ReviewItem;
  onClose: () => void;
  /** Their records are going live in this background job */
  onPublishing: (jobId: string) => void;
}) {
  const { act, busy } = useAct();
  const candidates =
    ((item.decisions ?? {}) as { companyReview?: Candidate[] }).companyReview ?? [];
  const [choice, setChoice] = useState<'existing' | 'new'>(candidates.length ? 'existing' : 'new');
  const [companyId, setCompanyId] = useState(candidates[0]?.id ?? '');
  const [name, setName] = useState(item.companyName);

  async function save() {
    const res = await act(
      'decide',
      () =>
        xjService.decideCompany(
          item.id,
          choice === 'existing'
            ? { decision: 'existing', companyId }
            : { decision: 'new', name: name.trim() || undefined },
        ),
      {
        success: (r) =>
          `${fmtNum(r.records)} record(s) decided${r.jobId ? '; publishing them in the background' : ''}`,
      },
    );
    if (res?.jobId) onPublishing(res.jobId);
    if (res) onClose();
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      size="lg"
      title={`Which company is “${item.companyName}”?`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            isLoading={busy === 'decide'}
            disabled={
              choice === 'existing' ? !/^[0-9a-f-]{36}$/i.test(companyId) : name.trim().length < 2
            }
            onClick={save}
          >
            Decide
          </Button>
        </div>
      }
    >
      <p className="mb-4 text-sm text-[var(--text-secondary)]">
        Every other record waiting on the same company name follows this decision. Choosing an
        existing company also maps this name (and board) to it, so later jobs resolve on their own.
      </p>
      <div className="space-y-4">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            type="radio"
            checked={choice === 'existing'}
            onChange={() => setChoice('existing')}
            className="accent-primary"
          />
          The same as an existing company
        </label>
        {choice === 'existing' && (
          <div className="space-y-3 pl-6">
            {candidates.length > 0 && (
              <div className="space-y-1">
                {candidates.map((c) => (
                  <label key={c.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="radio"
                      checked={companyId === c.id}
                      onChange={() => setCompanyId(c.id)}
                      className="accent-primary"
                    />
                    {c.name}{' '}
                    <span className="text-xs text-[var(--text-muted)]">
                      ({Math.round(c.score * 100)}% similar)
                    </span>
                    <Link
                      href={R.XJ_COMPANY(c.id)}
                      target="_blank"
                      className="text-primary text-xs hover:underline"
                    >
                      Open
                    </Link>
                  </label>
                ))}
              </div>
            )}
            <CompanyPicker value={companyId} onChange={setCompanyId} />
          </div>
        )}
        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            type="radio"
            checked={choice === 'new'}
            onChange={() => setChoice('new')}
            className="accent-primary"
          />
          A different company (a new unclaimed profile)
        </label>
        {choice === 'new' && (
          <div className="pl-6">
            <Field label="Name">
              <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
          </div>
        )}
      </div>
    </Modal>
  );
}
