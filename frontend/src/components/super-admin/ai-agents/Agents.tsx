'use client';

/**
 * The agents (11 Dec 2026): every agent that used an agent feature, named
 * from its user agent (frontend lib/agent/agents.ts). Shown: the kinds of
 * agent, when agents ask (day of the week against hour, India time), the
 * busiest agents' own lines, and every agent with its features, failures,
 * limits, tokens saved, first and last time and the user agents it sent.
 */
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import UiTooltip from '@/components/ui/Tooltip';
import {
  Donut,
  Panel,
  Sparkline,
  TableFrame,
  WeekHourHeatmap,
  fmtCompact,
  fmtNum,
  fmtWhen,
  td,
  tdNum,
  th,
  thNum,
} from '@/components/super-admin/visits/viz';
import type { AgentAgentsReport, AgentRow } from '@/types/ai-agents';
import { KIND_LABEL, KIND_NOTE, kindColour, kindLabel } from './labels';

const count = (id: keyof AgentRow, header: string): DataTableColumn<AgentRow> => ({
  id,
  header,
  type: 'number',
  cell: (r) => fmtNum(Number(r[id])),
  value: (r) => Number(r[id]),
  cellClassName: 'text-right tabular-nums',
});

function columns(onPick: (agent: string) => void): DataTableColumn<AgentRow>[] {
  return [
    {
      id: 'agent',
      header: 'Agent',
      pin: 'start',
      cell: (r) => (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onPick(r.agent);
          }}
          className="text-left font-medium text-[var(--primary)] hover:underline"
        >
          {r.agent}
        </button>
      ),
      value: (r) => r.agent,
    },
    {
      id: 'kind',
      header: 'Kind',
      type: 'enum',
      cell: (r) => kindLabel(r.kind),
      value: (r) => r.kind,
      formatValue: kindLabel,
      filter: true,
      filterOptions: Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label })),
    },
    count('total', 'All'),
    count('search', 'Search'),
    count('markdown', 'Markdown'),
    count('mcp', 'MCP'),
    count('discovery', 'Discovery'),
    count('failed', 'Our failures'),
    count('rateLimited', 'Rate limited'),
    {
      id: 'tokensSaved',
      header: 'Tokens saved',
      type: 'number',
      cell: (r) => fmtCompact(r.tokensSaved),
      value: (r) => r.tokensSaved,
      cellClassName: 'text-right tabular-nums',
    },
    {
      id: 'first',
      header: 'First',
      type: 'date',
      cell: (r) => fmtWhen(r.first),
      value: (r) => new Date(r.first),
      cellClassName: 'whitespace-nowrap',
      defaultHidden: true,
    },
    {
      id: 'last',
      header: 'Last',
      type: 'date',
      cell: (r) => fmtWhen(r.last),
      value: (r) => new Date(r.last),
      cellClassName: 'whitespace-nowrap',
    },
    {
      id: 'userAgents',
      header: 'User agents',
      cell: (r) =>
        r.userAgents.length === 0 ? (
          '—'
        ) : (
          <UiTooltip
            content={r.userAgents.map((u) => `${fmtNum(u.count)} × ${u.userAgent}`).join('\n')}
            inline
          >
            <span className="block max-w-[22rem] truncate font-mono text-xs text-[var(--text-secondary)]">
              {r.userAgents[0].userAgent}
              {r.userAgents.length > 1 ? ` (+${r.userAgents.length - 1})` : ''}
            </span>
          </UiTooltip>
        ),
      value: (r) => r.userAgents.map((u) => u.userAgent).join(' | '),
      searchable: true,
    },
  ];
}

export default function Agents({
  data,
  onPickAgent,
}: {
  data: AgentAgentsReport;
  onPickAgent: (agent: string) => void;
}) {
  const top = data.series.keys;
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Kinds of agent" note="From each agent's user agent">
          <Donut
            label="Requests"
            data={data.kinds.map((k) => ({
              key: k.kind,
              label: kindLabel(k.kind),
              value: k.count,
            }))}
            colourOf={kindColour}
          />
          <TableFrame minWidth={420}>
            <thead>
              <tr className="border-b border-[var(--border)]">
                <th className={th}>Kind</th>
                <th className={thNum}>Agents</th>
                <th className={thNum}>Requests</th>
              </tr>
            </thead>
            <tbody>
              {data.kinds.map((k) => (
                <tr key={k.kind} className="border-b border-[var(--border)] last:border-0">
                  <td className={td}>
                    {kindLabel(k.kind)}
                    <span className="block text-xs text-[var(--text-muted)]">
                      {KIND_NOTE[k.kind] ?? ''}
                    </span>
                  </td>
                  <td className={tdNum}>{fmtNum(k.agents)}</td>
                  <td className={tdNum}>{fmtNum(k.count)}</td>
                </tr>
              ))}
            </tbody>
          </TableFrame>
        </Panel>
        <div className="space-y-4">
          <Panel title="When agents ask" note="Day of the week against the hour, India time">
            <WeekHourHeatmap
              cells={data.weekHour.map((c) => ({ dow: c.dow, hour: c.hour, value: c.count }))}
              valueName="Requests"
            />
          </Panel>
          <Panel title="The busiest agents" note="Each one's own line over the period">
            {top.length === 0 ? (
              <p className="py-6 text-center text-sm text-[var(--text-muted)]">No agent yet.</p>
            ) : (
              <ul className="space-y-2">
                {top.map((agent) => {
                  const values = data.series.points.map((p) => Number(p[agent] ?? 0));
                  const total = values.reduce((s, v) => s + v, 0);
                  return (
                    <li key={agent} className="flex items-center justify-between gap-3 text-sm">
                      <button
                        type="button"
                        onClick={() => onPickAgent(agent)}
                        className="min-w-0 truncate text-left font-medium text-[var(--primary)] hover:underline"
                      >
                        {agent}
                      </button>
                      <span className="flex shrink-0 items-center gap-3">
                        <Sparkline values={values} width={120} />
                        <span className="w-14 text-right tabular-nums">{fmtNum(total)}</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        </div>
      </div>

      <Panel
        title="Every agent"
        note="Choose a name to see only that agent everywhere. Hover a user agent for all it sent."
      >
        <DataTable
          id="ai-agents-agents"
          data={data.agents}
          columns={columns(onPickAgent)}
          rowKey={(r) => r.agent}
          defaultSort={[{ id: 'total', desc: true }]}
          pageSize={25}
          exportCsv="ai-agents"
          searchPlaceholder="Search agents and user agents"
          emptyText="No agent in this period yet."
        />
      </Panel>
    </div>
  );
}
