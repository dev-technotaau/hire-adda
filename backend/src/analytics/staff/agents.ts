/** Staff analytics, AI agents: which AI services read Hire Adda, for what, and what they get. */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { lineOf, percentOf, plain, tileOf, type Block } from '../blocks';
import { inEither, measure, nowAndBefore, sumOf, within, type Counted } from '../measure';
import type { Period } from '../period';
import { onRecord } from '../records';
import type { Part } from '../run';
import { KEEP, namedRows, type StaffContext } from './context';

const can = (c: StaffContext) => c.can('analytics.agents');
const link = { label: 'Open AI agents', href: '/super-admin/ai-agents' };

const KINDS = {
  ai_assistant: 'Assistants answering someone',
  ai_search: 'AI search engines',
  ai_training: 'AI training crawlers',
  search_engine: 'Search engines',
  tool: 'Tools and scripts',
  browser: 'Browsers',
  other_bot: 'Other bots',
} as const;
type Kind = keyof typeof KINDS;
const KEYS = Object.keys(KINDS) as Kind[];
const CHANNELS: Record<string, string> = {
  markdown: 'Pages as Markdown',
  search: 'Agent search',
  mcp: 'MCP server',
  discovery: 'Discovery files',
};

async function requests(_c: StaffContext, asked: Period): Promise<Block[]> {
  const p = await onRecord(asked, 'agents');
  const at = Prisma.sql`e."at"`;
  const [s, [now], agents, channels] = await Promise.all([
    measure(
      KEYS,
      Prisma.sql`SELECT e."agentKind" AS "kind", date_trunc('hour', e."at") AS "at", COUNT(*) AS "n"
        FROM "AgentEvent" e WHERE ${inEither(at, p)} GROUP BY 1, 2`,
      p
    ),
    prisma.$queryRaw<
      Array<{ agents: number; bad: number; all: number; ms: number | null; saved: number | null }>
    >`
      SELECT COUNT(DISTINCT e."agent")::int AS "agents", (COUNT(*) FILTER (WHERE e."status" >= 500))::int AS "bad",
             COUNT(*)::int AS "all", (PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY e."durationMs"))::float8 AS "ms",
             (1 - SUM(e."markdownBytes")::float8 / NULLIF(SUM(e."htmlBytes") FILTER (WHERE e."markdownBytes" IS NOT NULL), 0))::float8 AS "saved"
      FROM "AgentEvent" e WHERE ${within(at, p)}`,
    prisma.$queryRaw<Counted[]>`
      SELECT e."agent" AS "label", ${nowAndBefore(at, p)} FROM "AgentEvent" e
      WHERE ${inEither(at, p)} GROUP BY 1 ORDER BY 2 DESC LIMIT 12`,
    prisma.$queryRaw<Counted[]>`
      SELECT e."channel" AS "label", ${nowAndBefore(at, p)} FROM "AgentEvent" e
      WHERE ${inEither(at, p)} GROUP BY 1 ORDER BY 2 DESC`,
  ]);
  const all = sumOf(...KEYS.map((k) => s[k]));
  return [
    {
      kind: 'tiles',
      key: 'requests',
      title: 'AI agents',
      wide: true,
      link,
      tiles: [
        tileOf('all', 'Requests', all),
        { key: 'agents', label: 'Different agents', value: now.agents },
        tileOf('assistants', KINDS.ai_assistant, s.ai_assistant, {
          help: 'ChatGPT, Claude and others opening a page because someone asked them something.',
        }),
        tileOf('searchers', KINDS.ai_search, s.ai_search),
        tileOf('training', KINDS.ai_training, s.ai_training, { good: undefined }),
        {
          key: 'bad',
          label: 'Failed on our side',
          value: percentOf(now.bad, now.all),
          unit: 'percent',
          note: `${now.bad.toLocaleString('en-IN')} requests`,
        },
        {
          key: 'ms',
          label: 'Slowest 1 in 20 took over',
          value: now.ms === null ? null : now.ms / 1000,
          unit: 'seconds',
        },
        {
          key: 'saved',
          label: 'Smaller than the web page',
          value: now.saved === null ? null : now.saved * 100,
          unit: 'percent',
          help: 'How much smaller the Markdown is that agents read instead of the page.',
        },
      ],
    },
    {
      kind: 'trend',
      key: 'over',
      title: 'Requests over time',
      wide: true,
      stacked: true,
      series: [
        lineOf('training', KINDS.ai_training, s.ai_training),
        lineOf('searchers', KINDS.ai_search, s.ai_search),
        lineOf('assistants', KINDS.ai_assistant, s.ai_assistant),
        lineOf('engines', KINDS.search_engine, s.search_engine),
        lineOf('others', 'Browsers, tools and other bots', sumOf(s.browser, s.tool, s.other_bot)),
      ],
      empty: { text: 'No agent asked for anything in this period.' },
    },
    {
      kind: 'bars',
      key: 'agents',
      title: 'Who asks',
      valueName: 'Requests',
      rows: namedRows(agents),
      total: now.all,
      empty: { text: 'No agent came in this period.' },
    },
    {
      kind: 'bars',
      key: 'channels',
      title: 'What they use',
      valueName: 'Requests',
      rows: namedRows(channels, (x) => CHANNELS[x] ?? plain(x)),
      total: now.all,
      empty: { text: 'No agent came in this period.' },
    },
  ];
}

async function reading(_c: StaffContext, p: Period): Promise<Block[]> {
  const [pages, questions] = await Promise.all([
    prisma.$queryRaw<Array<{ path: string; asked: number; agents: number }>>`
      SELECT e."path", COUNT(*)::int AS "asked", COUNT(DISTINCT e."agent")::int AS "agents"
      FROM "AgentEvent" e WHERE ${within(Prisma.sql`e."at"`, p)} AND e."path" IS NOT NULL
        AND e."agentKind" IN ('ai_assistant', 'ai_search') GROUP BY 1 ORDER BY 2 DESC LIMIT 10`,
    prisma.$queryRaw<Array<{ question: string; asked: number; results: number | null }>>`
      SELECT LOWER(TRIM(e."question")) AS "question", COUNT(*)::int AS "asked", AVG(e."results")::float8 AS "results"
      FROM "AgentEvent" e WHERE ${within(Prisma.sql`e."at"`, p)} AND NULLIF(TRIM(e."question"), '') IS NOT NULL
        -- An address template read as it stands ("…?q={query}")
        AND e."question" NOT LIKE '%{%'
      GROUP BY 1 ORDER BY 2 DESC LIMIT 10`,
  ]);
  return [
    {
      kind: 'table',
      key: 'pages',
      title: 'Pages AI assistants and AI search read',
      text: 'Training crawlers left out: they read everything.',
      columns: [
        { key: 'page', label: 'Page' },
        { key: 'asked', label: 'Times', unit: 'count' },
        { key: 'agents', label: 'Agents', unit: 'count' },
      ],
      rows: pages.map((r) => ({ page: r.path, asked: r.asked, agents: r.agents })),
      empty: { text: 'None read a page in this period.' },
    },
    {
      kind: 'table',
      key: 'questions',
      title: 'What they search for',
      columns: [
        { key: 'question', label: 'Search' },
        { key: 'asked', label: 'Times', unit: 'count' },
        { key: 'results', label: 'Results', unit: 'count' },
      ],
      rows: questions.map((r) => ({
        question: r.question,
        asked: r.asked,
        results: r.results === null ? null : Math.round(r.results),
      })),
      empty: { text: 'No agent searched in this period.' },
    },
  ];
}

export const AGENTS: Array<Part<StaffContext>> = [
  { key: 'requests', title: 'AI agents', can, keep: KEEP.heavy, load: requests },
  { key: 'reading', title: 'What they read', can, keep: KEEP.heavy, load: reading },
];
