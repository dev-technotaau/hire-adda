/**
 * The Analytics pages of candidates, employers and staff (24 Dec 2026), every
 * tab of them: what a new account, company or site sees, who may see what,
 * and that no link leads nowhere and no query names a column that isn't there.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

jest.mock('../../config/prisma', () => jest.requireActual('./empty-database').emptyPrisma());
jest.mock('../../config/redis', () => ({
  redis: { status: 'ready', get: async () => null, set: async () => 'OK', mget: async () => [] },
}));
// Asked of Firebase otherwise
jest.mock('../../config/feature-flags', () => ({ isFeatureEnabled: async () => false }));
const mockWarn = jest.fn();
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: {
    warn: (...a: unknown[]) => mockWarn(...a),
    error: (...a: unknown[]) => mockWarn(...a),
    info: () => undefined,
    debug: () => undefined,
  },
}));

import { isKnownPermission } from '../../config/permissions';
import { TEAM_PERMISSIONS } from '../../config/team-permissions';
import type { Block } from '../blocks';
import { CANDIDATE_REPORT, candidateContext } from '../candidate';
import { candidateDashboardFigures } from '../candidate/dashboard';
import { EMPLOYER_REPORT } from '../employer';
import { employerDashboardFigures, hiringMetrics } from '../employer/dashboard';
import type { EmployerReportContext } from '../employer/context';
import { periodOf } from '../period';
import { runTab, type Report } from '../run';
import { STAFF_REPORT } from '../staff';
import { FEATURES } from '../staff/features';
import { asked } from './empty-database';

const NOW = new Date('2026-12-24T06:00:00Z');
const MONTH = periodOf({ range: '30d' }, NOW);
const YEAR = periodOf({ range: '12m', compare: 'none' }, NOW);

const employer = (may: EmployerReportContext['may'] = () => true): EmployerReportContext => ({
  companyId: 'k1',
  slug: 'example-foods',
  verified: false,
  ownerUserId: 'u1',
  actorUserId: 'u1',
  ownPeople: ['u1'],
  may,
});
const staff = { can: async () => true };

beforeEach(() => mockWarn.mockClear());

/** As the website has it (components/analytics-page/Blocks.tsx) */
function hasSomething(b: Block): boolean {
  switch (b.kind) {
    case 'tiles':
      return b.tiles.length > 0;
    case 'trend':
      return b.series.some((s) => [...s.points, ...(s.before ?? [])].some((n) => n > 0));
    case 'bars':
    case 'columns':
      return b.rows.some((r) => r.value > 0);
    case 'split':
      return b.parts.some((r) => r.value > 0);
    case 'hours':
      return b.cells.some((c) => c.value > 0);
    case 'funnel':
      return b.steps.length > 0;
    case 'steps':
      return b.items.length > 0;
    case 'table':
    case 'pay':
      return b.rows.length > 0;
    default:
      return false;
  }
}

async function everyTab<C>(report: Report<C>, c: C, p = MONTH) {
  const out: Array<[tab: string, blocks: Block[]]> = [];
  for (const { key } of report.tabs) out.push([key, (await runTab(report, c, p, key))!.blocks]);
  return out;
}

describe('with nothing to show yet', () => {
  const all = async (): Promise<Array<[string, Array<[string, Block[]]>]>> => [
    ['candidate', await everyTab(CANDIDATE_REPORT, await candidateContext('u1'))],
    ['employer', await everyTab(EMPLOYER_REPORT, employer())],
    ['staff', await everyTab(STAFF_REPORT, staff)],
  ];

  it('works out every tab: no card fails', async () => {
    for (const [who, tabs] of await all()) {
      for (const [tab, blocks] of tabs) {
        expect([who, tab, blocks.length > 0]).toEqual([who, tab, true]);
        expect([who, tab, blocks.filter((b) => b.kind === 'failed').map((b) => b.key)]).toEqual([
          who,
          tab,
          [],
        ]);
      }
    }
    expect(mockWarn).not.toHaveBeenCalled();
  });

  it('says why, on every card with nothing in it', async () => {
    const silent = (await all()).flatMap(([who, tabs]) =>
      tabs.flatMap(([tab, blocks]) =>
        blocks
          .filter((b) => !hasSomething(b) && !b.empty?.text)
          .map((b) => `${who} ${tab}: ${b.key}`)
      )
    );
    expect(silent).toEqual([]);
  });

  it('gives the dashboards no chart of noughts, and no comparison there is no record of', async () => {
    const none = { trends: [], statusDistribution: [], recentActivity: [] };
    expect(await candidateDashboardFigures('u1', NOW)).toMatchObject({
      ...none,
      summary: { offerRate: 0, avgResponseDays: null },
      lastWeek: { applications: { now: 0, before: null }, profileViews: { now: 0, before: null } },
    });
    expect(await employerDashboardFigures(employer(), NOW)).toMatchObject({
      ...none,
      salaryCompetitiveness: null,
      lastWeek: { applications: { now: 0, before: 0 }, profileViews: { now: 0, before: null } },
    });
    expect(await hiringMetrics(employer(), NOW)).toMatchObject({
      avgTimeToHireDays: null,
      totalHires: 0,
    });
  });

  it('gives each card of a tab a key of its own', async () => {
    for (const [who, tabs] of await all()) {
      for (const [tab, blocks] of tabs) {
        const keys = blocks.map((b) => `${b.kind}:${b.key}`);
        expect([who, tab, keys.filter((k, i) => keys.indexOf(k) !== i)]).toEqual([who, tab, []]);
      }
    }
  });

  it('compares with nothing when nothing is to be compared', async () => {
    const tabs = await everyTab(STAFF_REPORT, staff, YEAR);
    const tiles = tabs.flatMap(([, blocks]) =>
      blocks.flatMap((b) => (b.kind === 'tiles' ? b.tiles : []))
    );
    expect(tiles.length).toBeGreaterThan(80);
    expect(tiles.filter((t) => typeof t.before === 'number').map((t) => t.label)).toEqual([]);
  });
});

describe('who sees what', () => {
  it('asks only for permissions there are: a misspelt one would hide its card from every admin', async () => {
    const wanted = new Set<string>();
    for (const answer of [true, false]) {
      const c = { can: async (key: string) => (wanted.add(key), answer) };
      for (const tab of STAFF_REPORT.tabs) {
        await tab.can?.(c);
        for (const part of tab.parts) await part.can?.(c);
      }
    }
    expect(wanted.size).toBeGreaterThan(15);
    expect([...wanted].filter((key) => !isKnownPermission(key))).toEqual([]);
  });

  it('asks only for team permissions there are', async () => {
    const wanted = new Set<string>();
    for (const answer of [true, false]) {
      const c = employer((key) => (wanted.add(key), answer));
      for (const tab of EMPLOYER_REPORT.tabs) {
        await tab.can?.(c);
        for (const part of tab.parts) await part.can?.(c);
      }
    }
    const known: string[] = TEAM_PERMISSIONS.map((p) => p.key);
    expect(wanted.size).toBeGreaterThan(5);
    expect([...wanted].filter((key) => !known.includes(key))).toEqual([]);
  });

  it('gives an admin the tabs and cards of their own permissions, and nothing of money', async () => {
    const c = {
      can: async (key: string) => ['analytics.overview', 'analytics.jobs'].includes(key),
    };
    const answer = (await runTab(STAFF_REPORT, c, MONTH, 'money'))!;
    expect(answer.tabs.map((t) => t.key)).toEqual(['overview', 'jobs', 'features', 'messages']);
    // Not theirs to open: the first tab instead
    expect(answer.tab).toBe('overview');
    const glance = answer.blocks.find((b) => b.key === 'glance');
    const labels = glance?.kind === 'tiles' ? glance.tiles.map((t) => t.key) : [];
    expect(labels).toContain('candidates');
    expect(labels).not.toContain('taken');
    expect(labels).not.toContain('visits');
  });

  it('gives a recruiter who only looks after jobs no applicants, database or plan', async () => {
    const answer = (await runTab(
      EMPLOYER_REPORT,
      employer((key) => key === 'jobs.view'),
      MONTH
    ))!;
    expect(answer.tabs.map((t) => t.key)).toEqual(['overview', 'jobs', 'company']);
  });
});

const SOURCES = join(__dirname, '..');
const files = (readdirSync(SOURCES, { recursive: true }) as string[]).filter(
  (f) => f.endsWith('.ts') && !f.includes('__tests__')
);
const source = files.map((f) => readFileSync(join(SOURCES, f), 'utf8')).join('\n');

describe('the links', () => {
  const PAGES = join(__dirname, '../../../../frontend/src/app');

  /** Whether an address has a page: a folder of its name, a [part], or one behind (groups) */
  function hasPage(folder: string, parts: string[]): boolean {
    if (!existsSync(folder)) return false;
    const folders = readdirSync(folder).filter((f) => statSync(join(folder, f)).isDirectory());
    const groups = folders.filter((f) => f.startsWith('('));
    if (groups.some((g) => hasPage(join(folder, g), parts))) return true;
    if (parts.length === 0) return existsSync(join(folder, 'page.tsx'));
    const [first, ...rest] = parts;
    return folders
      .filter((f) => f === first || f.startsWith('['))
      .some((f) => hasPage(join(folder, f), f.startsWith('[...') ? [] : rest));
  }

  it('lead to pages there are', () => {
    const links = [...source.matchAll(/href: *(?:[^'`\n]*\? *)?(['`])(\/[^'`]*)\1?/g)].map(
      (m) => m[2]
    );
    expect(links.length).toBeGreaterThan(120);
    const lost = [...new Set(links)].filter((href) => {
      const path = href.split('?')[0].replace(/\$\{[^}]*\}?/g, 'x');
      return !hasPage(PAGES, path.split('/').filter(Boolean));
    });
    expect(lost).toEqual([]);
  });

  it('lead to tabs there are', () => {
    const tabsOf = (folder: string) =>
      files
        .filter((f) => f.startsWith(folder))
        .flatMap((f) =>
          [...readFileSync(join(SOURCES, f), 'utf8').matchAll(/'\?tab=(\w+)'/g)].map((m) => m[1])
        );
    const reports: Array<[string, string[]]> = [
      ['candidate', CANDIDATE_REPORT.tabs.map((t) => t.key)],
      ['employer', EMPLOYER_REPORT.tabs.map((t) => t.key)],
      ['staff', STAFF_REPORT.tabs.map((t) => t.key)],
    ];
    for (const [folder, tabs] of reports) {
      expect(tabsOf(folder).length).toBeGreaterThan(1);
      expect([folder, tabsOf(folder).filter((t) => !tabs.includes(t))]).toEqual([folder, []]);
    }
  });
});

describe('the queries', () => {
  /** Each table's columns, from the schema */
  const tables = new Map<string, Set<string>>();
  const schema = readFileSync(join(__dirname, '../../../prisma/schema.prisma'), 'utf8');
  for (const m of schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
    tables.set(m[1], new Set([...m[2].matchAll(/^ {2}(\w+)\s+\w/gm)].map((f) => f[1])));
  }

  /** One pair of brackets: its own text, those inside it as "()", and the names it gives */
  interface Scope {
    text: string;
    outer: Scope | null;
  }
  function scopesOf(sql: string): Scope[] {
    let at: Scope = { text: '', outer: null };
    const all = [at];
    let quoted = false;
    for (const c of sql.replace(/--[^\n]*/g, '')) {
      if (c === "'") quoted = !quoted;
      if (quoted) continue;
      if (c === '(') {
        at.text += '(';
        at = { text: '', outer: at };
        all.push(at);
      } else if (c === ')' && at.outer) {
        at = at.outer;
        at.text += ')';
      } else at.text += c;
    }
    return all;
  }

  /** What a query asks for and the schema doesn't have: `table.column`, by the names in reach of it */
  function misnamed(sql: string): string[] {
    const wrong: string[] = [];
    const names = new Map<Scope, { tables: Map<string, string[]>; made: Set<string> }>();
    const scopes = scopesOf(sql);
    for (const scope of scopes) {
      const named = new Map<string, string[]>();
      for (const [, table, alias] of scope.text.matchAll(
        /(?:FROM|JOIN)\s+"(\w+)"(?:\s+([a-z]\w*))?/g
      )) {
        if (!tables.has(table)) wrong.push(`no table ${table}`);
        else if (alias) named.set(alias, [...(named.get(alias) ?? []), table]);
      }
      // Queries given a name: "(…) x", "x AS (…)", and "FROM x y"
      const made = [
        ...scope.text.matchAll(/\(\)\s+(?:AS\s+)?([a-z]\w*)/g),
        ...scope.text.matchAll(/\b([a-z]\w*)\s+AS\s+(?:MATERIALIZED\s+)?\(/g),
        ...scope.text.matchAll(/(?:FROM|JOIN)\s+([a-z]\w*)/g),
        ...scope.text.matchAll(/(?:FROM|JOIN)\s+[a-z]\w*\s+([a-z]\w*)/g),
      ].map((m) => m[1]);
      names.set(scope, { tables: named, made: new Set(made) });
    }
    for (const scope of scopes) {
      for (const [, alias, column] of scope.text.matchAll(/\b([a-z]\w*)\."(\w+)"/g)) {
        for (let at: Scope | null = scope; at; at = at.outer) {
          const { tables: named, made } = names.get(at)!;
          if (made.has(alias)) break;
          const from = named.get(alias);
          if (!from) continue;
          if (!from.some((t) => tables.get(t)!.has(column))) {
            wrong.push(`${from.join(' or ')}.${column}`);
          }
          break;
        }
      }
    }
    return wrong;
  }

  it('would notice a column that isn’t there', () => {
    expect(
      misnamed('SELECT u."id", (SELECT MAX(j."nope") FROM "JobPost" j) FROM "User" u')
    ).toEqual(['JobPost.nope']);
    expect(misnamed('SELECT x."any" FROM (SELECT 1 AS "any") x')).toEqual([]);
  });

  it('read tables and columns there are', async () => {
    asked.length = 0;
    await everyTab(CANDIDATE_REPORT, await candidateContext('u1'));
    await everyTab(EMPLOYER_REPORT, employer());
    await everyTab(STAFF_REPORT, staff);
    await candidateDashboardFigures('u1', NOW);
    await employerDashboardFigures(employer(), NOW);
    await hiringMetrics(employer(), NOW);
    expect(asked.length).toBeGreaterThan(150);

    expect([...new Set(asked.flatMap(misnamed))]).toEqual([]);
  });

  it('say nothing of interviews: Hire Adda has no such step (the owner, 11 Nov 2026)', () => {
    const said = [...source.matchAll(/(?:label|title|text|help|note): *['`]([^'`]*)/g)].map(
      (m) => m[1]
    );
    expect(said.length).toBeGreaterThan(400);
    expect(said.filter((s) => /interview/i.test(s))).toEqual([]);
  });

  it('count every feature once, by a name of its own', () => {
    const labels = Object.values(FEATURES).map((f) => f.label);
    expect(new Set(labels).size).toBe(labels.length);
  });
});
