'use client';

/**
 * The discovery files (11 Dec 2026): how agents find the agent features.
 * Covered: llms.txt and llms-full.txt, the OpenAPI document, the AI catalog,
 * the API catalog (RFC 9727), the MCP server card and tdmrep.json. Shown are
 * fetches over time, each file and which agent read what. ai.txt is a static
 * file served without code, and robots.txt is for every crawler; neither is
 * counted.
 */
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import {
  Kpi,
  Panel,
  TableFrame,
  VIZ,
  fmtNum,
  fmtWhen,
  td,
  tdNum,
  th,
  thNum,
} from '@/components/super-admin/visits/viz';
import type { AgentDiscoveryReport } from '@/types/ai-agents';
import { changeOf, doorLabel, kindLabel } from './labels';
import { CountBars, SeriesLines } from './parts';

/** Each file keeps its colour on the chart */
const FILE_COLOUR: Record<string, string> = {
  'llms.txt': VIZ.series[0],
  'llms-full.txt': VIZ.series[1],
  openapi: VIZ.series[2],
  'mcp-server-card': VIZ.series[3],
  'ai-catalog': VIZ.series[4],
  'api-catalog': VIZ.series[5],
  tdmrep: VIZ.series[6],
};

type AgentFile = AgentDiscoveryReport['agentFiles'][number];

const AGENT_FILE_COLUMNS: DataTableColumn<AgentFile>[] = [
  {
    id: 'agent',
    header: 'Agent',
    cell: (r) => (
      <span>
        <span className="font-medium">{r.agent}</span>
        <span className="block text-xs text-[var(--text-muted)]">{kindLabel(r.kind)}</span>
      </span>
    ),
    value: (r) => r.agent,
  },
  {
    id: 'file',
    header: 'File',
    type: 'enum',
    cell: (r) => doorLabel(r.file),
    value: (r) => r.file,
    formatValue: doorLabel,
    filter: true,
  },
  {
    id: 'count',
    header: 'Fetches',
    type: 'number',
    cell: (r) => fmtNum(r.count),
    value: (r) => r.count,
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

export default function Discovery({ data }: { data: AgentDiscoveryReport }) {
  const t = data.totals;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Kpi label="Fetches" value={fmtNum(t.requests)} change={changeOf(t.requests, t.before)} />
        <Kpi
          label="Agents"
          value={fmtNum(t.agents)}
          hint="Different agents that read a discovery file"
        />
        <Kpi
          label="Files read"
          value={`${fmtNum(data.files.length)} of 7`}
          hint="llms.txt, llms-full.txt, the OpenAPI document, the AI catalog, the API catalog, the MCP server card and tdmrep.json"
        />
      </div>

      <Panel title="Fetches over time" note={`By file, by the ${data.period.bucket}, India time`}>
        <SeriesLines
          series={data.series}
          period={data.period}
          nameOf={doorLabel}
          colourOf={(k) => FILE_COLOUR[k] ?? VIZ.other}
        />
      </Panel>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,1fr)]">
        <Panel title="Files" note="Not modified: answered 304 to an agent whose copy was current">
          {data.files.length === 0 ? (
            <p className="py-8 text-center text-sm text-[var(--text-muted)]">
              No discovery file fetched in this period.
            </p>
          ) : (
            <TableFrame minWidth={560}>
              <thead>
                <tr className="border-b border-[var(--border)]">
                  <th className={th}>File</th>
                  <th className={thNum}>Fetches</th>
                  <th className={thNum}>Not modified</th>
                  <th className={thNum}>Agents</th>
                  <th className={thNum}>Last</th>
                </tr>
              </thead>
              <tbody>
                {data.files.map((f) => (
                  <tr key={f.file} className="border-b border-[var(--border)] last:border-0">
                    <td className={td}>{doorLabel(f.file)}</td>
                    <td className={tdNum}>{fmtNum(f.count)}</td>
                    <td className={tdNum}>{fmtNum(f.notModified)}</td>
                    <td className={tdNum}>{fmtNum(f.agents)}</td>
                    <td className={`${tdNum} whitespace-nowrap`}>{fmtWhen(f.last)}</td>
                  </tr>
                ))}
              </tbody>
            </TableFrame>
          )}
        </Panel>
        <Panel title="Answers" note="HTTP status">
          <CountBars rows={data.statuses} labelOf={(k) => k} />
        </Panel>
      </div>

      <Panel title="Which agent read what">
        <DataTable
          id="ai-agents-discovery-agents"
          data={data.agentFiles}
          columns={AGENT_FILE_COLUMNS}
          rowKey={(r) => `${r.agent}:${r.file}`}
          defaultSort={[{ id: 'count', desc: true }]}
          pageSize={25}
          exportCsv="ai-agent-discovery"
          searchPlaceholder="Search the agents"
          emptyText="No discovery file fetched in this period."
        />
      </Panel>
      <p className="text-xs text-[var(--text-muted)]">
        Not counted: ai.txt (a static file, served without code) and robots.txt (for every crawler,
        not an agent feature).
      </p>
    </div>
  );
}
