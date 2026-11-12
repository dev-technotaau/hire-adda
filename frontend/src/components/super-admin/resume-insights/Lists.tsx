'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { AlertTriangle, Loader2, Search } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Pagination from '@/components/ui/Pagination';
import {
  DataTable,
  STANDARD_TABLE,
  standardColumns,
  type DataTableColumn,
  type DataTableProps,
} from '@/components/ui/data-table';
import { ROUTES } from '@/constants/routes';
import { resumeInsightsService } from '@/services/resume-insights.service';
import type {
  InsightsRangeQuery,
  Person,
  ResumeBuilderAction,
  ResumeBuilderOutcome,
  ResumeCandidateRow,
  ResumeEventRow,
  ResumeParseRow,
} from '@/types/resume-insights';
import { fmtNum, fmtPct, fmtSeconds, fmtSize } from './Overview';

const PAGE_SIZES = [25, 50, 100];

const fmtWhen = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });

function useDebounced<T>(value: T, ms = 350): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function PersonCell({ person }: { person: Person | null }) {
  if (!person) return <span className="text-[var(--text-muted)]">Account deleted</span>;
  return (
    <div className="min-w-[11rem]">
      <Link
        href={ROUTES.SUPER_ADMIN.USER_DETAIL(person.id)}
        target="_blank"
        className="text-primary font-medium hover:underline"
      >
        {person.name}
      </Link>
      <p className="text-xs text-[var(--text-muted)]">{person.email}</p>
    </div>
  );
}

/**
 * The tabs' tables: the site's usual admin table (Super Admin → Users),
 * padded cells and lines between rows, each in a card (see ListTable).
 */
function ListTable<T>({ columns, ...props }: DataTableProps<T>) {
  return (
    <Card padding="sm">
      <DataTable<T> {...STANDARD_TABLE} {...props} columns={standardColumns(columns)} />
    </Card>
  );
}

function bodyState(loading: boolean, failed: boolean, empty: boolean, emptyText: string) {
  return function BodyState(colSpan: number) {
    return loading || failed || empty ? (
      <tr>
        <td colSpan={colSpan} className="px-4 py-10 text-center text-sm text-[var(--text-muted)]">
          {loading ? (
            <span className="inline-flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading…
            </span>
          ) : failed ? (
            <span className="inline-flex items-center gap-2 text-[var(--error)]">
              <AlertTriangle className="h-4 w-4" /> This couldn’t be loaded.
            </span>
          ) : (
            emptyText
          )}
        </td>
      </tr>
    ) : null;
  };
}

function SearchBox({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  // Sized here, not on the Input: its className reaches only the inner
  // <input>, and its full-width wrapper pushed the filters beside it onto a
  // second line
  return (
    <div className="w-full sm:w-72">
      <Input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Candidate name or email"
        leftIcon={<Search className="h-4 w-4" />}
        aria-label="Find a candidate"
        maxLength={120}
      />
    </div>
  );
}

// ── Who used which ──────────────────────────────────────────────────────

export function CandidatesList({ range }: { range: InsightsRangeQuery }) {
  const [q, setQ] = useState('');
  const query = useDebounced(q);
  const [limit, setLimit] = useState(25);
  const key = JSON.stringify([range, query, limit]);
  const [paging, setPaging] = useState({ key, page: 1 });
  const current = paging.key === key ? paging.page : 1;

  const { data, isLoading, isError } = useQuery({
    queryKey: ['resume-insights', 'candidates', range, query, current, limit],
    queryFn: () => resumeInsightsService.candidates({ ...range, q: query, page: current, limit }),
    placeholderData: keepPreviousData,
  });
  const rows = data?.items ?? [];

  const columns: DataTableColumn<ResumeCandidateRow>[] = [
    {
      id: 'candidate',
      header: 'Candidate',
      hideable: false,
      cell: (r) => <PersonCell person={r.candidate} />,
    },
    {
      id: 'generated',
      header: 'Resumes made',
      cell: (r) => (
        <div>
          <span className="font-semibold tabular-nums">{fmtNum(r.generated)}</span>
          {r.templates.length > 0 && (
            <p className="text-xs text-[var(--text-muted)]">{r.templates.join(', ')}</p>
          )}
        </div>
      ),
    },
    {
      id: 'previews',
      header: 'Previews',
      cell: (r) => (
        <div>
          <span className="tabular-nums">{fmtNum(r.previews)}</span>
          {r.previewed.length > 0 && (
            <p className="text-xs text-[var(--text-muted)]">{r.previewed.join(', ')}</p>
          )}
        </div>
      ),
    },
    { id: 'used', header: 'Made profile resume', cell: (r) => fmtNum(r.usedAsProfileResume) },
    { id: 'blocked', header: 'Refused', cell: (r) => fmtNum(r.blocked) },
    {
      id: 'parses',
      header: 'AI parses',
      cell: (r) => (
        <span className="tabular-nums">
          {fmtNum(r.parses)}
          {r.parsesFailed > 0 && (
            <span className="text-xs text-[var(--text-muted)]"> ({r.parsesFailed} failed)</span>
          )}
        </span>
      ),
    },
    {
      id: 'last',
      header: 'Last activity',
      cellClassName: 'whitespace-nowrap',
      cell: (r) => fmtWhen(r.lastAt),
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <SearchBox value={q} onChange={setQ} />
        {data && (
          <p className="text-sm text-[var(--text-secondary)]">
            {fmtNum(data.total)} candidate{data.total === 1 ? '' : 's'} used the resume builder in
            this period
          </p>
        )}
      </div>
      <ListTable
        id="resume-insights-candidates"
        mode="server"
        data={rows}
        columns={columns}
        rowKey={(r) => r.userId}
        exportCsv={false}
        tableClassName="w-full min-w-[900px] text-sm"
        renderBodyState={bodyState(
          isLoading,
          isError,
          rows.length === 0,
          'No one used the resume builder in this period.',
        )}
      />
      {data && data.total > 0 && (
        <Pagination
          currentPage={current}
          totalPages={data.pages}
          onPageChange={(p) => setPaging({ key, page: p })}
          totalItems={data.total}
          pageSize={limit}
          onPageSizeChange={setLimit}
          pageSizeOptions={PAGE_SIZES}
        />
      )}
    </div>
  );
}

// ── Everything done with the builder ────────────────────────────────────

const ACTION_LABEL: Record<ResumeBuilderAction, string> = {
  PREVIEW: 'Previewed a template',
  GENERATE: 'Generated a resume',
  USE_GENERATED: 'Made it their profile resume',
};

const OUTCOME: Record<
  ResumeBuilderOutcome,
  { label: string; variant: 'success' | 'warning' | 'error' }
> = {
  SUCCEEDED: { label: 'Done', variant: 'success' },
  BLOCKED: { label: 'Refused', variant: 'warning' },
  FAILED: { label: 'Failed', variant: 'error' },
};

const REASON: Record<string, string> = {
  PAYMENT_REQUIRED: 'Premium template without the plan',
  RESUME_NOT_READY: 'Profile not ready',
  GENERATION_FAILED: 'PDF could not be made',
};

export function ActivityList({
  range,
  templates,
}: {
  range: InsightsRangeQuery;
  templates: Array<{ value: string; label: string }>;
}) {
  const [q, setQ] = useState('');
  const query = useDebounced(q);
  const [action, setAction] = useState('');
  const [outcome, setOutcome] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [limit, setLimit] = useState(25);
  const filters = {
    ...range,
    q: query,
    action: (action || undefined) as ResumeBuilderAction | undefined,
    outcome: (outcome || undefined) as ResumeBuilderOutcome | undefined,
    templateId: templateId || undefined,
  };
  const key = JSON.stringify([filters, limit]);
  const [paging, setPaging] = useState({ key, page: 1 });
  const current = paging.key === key ? paging.page : 1;

  const { data, isLoading, isError } = useQuery({
    queryKey: ['resume-insights', 'events', filters, current, limit],
    queryFn: () => resumeInsightsService.events({ ...filters, page: current, limit }),
    placeholderData: keepPreviousData,
  });
  const rows = data?.items ?? [];

  const columns: DataTableColumn<ResumeEventRow>[] = [
    { id: 'at', header: 'When', cellClassName: 'whitespace-nowrap', cell: (r) => fmtWhen(r.at) },
    {
      id: 'candidate',
      header: 'Candidate',
      hideable: false,
      cell: (r) => <PersonCell person={r.candidate} />,
    },
    {
      id: 'what',
      header: 'What',
      cell: (r) => (
        <div className="min-w-[10rem]">
          <p>{ACTION_LABEL[r.action]}</p>
          {r.templateId && (
            <p className="text-xs text-[var(--text-muted)]">
              {r.template}
              {r.premium ? ' · has Premium' : ''}
            </p>
          )}
        </div>
      ),
    },
    {
      id: 'outcome',
      header: 'Outcome',
      cell: (r) => (
        <div>
          <Badge variant={OUTCOME[r.outcome].variant} size="sm">
            {OUTCOME[r.outcome].label}
          </Badge>
          {r.errorCode && (
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              {REASON[r.errorCode] ?? r.errorCode}
            </p>
          )}
        </div>
      ),
    },
    {
      id: 'details',
      header: 'Details',
      cell: (r) =>
        r.action === 'GENERATE' && r.outcome === 'SUCCEEDED' ? (
          <div className="text-xs text-[var(--text-secondary)]">
            <p>
              {fmtSeconds(r.durationMs)} · {fmtSize(r.bytes)} · {r.sections.length} sections
            </p>
            <p className="text-[var(--text-muted)]">
              {[r.preferences && 'availability', r.personal && 'personal details']
                .filter(Boolean)
                .join(', ') || 'no optional parts'}
            </p>
          </div>
        ) : (
          <span className="text-xs text-[var(--text-muted)]">—</span>
        ),
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <SearchBox value={q} onChange={setQ} />
        <Select
          options={[
            { value: 'PREVIEW', label: 'Previews' },
            { value: 'GENERATE', label: 'Resumes generated' },
            { value: 'USE_GENERATED', label: 'Made profile resume' },
          ]}
          value={action}
          onChange={setAction}
          placeholder="Everything"
          className="w-52"
        />
        <Select
          options={[
            { value: 'SUCCEEDED', label: 'Done' },
            { value: 'BLOCKED', label: 'Refused' },
            { value: 'FAILED', label: 'Failed' },
          ]}
          value={outcome}
          onChange={setOutcome}
          placeholder="Any outcome"
          className="w-40"
        />
        <Select
          options={templates}
          value={templateId}
          onChange={setTemplateId}
          placeholder="Any template"
          className="w-40"
        />
      </div>
      <ListTable
        id="resume-insights-events"
        mode="server"
        data={rows}
        columns={columns}
        rowKey={(r) => r.id}
        exportCsv={false}
        tableClassName="w-full min-w-[860px] text-sm"
        renderBodyState={bodyState(
          isLoading,
          isError,
          rows.length === 0,
          'Nothing matches in this period.',
        )}
      />
      {data && data.total > 0 && (
        <Pagination
          currentPage={current}
          totalPages={data.pages}
          onPageChange={(p) => setPaging({ key, page: p })}
          totalItems={data.total}
          pageSize={limit}
          onPageSizeChange={setLimit}
          pageSizeOptions={PAGE_SIZES}
        />
      )}
    </div>
  );
}

// ── Every AI parse ──────────────────────────────────────────────────────

const PARSE_STATUS: Record<
  ResumeParseRow['status'],
  { label: string; variant: 'success' | 'error' | 'info' | 'warning' }
> = {
  SUCCEEDED: { label: 'Succeeded', variant: 'success' },
  FAILED: { label: 'Failed', variant: 'error' },
  QUEUED: { label: 'Running', variant: 'info' },
  STUCK: { label: 'Never finished', variant: 'warning' },
};

const fileType = (mime: string | null) =>
  !mime
    ? '—'
    : mime === 'application/pdf'
      ? 'PDF'
      : mime.includes('wordprocessingml')
        ? 'DOCX'
        : mime === 'application/msword'
          ? 'DOC'
          : mime;

export function ParsesList({ range }: { range: InsightsRangeQuery }) {
  const [q, setQ] = useState('');
  const query = useDebounced(q);
  const [status, setStatus] = useState('');
  const [limit, setLimit] = useState(25);
  const filters = {
    ...range,
    q: query,
    status: (status || undefined) as 'QUEUED' | 'SUCCEEDED' | 'FAILED' | undefined,
  };
  const key = JSON.stringify([filters, limit]);
  const [paging, setPaging] = useState({ key, page: 1 });
  const current = paging.key === key ? paging.page : 1;

  const { data, isLoading, isError } = useQuery({
    queryKey: ['resume-insights', 'parses', filters, current, limit],
    queryFn: () => resumeInsightsService.parses({ ...filters, page: current, limit }),
    placeholderData: keepPreviousData,
  });
  const rows = data?.items ?? [];

  const columns: DataTableColumn<ResumeParseRow>[] = [
    { id: 'at', header: 'When', cellClassName: 'whitespace-nowrap', cell: (r) => fmtWhen(r.at) },
    {
      id: 'candidate',
      header: 'Candidate',
      hideable: false,
      cell: (r) => <PersonCell person={r.candidate} />,
    },
    {
      id: 'status',
      header: 'Status',
      cell: (r) => (
        <Badge variant={PARSE_STATUS[r.status].variant} size="sm">
          {PARSE_STATUS[r.status].label}
        </Badge>
      ),
    },
    {
      id: 'took',
      header: 'Took',
      cellClassName: 'whitespace-nowrap',
      cell: (r) => (
        <div className="text-xs">
          <p>{fmtSeconds(r.durationMs)}</p>
          {r.processingMs !== null && (
            <p className="text-[var(--text-muted)]">parser {fmtSeconds(r.processingMs)}</p>
          )}
        </div>
      ),
    },
    {
      id: 'file',
      header: 'File',
      cell: (r) => (
        <span className="text-xs">
          {fileType(r.mimeType)}
          {r.fileSize !== null ? ` · ${fmtSize(r.fileSize)}` : ''}
        </span>
      ),
    },
    {
      id: 'result',
      header: 'Read',
      cell: (r) =>
        r.status === 'SUCCEEDED' ? (
          <div className="text-xs">
            <p>
              {fmtPct(r.confidence)} confidence
              {r.warnings ? ` · ${r.warnings} warning${r.warnings === 1 ? '' : 's'}` : ''}
            </p>
            <p className="text-[var(--text-muted)]">
              {r.skills ?? '—'} skills · {r.experience ?? '—'} jobs · {r.education ?? '—'} schools
            </p>
          </div>
        ) : (
          <span className="text-xs text-[var(--text-muted)]">—</span>
        ),
    },
    {
      id: 'reason',
      header: 'Reason',
      cell: (r) =>
        r.error ? (
          <p className="max-w-[18rem] text-xs break-words text-[var(--text-secondary)]">
            {r.error}
            {r.attempts ? ` (after ${r.attempts} attempt${r.attempts === 1 ? '' : 's'})` : ''}
          </p>
        ) : (
          <span className="text-xs text-[var(--text-muted)]">—</span>
        ),
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <SearchBox value={q} onChange={setQ} />
        <Select
          options={[
            { value: 'SUCCEEDED', label: 'Succeeded' },
            { value: 'FAILED', label: 'Failed' },
            { value: 'QUEUED', label: 'Running or never finished' },
          ]}
          value={status}
          onChange={setStatus}
          placeholder="Any status"
          className="w-full sm:w-56"
        />
      </div>
      <ListTable
        id="resume-insights-parses"
        mode="server"
        data={rows}
        columns={columns}
        rowKey={(r) => r.id}
        exportCsv={false}
        tableClassName="w-full min-w-[960px] text-sm"
        renderBodyState={bodyState(
          isLoading,
          isError,
          rows.length === 0,
          'No parses in this period.',
        )}
      />
      {data && data.total > 0 && (
        <Pagination
          currentPage={current}
          totalPages={data.pages}
          onPageChange={(p) => setPaging({ key, page: p })}
          totalItems={data.total}
          pageSize={limit}
          onPageSizeChange={setLimit}
          pageSizeOptions={PAGE_SIZES}
        />
      )}
    </div>
  );
}
