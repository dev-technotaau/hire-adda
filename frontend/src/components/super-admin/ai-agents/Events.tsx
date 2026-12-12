'use client';

/**
 * The events themselves (11 Dec 2026): every question, page, MCP request and
 * discovery file, newest first, with every field the website recorded. Paged
 * and sorted on the server, filtered by feature, outcome and a text (in the
 * question, page, user agent, agent, tool or client), with the period, agent
 * and kind from the page. An event opens in full. The export takes every
 * event the filters find, up to 10,000, as CSV. Reading this list and
 * exporting it are in the audit trail (backend audit/reads.ts): a question
 * can say something about someone.
 */
import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import {
  DataTable,
  TableSearch,
  type DataTableColumn,
  type ServerSort,
} from '@/components/ui/data-table';
import { csvCell, todayStamp, toCsv } from '@/components/ui/data-table/logic';
import { downloadBlob } from '@/hooks/use-bulk-select';
import { Panel, StatusPill, fmtNum } from '@/components/super-admin/visits/viz';
import { showToast } from '@/components/ui/Toast';
import { aiAgentsService } from '@/services/ai-agents.service';
import type { AgentChannel, AgentEventRow, AgentTrafficQuery } from '@/types/ai-agents';
import {
  CHANNELS,
  CHANNEL_LABEL,
  OUTCOME_LABEL,
  doorLabel,
  fmtBytes,
  fmtDuration,
  kindLabel,
  outcomeLabel,
  outcomeTone,
  reasonLabel,
  rpcCodeLabel,
} from './labels';
import { eventSubject } from './Live';

/** The outcomes each feature can have (backend agent-traffic/catalog.ts OUTCOMES) */
const OUTCOMES: Record<AgentChannel, string[]> = {
  search: [
    'answered',
    'nothing_found',
    'partial',
    'rate_limited',
    'bad_request',
    'unavailable',
    'docs',
    'off',
  ],
  markdown: [
    'rendered',
    'cached',
    'not_modified',
    'redirect',
    'error_page',
    'rate_limited',
    'busy',
    'fallback',
    'not_found',
    'bad_request',
    'off',
  ],
  mcp: [
    'ok',
    'rpc_error',
    'tool_error',
    'notification',
    'refused',
    'bad_request',
    'internal_error',
    'docs',
  ],
  discovery: ['served', 'not_modified', 'refused', 'error'],
};

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

const COLUMNS: DataTableColumn<AgentEventRow>[] = [
  {
    id: 'at',
    header: 'When',
    sortKey: 'at',
    cell: (e) => <span className="whitespace-nowrap tabular-nums">{when(e.at)}</span>,
    value: (e) => new Date(e.at),
    type: 'date',
  },
  {
    id: 'channel',
    header: 'Feature',
    cell: (e) => (
      <span>
        {CHANNEL_LABEL[e.channel]}
        <span className="block text-xs text-[var(--text-muted)]">{doorLabel(e.door)}</span>
      </span>
    ),
    value: (e) => CHANNEL_LABEL[e.channel],
  },
  {
    id: 'agent',
    header: 'Agent',
    cell: (e) => (
      <span>
        <span className="font-medium">{e.agent}</span>
        <span className="block text-xs text-[var(--text-muted)]">{kindLabel(e.agentKind)}</span>
      </span>
    ),
    value: (e) => e.agent,
  },
  {
    id: 'subject',
    header: 'What',
    cell: (e) => <span className="block max-w-[26rem] wrap-break-word">{eventSubject(e)}</span>,
    value: (e) => eventSubject(e),
  },
  {
    id: 'outcome',
    header: 'Outcome',
    cell: (e) => (
      <span>
        <StatusPill tone={outcomeTone(e.outcome)}>{outcomeLabel(e.outcome)}</StatusPill>
        {e.reason && (
          <span className="mt-0.5 block text-xs text-[var(--text-muted)]">
            {reasonLabel(e.reason)}
          </span>
        )}
      </span>
    ),
    value: (e) => outcomeLabel(e.outcome),
  },
  {
    id: 'status',
    header: 'Status',
    sortKey: 'status',
    type: 'number',
    cell: (e) => e.status ?? '—',
    value: (e) => e.status,
    cellClassName: 'text-right tabular-nums',
  },
  {
    id: 'durationMs',
    header: 'Took',
    sortKey: 'durationMs',
    type: 'number',
    cell: (e) => fmtDuration(e.durationMs),
    value: (e) => e.durationMs,
    cellClassName: 'text-right tabular-nums whitespace-nowrap',
  },
];

/** An event's fields as people read them, for its window and the export */
function fields(e: AgentEventRow): Array<[string, string]> {
  const out: Array<[string, string | null | undefined]> = [
    ['When', when(e.at)],
    ['Feature', CHANNEL_LABEL[e.channel]],
    ['Came by', e.door ? doorLabel(e.door) : null],
    ['Method', e.method],
    ['Outcome', outcomeLabel(e.outcome)],
    ['Why', e.reason ? reasonLabel(e.reason) : null],
    ['Status', e.status?.toString()],
    ['Agent', `${e.agent} (${kindLabel(e.agentKind)})`],
    ['User agent', e.userAgent],
    ['Page', e.path],
    ['Question', e.question],
    ['Kinds asked', e.types.length ? e.types.join(', ') : null],
    ['Results asked for', e.limit?.toString()],
    ['Results', e.results?.toString()],
    [
      'Results by kind',
      e.resultKinds
        ? Object.entries(e.resultKinds)
            .map(([k, n]) => `${k} ${n}`)
            .join(', ')
        : null,
    ],
    ['Answer as', e.format],
    ['Tool', e.tool],
    ['Client', e.client ? `${e.client}${e.clientVersion ? ` ${e.clientVersion}` : ''}` : null],
    ['Protocol', e.protocol],
    ['JSON-RPC error', e.rpcCode !== null ? rpcCodeLabel(e.rpcCode) : null],
    ['HTML', e.htmlBytes !== null ? fmtBytes(e.htmlBytes) : null],
    ['Markdown', e.markdownBytes !== null ? fmtBytes(e.markdownBytes) : null],
    ['Tokens', e.tokens !== null ? fmtNum(e.tokens) : null],
    ['Cache', e.cache],
    ['Took', e.durationMs !== null ? fmtDuration(e.durationMs) : null],
  ];
  return out.filter((f): f is [string, string] => typeof f[1] === 'string' && f[1] !== '');
}

const EXPORT_HEADER = [
  'When',
  'Feature',
  'Came by',
  'Method',
  'Outcome',
  'Why',
  'Status',
  'Agent',
  'Kind',
  'User agent',
  'Page',
  'Question',
  'Kinds asked',
  'Results asked for',
  'Results',
  'Tool',
  'Client',
  'Client version',
  'Protocol',
  'JSON-RPC error',
  'HTML bytes',
  'Markdown bytes',
  'Tokens',
  'Cache',
  'Took (ms)',
];

const exportRow = (e: AgentEventRow): string[] =>
  [
    new Date(e.at),
    CHANNEL_LABEL[e.channel],
    e.door ? doorLabel(e.door) : '',
    e.method,
    outcomeLabel(e.outcome),
    e.reason ? reasonLabel(e.reason) : '',
    e.status,
    e.agent,
    kindLabel(e.agentKind),
    e.userAgent,
    e.path,
    e.question,
    e.types.join(', '),
    e.limit,
    e.results,
    e.tool,
    e.client,
    e.clientVersion,
    e.protocol,
    e.rpcCode,
    e.htmlBytes,
    e.markdownBytes,
    e.tokens,
    e.cache,
    e.durationMs,
  ].map((v) => csvCell(v, v instanceof Date ? 'date' : 'text'));

const PAGE_SIZES = [25, 50, 100, 200];

export default function Events({ base }: { base: AgentTrafficQuery }) {
  const [channel, setChannel] = useState<AgentChannel | 'all'>('all');
  const [outcome, setOutcome] = useState('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(50);
  const [sort, setSort] = useState<ServerSort | null>(null);
  const [open, setOpen] = useState<AgentEventRow | null>(null);
  const [exporting, setExporting] = useState(false);

  const query: AgentTrafficQuery = {
    ...base,
    ...(channel !== 'all' ? { channel } : {}),
    ...(outcome !== 'all' ? { outcome } : {}),
    ...(search.trim() ? { q: search.trim() } : {}),
    page,
    limit,
    sort: sort
      ? (`${sort.sortOrder === 'desc' ? '-' : ''}${sort.sortBy}` as AgentTrafficQuery['sort'])
      : '-at',
  };
  const events = useQuery({
    queryKey: ['ai-agents', 'events', query],
    queryFn: () => aiAgentsService.events(query),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });

  const outcomeOptions = [
    { value: 'all', label: 'Every outcome' },
    ...(channel === 'all' ? Object.keys(OUTCOME_LABEL) : OUTCOMES[channel]).map((o) => ({
      value: o,
      label: outcomeLabel(o),
    })),
  ];

  const exportAll = async () => {
    setExporting(true);
    try {
      const { page: _page, limit: _limit, ...filters } = query;
      void _page;
      void _limit;
      const data = await aiAgentsService.exportEvents(filters);
      downloadBlob(
        new Blob([toCsv(EXPORT_HEADER, data.rows.map(exportRow))], {
          type: 'text/csv;charset=utf-8',
        }),
        `ai-agent-events-${todayStamp()}.csv`,
      );
      showToast.success(
        data.truncated
          ? `Exported the newest ${fmtNum(data.rows.length)} of ${fmtNum(data.total)} events (10,000 at most)`
          : `Exported ${fmtNum(data.rows.length)} events`,
      );
    } catch {
      showToast.error('The events couldn’t be exported. Try again.');
    } finally {
      setExporting(false);
    }
  };

  const pagination = events.data?.pagination;
  return (
    <Panel
      title="Events"
      note="Every question, page, MCP request and discovery file, with all that was recorded. Choose one to see it in full."
    >
      <DataTable
        id="ai-agents-events"
        mode="server"
        data={events.data?.items ?? []}
        columns={COLUMNS}
        rowKey={(e) => e.id}
        serverSort={{
          value: sort,
          onChange: (next) => {
            setSort(next);
            setPage(1);
          },
        }}
        onRowClick={(e) => setOpen(e)}
        exportCsv={false}
        toolbarStart={
          <div className="flex flex-wrap items-end gap-2">
            <Select
              options={[
                { value: 'all', label: 'Every feature' },
                ...CHANNELS.map((c) => ({ value: c, label: CHANNEL_LABEL[c] })),
              ]}
              value={channel}
              onChange={(v) => {
                setChannel(v as AgentChannel | 'all');
                setOutcome('all');
                setPage(1);
              }}
              clearable={false}
              size="sm"
              className="w-44"
            />
            <Select
              options={outcomeOptions}
              value={outcome}
              onChange={(v) => {
                setOutcome(v);
                setPage(1);
              }}
              clearable={false}
              searchable
              size="sm"
              className="w-48"
            />
            <TableSearch
              value={search}
              onChange={(v) => {
                setSearch(v);
                setPage(1);
              }}
              placeholder="Question, page, user agent, tool…"
            />
          </div>
        }
        toolbarEnd={
          <Button
            variant="outline"
            size="sm"
            onClick={exportAll}
            isLoading={exporting}
            leftIcon={<Download className="h-4 w-4" aria-hidden="true" />}
          >
            Export CSV
          </Button>
        }
        bodyState={
          events.isLoading ? (
            <p className="py-10 text-center text-sm text-[var(--text-muted)]">Loading…</p>
          ) : events.isError ? (
            <p className="py-10 text-center text-sm text-[#a12828]" role="alert">
              The events couldn’t be loaded. Try again.
            </p>
          ) : undefined
        }
        emptyText="No event matches."
      />
      {pagination && pagination.total > 0 && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-[var(--text-secondary)]">
          <span>
            {fmtNum((pagination.page - 1) * pagination.limit + 1)}–
            {fmtNum(Math.min(pagination.total, pagination.page * pagination.limit))} of{' '}
            {fmtNum(pagination.total)}
          </span>
          <span className="flex items-center gap-2">
            <Select
              options={PAGE_SIZES.map((n) => ({ value: String(n), label: `${n} a page` }))}
              value={String(limit)}
              onChange={(v) => {
                setLimit(Number(v));
                setPage(1);
              }}
              clearable={false}
              size="sm"
              className="w-32"
            />
            <Button
              variant="outline"
              size="sm"
              disabled={pagination.page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </Button>
            <span className="tabular-nums">
              Page {fmtNum(pagination.page)} of {fmtNum(pagination.pages)}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={pagination.page >= pagination.pages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </Button>
          </span>
        </div>
      )}

      <Modal isOpen={open !== null} onClose={() => setOpen(null)} title="Event" size="lg">
        {open && (
          <dl className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
            {fields(open).map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-[var(--text-muted)]">{label}</dt>
                <dd className="wrap-break-word text-[var(--text)]">{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </Modal>
    </Panel>
  );
}
