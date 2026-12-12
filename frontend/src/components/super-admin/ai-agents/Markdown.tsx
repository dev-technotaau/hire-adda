'use client';

/**
 * Pages as Markdown (11 Dec 2026): Accept: text/markdown, .md addresses and
 * the MCP read_page tool. Shown: the tokens saved against the HTML
 * (Cloudflare's estimate, four bytes a token), the kept copies, how requests
 * ended, every fallback to HTML with its reason, the pages agents read and
 * those that couldn't be read, the copies' sizes, how long and who.
 */
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import {
  BarList,
  ColumnChart,
  Kpi,
  Panel,
  StatusPill,
  VIZ,
  fmtCompact,
  fmtNum,
  fmtPct,
  fmtWhen,
} from '@/components/super-admin/visits/viz';
import type { AgentMarkdownReport } from '@/types/ai-agents';
import { changeOf, doorLabel, outcomeLabel, outcomeTone, reasonLabel, shareOf } from './labels';
import { CountBars, LatencyTable, SeriesLines, TopAgents, inOrder } from './parts';

const OUTCOME_LINES: Record<string, string> = {
  rendered: VIZ.series[0],
  cached: VIZ.series[1],
  fallback: VIZ.series[2],
  not_modified: VIZ.series[3],
};

const TOKEN_LINES: Record<string, { name: string; colour: string }> = {
  htmlTokens: { name: 'As HTML', colour: VIZ.series[1] },
  markdownTokens: { name: 'As Markdown', colour: VIZ.series[0] },
};

type Page = AgentMarkdownReport['pages'][number];
type FallbackPage = AgentMarkdownReport['fallbackPages'][number];

const pageLink = (path: string) => (
  <a
    href={path}
    target="_blank"
    rel="noopener noreferrer"
    className="font-medium break-all text-[var(--primary)] hover:underline"
  >
    {path}
  </a>
);

const PAGE_COLUMNS: DataTableColumn<Page>[] = [
  { id: 'path', header: 'Page', cell: (r) => pageLink(r.path), value: (r) => r.path },
  {
    id: 'count',
    header: 'Asked',
    type: 'number',
    cell: (r) => fmtNum(r.count),
    value: (r) => r.count,
    cellClassName: 'text-right tabular-nums',
  },
  {
    id: 'served',
    header: 'Served as Markdown',
    type: 'number',
    cell: (r) => fmtNum(r.served),
    value: (r) => r.served,
    cellClassName: 'text-right tabular-nums',
  },
  {
    id: 'fallbacks',
    header: 'Fell back',
    type: 'number',
    cell: (r) => fmtNum(r.fallbacks),
    value: (r) => r.fallbacks,
    cellClassName: 'text-right tabular-nums',
  },
  {
    id: 'tokensSaved',
    header: 'Tokens saved',
    type: 'number',
    cell: (r) => fmtCompact(r.tokensSaved),
    value: (r) => r.tokensSaved,
    cellClassName: 'text-right tabular-nums',
  },
  {
    id: 'avgTokens',
    header: 'Copy (tokens)',
    type: 'number',
    cell: (r) => (r.avgTokens === null ? '—' : fmtNum(r.avgTokens)),
    value: (r) => r.avgTokens,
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

const FALLBACK_COLUMNS: DataTableColumn<FallbackPage>[] = [
  { id: 'path', header: 'Page', cell: (r) => pageLink(r.path), value: (r) => r.path },
  {
    id: 'outcome',
    header: 'What happened',
    type: 'enum',
    cell: (r) => <StatusPill tone={outcomeTone(r.outcome)}>{outcomeLabel(r.outcome)}</StatusPill>,
    value: (r) => r.outcome,
    formatValue: outcomeLabel,
    filter: true,
  },
  {
    id: 'reason',
    header: 'Why',
    type: 'enum',
    cell: (r) => reasonLabel(r.reason),
    value: (r) => r.reason ?? '',
    formatValue: reasonLabel,
    filter: true,
  },
  {
    id: 'count',
    header: 'Times',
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

export default function Markdown({
  data,
  onPickAgent,
}: {
  data: AgentMarkdownReport;
  onPickAgent: (agent: string) => void;
}) {
  const t = data.totals;
  const served = t.rendered + t.cached;
  const fellBack = t.fallback + t.busy;
  const tokens = data.tokens.now;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        <Kpi
          label="Requests"
          value={fmtNum(t.requests)}
          change={changeOf(t.requests, t.before)}
          hint="Every page asked for as Markdown, by Accept, at a .md address or with MCP read_page"
        />
        <Kpi
          label="Served as Markdown"
          value={fmtNum(served)}
          sub={fmtPct(shareOf(served, t.requests))}
          hint="Converted now or from the kept copy"
        />
        <Kpi
          label="From the kept copy"
          value={fmtPct(shareOf(t.cached, served))}
          sub={fmtNum(t.cached)}
          hint="Copies kept in memory for a short while, so one render serves every agent"
        />
        <Kpi
          label="Not modified"
          value={fmtNum(t.notModified)}
          hint="Answered 304: the agent's copy was current (If-None-Match)"
        />
        <Kpi
          label="Tokens saved"
          value={fmtCompact(tokens.saved)}
          change={changeOf(tokens.saved, data.tokens.before.saved)}
          sub={tokens.reduction !== null ? `${fmtPct(tokens.reduction)} smaller` : undefined}
          hint="Cloudflare's estimate: about four bytes a token, of each page's HTML and of its Markdown copy"
        />
        <Kpi
          label="Fell back to HTML"
          value={fmtNum(fellBack)}
          sub={fmtPct(shareOf(fellBack, t.requests))}
          inverse
          change={null}
          hint="Too busy, too big, too slow or not HTML: the HTML page went out (a .md address answers 503 or 404)"
        />
        <Kpi label="Pages" value={fmtNum(t.pages)} hint="Different pages asked for" />
        <Kpi label="Agents" value={fmtNum(t.agents)} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title="Tokens: the HTML against its Markdown"
          note={`What the pages served would have been as HTML, and were as Markdown. By the ${data.period.bucket}, India time`}
        >
          <SeriesLines
            series={{ keys: Object.keys(TOKEN_LINES), points: data.tokens.series }}
            period={data.period}
            keys={Object.keys(TOKEN_LINES)}
            nameOf={(k) => TOKEN_LINES[k]?.name ?? k}
            colourOf={(k) => TOKEN_LINES[k]?.colour ?? VIZ.other}
            format={fmtCompact}
          />
        </Panel>
        <Panel title="Requests over time" note="By how they ended">
          <SeriesLines
            series={data.series}
            period={data.period}
            keys={Object.keys(OUTCOME_LINES)}
            nameOf={outcomeLabel}
            colourOf={(k) => OUTCOME_LINES[k] ?? VIZ.other}
          />
        </Panel>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Panel title="How pages were asked for">
          <CountBars rows={data.doors} labelOf={doorLabel} />
        </Panel>
        <Panel
          title="Why pages weren't served as Markdown"
          note="Fallbacks, busy moments, pages with no copy and refusals"
        >
          <BarList
            colour={VIZ.series[2]}
            empty="Every page asked for was served."
            rows={data.reasons.map((r) => ({
              key: `${r.outcome}:${r.reason ?? ''}`,
              label: r.reason ? reasonLabel(r.reason) : outcomeLabel(r.outcome),
              value: r.count,
              sub: outcomeLabel(r.outcome),
            }))}
          />
        </Panel>
        <Panel title="Answers" note="HTTP status of each answer">
          <CountBars rows={data.statuses} labelOf={(k) => k} colour={VIZ.series[1]} />
        </Panel>
      </div>

      <Panel
        title="Pages agents read"
        note="The 100 asked for most, with the tokens their Markdown saved"
      >
        <DataTable
          id="ai-agents-markdown-pages"
          data={data.pages}
          columns={PAGE_COLUMNS}
          rowKey={(r) => r.path}
          defaultSort={[{ id: 'count', desc: true }]}
          pageSize={25}
          exportCsv="ai-agent-markdown-pages"
          searchPlaceholder="Search the pages"
          emptyText="No page asked for as Markdown in this period yet."
        />
      </Panel>

      <Panel
        title="Pages that couldn't be served as Markdown"
        note="Where the HTML went out instead (or a .md address answered 503 or 404), and why"
      >
        <DataTable
          id="ai-agents-markdown-fallbacks"
          data={data.fallbackPages}
          columns={FALLBACK_COLUMNS}
          rowKey={(r) => `${r.path}:${r.outcome}:${r.reason ?? ''}`}
          defaultSort={[{ id: 'count', desc: true }]}
          pageSize={25}
          exportCsv="ai-agent-markdown-fallbacks"
          searchPlaceholder="Search the pages"
          emptyText="Every page asked for was served as Markdown."
        />
      </Panel>

      <div className="grid gap-4 md:grid-cols-3">
        <Panel title="Copy sizes" note="Tokens in each copy served">
          <ColumnChart
            data={inOrder(data.sizes, ['under 500', '500-2k', '2k-5k', '5k-20k', '20k+'])}
            valueName="Copies"
          />
        </Panel>
        <Panel title="How long answers take" note="Converting is slower than a kept copy">
          <LatencyTable rows={data.latency} keyHeader="Outcome" labelOf={outcomeLabel} />
        </Panel>
        <Panel title="Agents that read most" note="Choose one to see only that agent">
          <TopAgents agents={data.agents} onPick={onPickAgent} colour={VIZ.series[1]} />
        </Panel>
      </div>
    </div>
  );
}
