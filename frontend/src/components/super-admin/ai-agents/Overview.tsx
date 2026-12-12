'use client';

/**
 * The AI agents dashboard's overview (11 Dec 2026): every agent feature at
 * once against the period before. It shows requests by feature, the agents,
 * the kinds of agent, how each feature's requests ended, token savings,
 * failures and how long answers take.
 */
import {
  BarList,
  Donut,
  Kpi,
  Panel,
  StatusPill,
  TableFrame,
  fmtCompact,
  fmtNum,
  fmtPct,
  fmtWhen,
  td,
  tdNum,
  th,
  thNum,
} from '@/components/super-admin/visits/viz';
import type { AgentChannel, AgentOverview } from '@/types/ai-agents';
import {
  CHANNELS,
  CHANNEL_COLOUR,
  CHANNEL_LABEL,
  CHANNEL_NOTE,
  KIND_NOTE,
  changeOf,
  kindColour,
  kindLabel,
  outcomeLabel,
  outcomeTone,
  shareOf,
} from './labels';
import { LatencyTable, SeriesLines } from './parts';

const sum = (r: Record<AgentChannel, number>) => CHANNELS.reduce((s, c) => s + (r[c] ?? 0), 0);

export default function Overview({
  data,
  onPickAgent,
  onOpenTab,
}: {
  data: AgentOverview;
  onPickAgent: (agent: string) => void;
  onOpenTab: (tab: AgentChannel) => void;
}) {
  const { channels, health, tokens } = data;
  const total = sum(channels.now);
  const failRate = shareOf(health.now.failed, health.now.total);
  const failRateBefore = shareOf(health.before.failed, health.before.total);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Kpi
          label="Agent requests"
          value={fmtNum(total)}
          change={changeOf(total, sum(channels.before))}
          sub="every feature"
          hint="Search questions, pages as Markdown, MCP requests and discovery files, against the period before"
        />
        {CHANNELS.map((c) => (
          <Kpi
            key={c}
            label={CHANNEL_LABEL[c]}
            value={fmtNum(channels.now[c])}
            change={changeOf(channels.now[c], channels.before[c])}
            hint={CHANNEL_NOTE[c]}
          />
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi
          label="Agents"
          value={fmtNum(health.now.agents)}
          change={changeOf(health.now.agents, health.before.agents)}
          sub="by user agent"
          hint="Different agents, named from their user agents (ChatGPT-User, ClaudeBot, curl…)"
        />
        <Kpi
          label="Tokens saved by Markdown"
          value={fmtCompact(tokens.now.saved)}
          change={changeOf(tokens.now.saved, tokens.before.saved)}
          sub={
            tokens.now.reduction !== null
              ? `${fmtPct(tokens.now.reduction)} smaller than the HTML`
              : 'no page served yet'
          }
          hint="Cloudflare's estimate: about four bytes a token, of each page's HTML and of its Markdown copy, for every copy served"
        />
        <Kpi
          label="Our failures"
          value={fmtPct(failRate, 1)}
          change={
            failRate !== null && failRateBefore !== null && failRateBefore > 0
              ? (failRate - failRateBefore) / failRateBefore
              : null
          }
          inverse
          sub={`${fmtNum(health.now.failed)} of ${fmtNum(health.now.total)}`}
          hint="Answers that failed on our side: search unavailable, too busy to render, internal errors, any 5xx"
        />
        <Kpi
          label="Rate limited"
          value={fmtNum(health.now.limited)}
          change={changeOf(health.now.limited, health.before.limited)}
          inverse
          sub="agents past their limits"
          hint="Search's 120 questions a minute, and the site's limits for pages"
        />
      </div>

      <Panel title="Requests by feature" note={`By the ${data.period.bucket}, India time`}>
        <SeriesLines
          series={data.series}
          period={data.period}
          keys={CHANNELS}
          nameOf={(k) => CHANNEL_LABEL[k as AgentChannel] ?? k}
          colourOf={(k) => CHANNEL_COLOUR[k as AgentChannel]}
        />
      </Panel>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel title="Agents that asked most" note="Choose one to see only that agent everywhere">
          {data.agents.length === 0 ? (
            <p className="py-8 text-center text-sm text-[var(--text-muted)]">
              No agent in this period yet.
            </p>
          ) : (
            <TableFrame minWidth={720}>
              <thead>
                <tr className="border-b border-[var(--border)]">
                  <th className={th}>Agent</th>
                  <th className={thNum}>All</th>
                  {CHANNELS.map((c) => (
                    <th key={c} className={thNum}>
                      {CHANNEL_LABEL[c]}
                    </th>
                  ))}
                  <th className={thNum}>Failures</th>
                  <th className={thNum}>Last</th>
                </tr>
              </thead>
              <tbody>
                {data.agents.map((a) => (
                  <tr key={a.agent} className="border-b border-[var(--border)] last:border-0">
                    <td className={td}>
                      <button
                        type="button"
                        onClick={() => onPickAgent(a.agent)}
                        className="text-left font-medium text-[var(--primary)] hover:underline"
                      >
                        {a.agent}
                      </button>
                      <span className="block text-xs text-[var(--text-muted)]">
                        {kindLabel(a.kind)}
                      </span>
                    </td>
                    <td className={tdNum}>{fmtNum(a.total)}</td>
                    {CHANNELS.map((c) => (
                      <td key={c} className={tdNum}>
                        {fmtNum(a[c])}
                      </td>
                    ))}
                    <td className={tdNum}>{fmtNum(a.failed)}</td>
                    <td className={`${tdNum} whitespace-nowrap`}>{fmtWhen(a.last)}</td>
                  </tr>
                ))}
              </tbody>
            </TableFrame>
          )}
        </Panel>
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
          <ul className="mt-3 space-y-1 text-xs text-[var(--text-muted)]">
            {data.kinds.slice(0, 6).map((k) => (
              <li key={k.kind}>
                <span className="font-medium text-[var(--text-secondary)]">
                  {kindLabel(k.kind)}
                </span>
                : {fmtNum(k.agents)} agent{k.agents === 1 ? '' : 's'} · {KIND_NOTE[k.kind] ?? ''}
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {CHANNELS.map((c) => {
          const rows = data.outcomes.filter((o) => o.channel === c);
          const all = rows.reduce((s, r) => s + r.count, 0);
          return (
            <Panel
              key={c}
              title={`How ${CHANNEL_LABEL[c].toLowerCase()} went`}
              actions={
                <button
                  type="button"
                  onClick={() => onOpenTab(c)}
                  className="text-xs font-medium text-[var(--primary)] hover:underline"
                >
                  Open
                </button>
              }
            >
              <BarList
                colour={CHANNEL_COLOUR[c]}
                empty="Nothing yet."
                rows={rows.map((r) => ({
                  key: r.outcome,
                  label: (
                    <StatusPill tone={outcomeTone(r.outcome)}>{outcomeLabel(r.outcome)}</StatusPill>
                  ),
                  value: r.count,
                  sub: fmtPct(shareOf(r.count, all)),
                }))}
              />
            </Panel>
          );
        })}
      </div>

      <Panel
        title="How long answers take"
        note="From the request to the answer, on the website's server; MCP calls include the search or page they ran"
      >
        <LatencyTable
          rows={data.latency}
          keyHeader="Feature"
          labelOf={(k) => CHANNEL_LABEL[k as AgentChannel] ?? k}
        />
      </Panel>
    </div>
  );
}
