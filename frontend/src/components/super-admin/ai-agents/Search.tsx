'use client';

/**
 * Search for agents (11 Dec 2026): /.well-known/search and the MCP search
 * tool. It shows the questions and how they ended, how they came, the limits
 * asked and the results given, what was searched and what answers held. It
 * also lists the questions themselves (and those that found nothing: what
 * the site may be missing), the API's answer cache, how long answers took
 * and who asked.
 */
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import {
  BarList,
  ColumnChart,
  Kpi,
  Panel,
  VIZ,
  fmtNum,
  fmtPct,
  fmtWhen,
} from '@/components/super-admin/visits/viz';
import type { AgentSearchReport } from '@/types/ai-agents';
import {
  RESULT_KIND_LABEL,
  SEARCH_TYPE_LABEL,
  changeOf,
  doorLabel,
  outcomeLabel,
  shareOf,
} from './labels';
import { CountBars, LatencyTable, SeriesLines, TopAgents, inOrder } from './parts';

/** The outcomes drawn over time, each in its own colour */
const OUTCOME_LINES: Record<string, string> = {
  answered: VIZ.series[0],
  nothing_found: VIZ.series[1],
  rate_limited: VIZ.series[2],
  unavailable: VIZ.series[3],
};

type Question = AgentSearchReport['questions'][number];
type Missing = AgentSearchReport['nothingFound'][number];

const QUESTION_COLUMNS: DataTableColumn<Question>[] = [
  {
    id: 'question',
    header: 'Question',
    cell: (r) => <span className="wrap-break-word">{r.question}</span>,
    value: (r) => r.question,
  },
  {
    id: 'n',
    header: 'Asked',
    type: 'number',
    cell: (r) => fmtNum(r.n),
    value: (r) => r.n,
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
    id: 'avgResults',
    header: 'Results (avg)',
    type: 'number',
    cell: (r) => (r.avgResults === null ? '—' : r.avgResults.toFixed(1)),
    value: (r) => r.avgResults,
    cellClassName: 'text-right tabular-nums',
  },
  {
    id: 'nothing',
    header: 'Found nothing',
    type: 'number',
    cell: (r) => fmtNum(r.nothing),
    value: (r) => r.nothing,
    cellClassName: 'text-right tabular-nums',
  },
  {
    id: 'last',
    header: 'Last asked',
    type: 'date',
    cell: (r) => fmtWhen(r.last),
    value: (r) => new Date(r.last),
    cellClassName: 'whitespace-nowrap',
  },
];

const MISSING_COLUMNS: DataTableColumn<Missing>[] = [
  {
    id: 'question',
    header: 'Question',
    cell: (r) => <span className="wrap-break-word">{r.question}</span>,
    value: (r) => r.question,
  },
  {
    id: 'n',
    header: 'Times',
    type: 'number',
    cell: (r) => fmtNum(r.n),
    value: (r) => r.n,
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
    header: 'Last asked',
    type: 'date',
    cell: (r) => fmtWhen(r.last),
    value: (r) => new Date(r.last),
    cellClassName: 'whitespace-nowrap',
  },
];

export default function Search({
  data,
  onPickAgent,
}: {
  data: AgentSearchReport;
  onPickAgent: (agent: string) => void;
}) {
  const t = data.totals;
  const asked = t.questions - t.docs - t.badRequest;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        <Kpi
          label="Requests"
          value={fmtNum(t.questions)}
          change={changeOf(t.questions, t.before)}
          hint="Every request to the search: questions, the usage page and bad requests"
        />
        <Kpi
          label="Answered"
          value={fmtPct(shareOf(t.answered, asked))}
          sub={fmtNum(t.answered)}
          hint="Of the questions asked (usage pages and bad requests aside): answers with at least one result"
        />
        <Kpi
          label="Found nothing"
          value={fmtNum(t.nothingFound)}
          sub={fmtPct(shareOf(t.nothingFound, asked))}
          hint="Questions answered with no result: see the list below for what the site may be missing"
        />
        <Kpi
          label="Rate limited"
          value={fmtNum(t.rateLimited)}
          hint="Agents past 120 questions a minute from one address"
        />
        <Kpi
          label="Unavailable or partial"
          value={fmtNum(t.unavailable + t.partial)}
          hint="The API failed (no answer), or some sources failed (part of an answer)"
        />
        <Kpi
          label="Different questions"
          value={fmtNum(t.distinctQuestions)}
          sub={`${fmtNum(t.agents)} agents`}
        />
        <Kpi
          label="Results an answer"
          value={t.avgResults === null ? '—' : t.avgResults.toFixed(1)}
          hint="The average number of results in an answer (at most 50; 10 unless asked)"
        />
        <Kpi
          label="API cache"
          value={fmtPct(shareOf(data.apiCache.hit, data.apiCache.checked))}
          sub={`${fmtNum(data.apiCache.hit)} of ${fmtNum(data.apiCache.checked)}`}
          hint="Answers the API served from its 2-minute cache, of those it said"
        />
      </div>

      <Panel title="Questions over time" note={`By the ${data.period.bucket}, India time`}>
        <SeriesLines
          series={data.series}
          period={data.period}
          keys={Object.keys(OUTCOME_LINES)}
          nameOf={outcomeLabel}
          colourOf={(k) => OUTCOME_LINES[k] ?? VIZ.other}
        />
      </Panel>

      <div className="grid gap-4 md:grid-cols-3">
        <Panel title="How questions came" note="The address, or the MCP search tool">
          <CountBars rows={data.doors} labelOf={doorLabel} />
        </Panel>
        <Panel title="Methods" note="GET ?q=, or a POST or QUERY body">
          <CountBars rows={data.methods} labelOf={(k) => k} colour={VIZ.series[1]} />
        </Panel>
        <Panel title="Answers as" note="Markdown unless asked for JSON">
          <CountBars
            rows={data.formats}
            labelOf={(k) => (k === 'json' ? 'JSON' : k === 'markdown' ? 'Markdown' : k)}
            colour={VIZ.series[2]}
          />
        </Panel>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Panel
          title="Results asked for"
          note="The limit each question asked (1 to 50; 10 when not said)"
        >
          <ColumnChart
            data={data.limits.map((l) => ({ label: l.key, value: l.count }))}
            valueName="Questions"
          />
        </Panel>
        <Panel title="Results given" note="How many results each answer held">
          <ColumnChart
            data={inOrder(data.results, ['0', '1-5', '6-10', '11-20', '21-50'])}
            valueName="Answers"
            colour={VIZ.series[1]}
          />
        </Panel>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Panel title="What they searched" note="The kinds asked for (all when none named)">
          <CountBars rows={data.types} labelOf={(k) => SEARCH_TYPE_LABEL[k] ?? k} />
        </Panel>
        <Panel title="What answers held" note="Results by kind, every answer added up">
          <BarList
            colour={VIZ.series[1]}
            rows={data.kinds.map((k) => ({
              key: k.key,
              label: RESULT_KIND_LABEL[k.key] ?? k.key,
              value: k.count,
            }))}
          />
        </Panel>
      </div>

      <Panel
        title="Questions asked"
        note="The 100 asked most, contact details hidden. Choose a header to sort; search and export above the table."
      >
        <DataTable
          id="ai-agents-search-questions"
          data={data.questions}
          columns={QUESTION_COLUMNS}
          rowKey={(r) => r.question}
          defaultSort={[{ id: 'n', desc: true }]}
          pageSize={25}
          exportCsv="ai-agent-questions"
          searchPlaceholder="Search the questions"
          emptyText="No question in this period yet."
        />
      </Panel>

      <Panel
        title="Questions that found nothing"
        note="What agents looked for and the site didn't have: jobs, companies or pages worth adding"
      >
        <DataTable
          id="ai-agents-search-nothing-found"
          data={data.nothingFound}
          columns={MISSING_COLUMNS}
          rowKey={(r) => r.question}
          defaultSort={[{ id: 'n', desc: true }]}
          pageSize={25}
          exportCsv="ai-agent-questions-nothing-found"
          searchPlaceholder="Search the questions"
          emptyText="Every question found something."
        />
      </Panel>

      <div className="grid gap-4 md:grid-cols-2">
        <Panel
          title="How long answers take"
          note="On the website's server, the API's search included"
        >
          <LatencyTable rows={data.latency} keyHeader="Came by" labelOf={doorLabel} />
        </Panel>
        <Panel title="Agents that searched most" note="Choose one to see only that agent">
          <TopAgents agents={data.agents} onPick={onPickAgent} />
        </Panel>
      </div>
    </div>
  );
}
