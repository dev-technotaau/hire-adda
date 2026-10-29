'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import { ROUTES } from '@/constants/routes';
import {
  useUrlFlag,
  useUrlNumber,
  useUrlPageSize,
  useUrlParam,
  useUrlServerSort,
} from '@/hooks/use-url-state';
import { PERM } from '@/constants/permissions';
import { xjService } from '@/services/super-admin-external-jobs.service';
import type {
  JobReportRow,
  LiveBlocklistType,
  ReportAction,
  ReportReason,
  ReportStatus,
} from '@/types/external-jobs';
import {
  CountTabs,
  Field,
  FilterSelect,
  Notice,
  Pager,
  StatusBadge,
  T,
  T_DATA_TABLE,
  TableState,
  XJ,
  XjPage,
  fmtDateTime,
  fmtMsLeft,
  inputCls,
  jobHref,
  textareaCls,
  useAct,
  useCan,
  PAGER_SIZES,
  useSourceOptions,
} from '@/components/super-admin/external-jobs/ui';
import { REPORT_REASON_LABEL, optionsOf } from '@/components/super-admin/external-jobs/labels';
import { DataTable, sortParams, type DataTableColumn } from '@/components/ui/data-table';

const R = ROUTES.SUPER_ADMIN;

const REPORT_TABS: readonly ReportStatus[] = ['OPEN', 'ACTIONED', 'DISMISSED'];

/** Job reports and rights-holder takedowns with their SLA timers (master §9.13; free-routes §3.11). */
export default function ReportsPage() {
  // One job's reports, from its warehouse record or the live jobs list.
  const jobPostId = useSearchParams().get('jobPostId') ?? undefined;
  const [status, setStatus] = useUrlParam<ReportStatus>('tab', 'OPEN', REPORT_TABS);
  // Filters, sort and page live in the address, so a reload or coming back
  // finds the list as it was left ("Every job" is kept as an empty origin)
  const [reason, setReason] = useUrlParam('reason', '', ['', ...Object.keys(REPORT_REASON_LABEL)]);
  const [origin, setOrigin] = useUrlParam('origin', 'EXTERNAL', ['', 'EXTERNAL', 'NATIVE']);
  const [verified, setVerified] = useUrlParam('verified', '', ['', 'yes', 'no']);
  const [sourceId, setSourceId] = useUrlParam('source', '');
  const [overdue, setOverdue] = useUrlFlag('overdue');
  const [page, setPage] = useUrlNumber('page', 1);
  const [limit, setLimit] = useUrlPageSize('size', 50, PAGER_SIZES);
  const [sort, setSort] = useUrlServerSort();
  const [resolving, setResolving] = useState<JobReportRow | null>(null);
  const sourceOptions = useSourceOptions();
  const { can } = useCan();
  const { data, isLoading, error } = useQuery({
    queryKey: [
      XJ,
      'reports',
      status,
      reason,
      origin,
      verified,
      sourceId,
      jobPostId,
      overdue,
      page,
      limit,
      sort,
    ],
    queryFn: () =>
      xjService.reports({
        status: [status],
        reason: reason ? [reason as ReportReason] : undefined,
        origin: (origin || undefined) as 'NATIVE' | 'EXTERNAL' | undefined,
        verified: (verified || undefined) as 'yes' | 'no' | undefined,
        sourceId: sourceId || undefined,
        jobPostId,
        overdue: overdue ? 'yes' : undefined,
        page,
        limit,
        ...sortParams(sort),
      }),
    refetchInterval: 60_000,
  });
  const rows = data?.items ?? [];
  const reset = () => setPage(1);

  const reporterName = (r: JobReportRow) =>
    r.user
      ? [r.user.firstName, r.user.lastName].filter(Boolean).join(' ') || r.user.email
      : (r.reporterEmail ?? 'A guest');
  const columns: DataTableColumn<JobReportRow>[] = [
    {
      id: 'job',
      header: 'Job',
      sortKey: 'job',
      value: (r) => r.jobPost.title,
      searchText: (r) => r.jobPost.company?.companyName,
      exportValue: (r) =>
        `${r.jobPost.title} (${r.jobPost.company?.companyName ?? '—'}${r.jobPost.source ? `, ${r.jobPost.source.displayName}` : ', native'})`,
      headerClassName: T.th,
      cellClassName: `${T.td} max-w-md`,
      cell: (r) => (
        <>
          <a
            href={jobHref(r.jobPost.slug, r.jobPost.id)}
            target="_blank"
            rel="noopener noreferrer"
            className={T.link}
          >
            {r.jobPost.title}
          </a>
          <div className="text-xs text-[var(--text-secondary)]">
            {r.jobPost.company?.companyName ?? '—'}
            {r.jobPost.source ? ` · ${r.jobPost.source.displayName}` : ' · native'}
          </div>
          <div className="mt-0.5 flex items-center gap-2 text-xs">
            <StatusBadge value={r.jobPost.status} />
            {r.jobPost.externalLink && (
              <Link
                href={R.XJ_RECORD(r.jobPost.externalLink.id)}
                className="text-primary hover:underline"
              >
                Record ({r.jobPost.externalLink.state.toLowerCase()})
              </Link>
            )}
          </div>
        </>
      ),
    },
    {
      id: 'reason',
      header: 'Reason',
      type: 'enum',
      sortKey: 'reason',
      value: (r) => REPORT_REASON_LABEL[r.reason],
      exportValue: (r) =>
        r.note ? `${REPORT_REASON_LABEL[r.reason]}: ${r.note}` : REPORT_REASON_LABEL[r.reason],
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => (
        <>
          <span
            className={
              r.reason === 'SCAM' || r.reason === 'FEE_REQUESTED' || r.reason === 'RIGHTS_HOLDER'
                ? 'font-semibold text-red-700'
                : ''
            }
          >
            {REPORT_REASON_LABEL[r.reason]}
          </span>
          {r.note && (
            <div className="mt-0.5 max-w-xs text-xs whitespace-pre-line text-[var(--text-secondary)]">
              {r.note}
            </div>
          )}
        </>
      ),
    },
    {
      id: 'reporter',
      header: 'Reporter',
      sortKey: 'createdAt',
      value: (r) => r.createdAt,
      type: 'date',
      searchText: (r) => `${reporterName(r)} ${r.user?.email ?? ''}`,
      exportValue: (r) =>
        `${reporterName(r)}${r.verifiedReporter ? ' (verified)' : ''}, ${fmtDateTime(r.createdAt)}`,
      headerClassName: T.th,
      cellClassName: `${T.td} text-xs`,
      cell: (r) => (
        <>
          {reporterName(r)}
          {r.user && <div className="text-[var(--text-muted)]">{r.user.email}</div>}
          {r.verifiedReporter ? (
            <div className="text-emerald-700">Verified account</div>
          ) : (
            <div className="text-[var(--text-muted)]">Not verified</div>
          )}
          <div className="text-[var(--text-muted)]">{fmtDateTime(r.createdAt)}</div>
        </>
      ),
    },
    {
      id: 'sla',
      header: status === 'OPEN' ? 'SLA' : 'Resolution',
      label: status === 'OPEN' ? 'SLA' : 'Resolution',
      type: 'date',
      sortKey: 'dueAt',
      sortDescFirst: false,
      value: (r) => r.dueAt,
      exportValue: (r) =>
        r.status === 'OPEN'
          ? fmtMsLeft(r.msLeft)
          : `${r.resolution ?? ''} ${fmtDateTime(r.handledAt)}`.trim(),
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) =>
        r.status === 'OPEN' ? (
          <span
            className={r.overdue ? 'font-semibold text-red-600' : 'text-[var(--text-secondary)]'}
          >
            {fmtMsLeft(r.msLeft)}
          </span>
        ) : (
          <span className="text-xs">
            {r.resolution}
            <div className="text-[var(--text-muted)]">{fmtDateTime(r.handledAt)}</div>
          </span>
        ),
    },
    {
      id: 'actions',
      header: '',
      label: 'Resolve',
      pin: 'end',
      headerClassName: T.th,
      cellClassName: `${T.td} text-right`,
      cell: (r) =>
        r.status === 'OPEN' &&
        can(PERM.EXTERNAL_JOBS_REPORTS_RESOLVE) && (
          <Button size="sm" onClick={() => setResolving(r)}>
            Resolve
          </Button>
        ),
    },
  ];

  return (
    <XjPage
      title="Reports and takedowns"
      description="Rights-holder takedowns are actioned within 3 hours, scam and fee reports within 36, the rest within 7 days. Reports from verified accounts count toward auto-hiding a job."
      permission={PERM.EXTERNAL_JOBS_REPORTS_VIEW}
    >
      {jobPostId && (
        <p className="text-sm text-[var(--text-secondary)]">
          One job&apos;s reports only.{' '}
          <Link href={R.XJ_REPORTS} className="text-primary underline">
            Show every report
          </Link>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <CountTabs
          tabs={[
            { key: 'OPEN', label: 'Open' },
            { key: 'ACTIONED', label: 'Actioned' },
            { key: 'DISMISSED', label: 'Dismissed' },
          ]}
          value={status}
          onChange={(k) => {
            setStatus(k);
            reset();
          }}
        />
        <FilterSelect
          value={reason}
          onChange={(v) => {
            setReason(v);
            reset();
          }}
          options={optionsOf(REPORT_REASON_LABEL).map((o) => ({
            ...o,
            label: `${o.label}${data?.reasonCounts[o.value] ? ` (${data.reasonCounts[o.value]} open)` : ''}`,
          }))}
          placeholder="Any reason"
          className="w-56"
        />
        <FilterSelect
          value={origin}
          onChange={(v) => {
            setOrigin(v);
            reset();
          }}
          options={[
            { value: 'EXTERNAL', label: 'External jobs' },
            { value: 'NATIVE', label: 'Native jobs' },
          ]}
          placeholder="Every job"
          className="w-40"
        />
        <FilterSelect
          value={sourceId}
          onChange={(v) => {
            setSourceId(v);
            reset();
          }}
          options={sourceOptions}
          placeholder="All sources"
          className="w-56"
        />
        <FilterSelect
          value={verified}
          onChange={(v) => {
            setVerified(v);
            reset();
          }}
          options={[
            { value: 'yes', label: 'Verified reporters' },
            { value: 'no', label: 'Unverified reporters' },
          ]}
          placeholder="Any reporter"
          className="w-48"
        />
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={overdue}
            onChange={(e) => {
              setOverdue(e.target.checked);
              reset();
            }}
            className="accent-primary h-4 w-4"
          />
          Overdue only
        </label>
      </div>

      <DataTable
        id="xj-reports"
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
        exportCsv="job-reports"
        {...T_DATA_TABLE}
        tableClassName={`${T.table} min-w-[1100px]`}
        renderBodyState={(colSpan) =>
          (isLoading || error || rows.length === 0) && (
            <TableState
              colSpan={colSpan}
              loading={isLoading}
              error={error}
              empty={!rows.length}
              emptyText="No reports here."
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
      {resolving && <ResolveModal report={resolving} onClose={() => setResolving(null)} />}
    </XjPage>
  );
}

const ACTIONS: Array<{ value: ReportAction; label: string; hint: string }> = [
  { value: 'hide', label: 'Hide the job', hint: 'The job leaves the site and stays hidden.' },
  {
    value: 'blocklist',
    label: 'Blocklist and hide',
    hint: 'Block the employer, host or record across every source, then hide the job.',
  },
  {
    value: 'restore',
    label: 'Restore (a wrong auto-hide)',
    hint: 'The job was hidden by reports but is fine: it comes back.',
  },
  { value: 'dismiss', label: 'Dismiss', hint: 'The report is not right; nothing changes.' },
  {
    value: 'respond',
    label: 'Reply to the reporter',
    hint: 'Emails your reply to the reporter and closes the report.',
  },
];

function ResolveModal({ report, onClose }: { report: JobReportRow; onClose: () => void }) {
  const { act, busy } = useAct();
  const external = report.jobPost.origin === 'EXTERNAL';
  const [action, setAction] = useState<ReportAction>(
    external ? (report.jobPost.status === 'PAUSED' ? 'restore' : 'hide') : 'dismiss',
  );
  const [resolution, setResolution] = useState('');
  const [allForJob, setAllForJob] = useState(true);
  const [blockType, setBlockType] = useState<LiveBlocklistType>('COMPANY_DOMAIN');
  const [blockReason, setBlockReason] = useState('');
  const [message, setMessage] = useState('');
  const canRespond = Boolean(report.reporterEmail || report.user?.email);
  const options = ACTIONS.filter((a) =>
    external ? true : a.value === 'dismiss' || a.value === 'respond',
  ).filter((a) => a.value !== 'respond' || canRespond);
  const ready =
    resolution.trim().length >= 3 &&
    (action !== 'blocklist' || blockReason.trim().length >= 3) &&
    (action !== 'respond' || message.trim().length >= 3);

  async function save() {
    const res = await act(
      'resolve',
      () =>
        xjService.resolveReport(report.id, {
          action,
          resolution: resolution.trim(),
          allForJob,
          ...(action === 'blocklist'
            ? { blocklist: { type: blockType, reason: blockReason.trim() } }
            : {}),
          ...(action === 'respond' ? { message: message.trim() } : {}),
        }),
      {
        success: (r) =>
          `${r.resolved} report(s) ${r.status === 'ACTIONED' ? 'actioned' : 'dismissed'}`,
      },
    );
    if (res) onClose();
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      size="lg"
      title={`${REPORT_REASON_LABEL[report.reason]}: ${report.jobPost.title}`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button isLoading={busy === 'resolve'} disabled={!ready} onClick={save}>
            Resolve
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {!external && (
          <Notice tone="info">
            A native job: moderate it from the Jobs page; here you can dismiss or reply.
          </Notice>
        )}
        <Field label="Action" hint={ACTIONS.find((a) => a.value === action)?.hint}>
          <Select value={action} onChange={(v) => setAction(v as ReportAction)} options={options} />
        </Field>
        {action === 'blocklist' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Block">
              <Select
                value={blockType}
                onChange={(v) => setBlockType(v as LiveBlocklistType)}
                options={[
                  { value: 'COMPANY_DOMAIN', label: "The employer's domain" },
                  { value: 'COMPANY_NAME', label: "The employer's name" },
                  { value: 'APPLY_HOST', label: 'The apply host' },
                  { value: 'EXTERNAL_ID', label: 'This record only' },
                ]}
              />
            </Field>
            <Field label="Blocklist reason">
              <input
                className={inputCls}
                value={blockReason}
                onChange={(e) => setBlockReason(e.target.value)}
              />
            </Field>
          </div>
        )}
        {action === 'respond' && (
          <Field label={`Reply to ${report.reporterEmail ?? report.user?.email}`}>
            <textarea
              rows={5}
              className={textareaCls}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
          </Field>
        )}
        <Field label="Resolution (kept on the report)">
          <textarea
            rows={2}
            className={textareaCls}
            value={resolution}
            onChange={(e) => setResolution(e.target.value)}
          />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={allForJob}
            onChange={(e) => setAllForJob(e.target.checked)}
            className="accent-primary h-4 w-4"
          />
          Resolve every open report on this job
        </label>
      </div>
    </Modal>
  );
}
