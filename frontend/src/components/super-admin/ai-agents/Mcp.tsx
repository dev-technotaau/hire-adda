'use client';

/**
 * The MCP server (11 Dec 2026): every request to /mcp. Shown: the methods
 * (initialize, tools/list, tools/call…) over time, the tools called and how
 * they went, the clients that connected (initialize's clientInfo) and the
 * protocol versions they spoke, the JSON-RPC errors by code, how long and
 * who. A tools/call's search or page is in the Search and Markdown tabs too,
 * as having come by MCP.
 */
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import {
  Kpi,
  Panel,
  StatusPill,
  TableFrame,
  VIZ,
  fmtNum,
  fmtWhen,
  td,
  tdNum,
  th,
  thNum,
} from '@/components/super-admin/visits/viz';
import type { AgentMcpReport } from '@/types/ai-agents';
import { changeOf, fmtDuration, outcomeLabel, outcomeTone, rpcCodeLabel } from './labels';
import { CountBars, SeriesLines, TopAgents } from './parts';

/** Each method keeps its colour on the chart */
const METHOD_COLOUR: Record<string, string> = {
  initialize: VIZ.series[0],
  'tools/list': VIZ.series[1],
  'tools/call': VIZ.series[2],
  'notifications/initialized': VIZ.series[3],
  'server/discover': VIZ.series[4],
  ping: VIZ.series[5],
};

type Client = AgentMcpReport['clients'][number];

const CLIENT_COLUMNS: DataTableColumn<Client>[] = [
  {
    id: 'client',
    header: 'Client',
    cell: (r) => <span className="font-medium">{r.client}</span>,
    value: (r) => r.client,
  },
  { id: 'version', header: 'Version', cell: (r) => r.version ?? '—', value: (r) => r.version },
  {
    id: 'count',
    header: 'Requests',
    type: 'number',
    cell: (r) => fmtNum(r.count),
    value: (r) => r.count,
    cellClassName: 'text-right tabular-nums',
  },
  {
    id: 'agents',
    header: 'Agents',
    type: 'number',
    cell: (r) => fmtNum(r.agents),
    value: (r) => r.agents,
    cellClassName: 'text-right tabular-nums',
  },
  {
    id: 'last',
    header: 'Last',
    type: 'date',
    cell: (r) => fmtWhen(r.last),
    value: (r) => new Date(r.last),
    cellClassName: 'whitespace-nowrap',
  },
];

export default function Mcp({
  data,
  onPickAgent,
}: {
  data: AgentMcpReport;
  onPickAgent: (agent: string) => void;
}) {
  const t = data.totals;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        <Kpi
          label="Requests"
          value={fmtNum(t.requests)}
          change={changeOf(t.requests, t.before)}
          hint="Every request to /mcp but a browser's preflight"
        />
        <Kpi
          label="Tool calls"
          value={fmtNum(t.toolCalls)}
          hint="tools/call: search or read_page"
        />
        <Kpi label="Answered" value={fmtNum(t.ok)} hint="Answered without an error" />
        <Kpi
          label="JSON-RPC errors"
          value={fmtNum(t.rpcError)}
          hint="An unknown method or tool, bad params, headers that don't match the body, a version we don't speak"
        />
        <Kpi
          label="Tool errors"
          value={fmtNum(t.toolError)}
          hint="The tool answered with isError: the rate limit, a page with no Markdown copy, a question too long…"
        />
        <Kpi
          label="Refused or bad"
          value={fmtNum(t.refused + t.badRequest)}
          hint="From a web page on another site (403), or not one JSON-RPC message"
        />
        <Kpi
          label="Internal errors"
          value={fmtNum(t.internalError)}
          hint="Something went wrong on our side (500)"
        />
        <Kpi
          label="Clients"
          value={fmtNum(t.clients)}
          sub={`${fmtNum(t.agents)} agents`}
          hint="Different clients by initialize's clientInfo name"
        />
      </div>

      <Panel
        title="Requests over time"
        note={`By method, by the ${data.period.bucket}, India time`}
      >
        <SeriesLines
          series={data.series}
          period={data.period}
          nameOf={(k) => k}
          colourOf={(k) => METHOD_COLOUR[k] ?? VIZ.series[6]}
        />
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Methods" note="Errors: JSON-RPC errors, refusals and bad requests">
          {data.methods.length === 0 ? (
            <p className="py-8 text-center text-sm text-[var(--text-muted)]">No request yet.</p>
          ) : (
            <TableFrame minWidth={480}>
              <thead>
                <tr className="border-b border-[var(--border)]">
                  <th className={th}>Method</th>
                  <th className={thNum}>Requests</th>
                  <th className={thNum}>Errors</th>
                  <th className={thNum}>Median</th>
                  <th className={thNum}>p95</th>
                </tr>
              </thead>
              <tbody>
                {data.methods.map((m) => (
                  <tr key={m.method} className="border-b border-[var(--border)] last:border-0">
                    <td className={`${td} font-mono text-xs`}>{m.method}</td>
                    <td className={tdNum}>{fmtNum(m.count)}</td>
                    <td className={tdNum}>{fmtNum(m.errors)}</td>
                    <td className={tdNum}>{fmtDuration(m.p50)}</td>
                    <td className={tdNum}>{fmtDuration(m.p95)}</td>
                  </tr>
                ))}
              </tbody>
            </TableFrame>
          )}
        </Panel>
        <Panel title="Tools" note="search and read_page: calls, errors and how long they took">
          {data.tools.length === 0 ? (
            <p className="py-8 text-center text-sm text-[var(--text-muted)]">No tool called yet.</p>
          ) : (
            <TableFrame minWidth={520}>
              <thead>
                <tr className="border-b border-[var(--border)]">
                  <th className={th}>Tool</th>
                  <th className={thNum}>Calls</th>
                  <th className={thNum}>Tool errors</th>
                  <th className={thNum}>JSON-RPC errors</th>
                  <th className={thNum}>Median</th>
                  <th className={thNum}>p95</th>
                </tr>
              </thead>
              <tbody>
                {data.tools.map((x) => (
                  <tr key={x.tool} className="border-b border-[var(--border)] last:border-0">
                    <td className={`${td} font-mono text-xs`}>{x.tool}</td>
                    <td className={tdNum}>{fmtNum(x.count)}</td>
                    <td className={tdNum}>{fmtNum(x.toolErrors)}</td>
                    <td className={tdNum}>{fmtNum(x.rpcErrors)}</td>
                    <td className={tdNum}>{fmtDuration(x.p50)}</td>
                    <td className={tdNum}>{fmtDuration(x.p95)}</td>
                  </tr>
                ))}
              </tbody>
            </TableFrame>
          )}
        </Panel>
      </div>

      <Panel
        title="Clients"
        note="Who connected, by the name and version they gave (initialize's clientInfo)"
      >
        <DataTable
          id="ai-agents-mcp-clients"
          data={data.clients}
          columns={CLIENT_COLUMNS}
          rowKey={(r) => `${r.client}@${r.version ?? ''}`}
          defaultSort={[{ id: 'count', desc: true }]}
          pageSize={25}
          exportCsv="ai-agent-mcp-clients"
          searchPlaceholder="Search the clients"
          emptyText="No client gave its name in this period."
        />
      </Panel>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Panel title="Protocol versions" note="As the request or initialize said">
          <CountBars rows={data.protocols} labelOf={(k) => k} />
        </Panel>
        <Panel title="JSON-RPC errors" note="By code">
          <CountBars
            rows={data.rpcCodes}
            labelOf={rpcCodeLabel}
            colour={VIZ.series[1]}
            empty="No error."
          />
        </Panel>
        <Panel title="How requests ended">
          <CountBars
            rows={data.outcomes}
            labelOf={(k) => <StatusPill tone={outcomeTone(k)}>{outcomeLabel(k)}</StatusPill>}
            colour={VIZ.series[2]}
          />
        </Panel>
        <Panel title="Answers" note="HTTP status">
          <CountBars rows={data.statuses} labelOf={(k) => k} colour={VIZ.series[3]} />
        </Panel>
      </div>

      <Panel title="Agents that used MCP most" note="Choose one to see only that agent">
        <TopAgents agents={data.agents} onPick={onPickAgent} colour={VIZ.series[2]} />
      </Panel>
    </div>
  );
}
