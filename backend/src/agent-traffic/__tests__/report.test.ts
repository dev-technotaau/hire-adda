/**
 * The AI agents dashboard's reports (agent-traffic/report.ts, 11 Dec 2026):
 * the period and its buckets (India's hours and days), the series with every
 * bucket present, Cloudflare's token estimate, the filters, and a report's
 * shape over an empty table.
 */
const queryRaw = jest.fn();
jest.mock('../../config/prisma', () => ({
  prisma: { $queryRaw: (...a: unknown[]) => queryRaw(...a) },
}));

import type { Prisma } from '@prisma/client';
import {
  agentsReport,
  agentTrafficQuerySchema,
  agentTrafficScopeOf,
  bucketKeys,
  eventFilter,
  eventsExport,
  listFilter,
  liveReport,
  markdownReport,
  mcpReport,
  overviewReport,
  pivot,
  searchReport,
  discoveryReport,
  tokenSavings,
  tokensOf,
} from '../report';

const NOW = new Date('2026-12-11T10:00:00.000Z');
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

beforeEach(() => {
  queryRaw.mockReset();
  queryRaw.mockResolvedValue([]);
});

describe('agentTrafficScopeOf', () => {
  it('reads the last 7 days by the day unless asked, with the 7 days before', () => {
    const s = agentTrafficScopeOf(agentTrafficQuerySchema.parse({}), NOW);
    expect(s.to).toEqual(NOW);
    expect(s.from).toEqual(new Date(NOW.getTime() - 7 * DAY));
    expect(s.prevFrom).toEqual(new Date(NOW.getTime() - 14 * DAY));
    expect(s.prevTo).toEqual(s.from);
    expect(s.bucket).toBe('day');
    expect(s).toMatchObject({ page: 1, limit: 50, sort: '-at', agent: null, channel: null });
  });

  it('goes by the hour up to two days, and keeps a period between an hour and 400 days', () => {
    const day = agentTrafficScopeOf(
      agentTrafficQuerySchema.parse({ from: new Date(NOW.getTime() - DAY).toISOString() }),
      NOW
    );
    expect(day.bucket).toBe('hour');
    const short = agentTrafficScopeOf(
      agentTrafficQuerySchema.parse({ from: new Date(NOW.getTime() - 60_000).toISOString() }),
      NOW
    );
    expect(NOW.getTime() - short.from.getTime()).toBe(HOUR);
    const long = agentTrafficScopeOf(
      agentTrafficQuerySchema.parse({ from: '2020-01-01T00:00:00.000Z' }),
      NOW
    );
    expect(NOW.getTime() - long.from.getTime()).toBe(400 * DAY);
  });

  it('reads the filters, "all" and blanks as none', () => {
    const s = agentTrafficScopeOf(
      agentTrafficQuerySchema.parse({
        agent: ' ClaudeBot ',
        kind: 'ai_training',
        channel: 'all',
        outcome: '',
        q: 'pune',
        page: '3',
        limit: '100',
        sort: 'durationMs',
      }),
      NOW
    );
    expect(s).toMatchObject({
      agent: 'ClaudeBot',
      kind: 'ai_training',
      channel: null,
      outcome: null,
      q: 'pune',
      page: 3,
      limit: 100,
      sort: 'durationMs',
    });
  });

  it('refuses what it does not know', () => {
    expect(agentTrafficQuerySchema.safeParse({ kind: 'robot' }).success).toBe(false);
    expect(agentTrafficQuerySchema.safeParse({ channel: 'email' }).success).toBe(false);
    expect(agentTrafficQuerySchema.safeParse({ sort: 'agent' }).success).toBe(false);
    expect(agentTrafficQuerySchema.safeParse({ from: 'yesterday' }).success).toBe(false);
  });
});

describe('bucketKeys', () => {
  it("names India's hours for a day: 24 of them", () => {
    // 00:00 to 24:00 IST on 11 Dec 2026
    const keys = bucketKeys({
      from: new Date('2026-12-10T18:30:00.000Z'),
      to: new Date('2026-12-11T18:30:00.000Z'),
      bucket: 'hour',
    });
    expect(keys).toHaveLength(24);
    expect(keys[0]).toBe('2026-12-11T00:00');
    expect(keys[23]).toBe('2026-12-11T23:00');
  });

  it("names India's days, the first and last included", () => {
    const keys = bucketKeys({
      from: new Date('2026-12-04T10:00:00.000Z'),
      to: NOW,
      bucket: 'day',
    });
    expect(keys[0]).toBe('2026-12-04');
    expect(keys[keys.length - 1]).toBe('2026-12-11');
    expect(keys).toHaveLength(8);
  });
});

describe('pivot', () => {
  it('has every bucket, zeros where nothing happened, and adds up', () => {
    const points = pivot(
      ['a', 'b', 'c'],
      [
        { b: 'a', k: 'search', n: 2 },
        { b: 'c', k: 'search', n: 1 },
        { b: 'c', k: 'search', n: 4 },
        { b: 'c', k: 'mcp', n: 3 },
        // Not a bucket of the period, nor a key shown
        { b: 'z', k: 'search', n: 9 },
        { b: 'a', k: 'email', n: 9 },
      ],
      ['search', 'mcp']
    );
    expect(points).toEqual([
      { bucket: 'a', search: 2, mcp: 0 },
      { bucket: 'b', search: 0, mcp: 0 },
      { bucket: 'c', search: 5, mcp: 3 },
    ]);
  });
});

describe('token savings', () => {
  it("are Cloudflare's estimate: four bytes a token", () => {
    expect(tokensOf(4_003)).toBe(1_000);
    expect(tokenSavings(400_000, 20_000)).toEqual({
      htmlTokens: 100_000,
      markdownTokens: 5_000,
      saved: 95_000,
      reduction: 0.95,
    });
    expect(tokenSavings(0, 0).reduction).toBeNull();
  });
});

describe('the filters', () => {
  const scope = agentTrafficScopeOf(
    agentTrafficQuerySchema.parse({ agent: 'GPTBot', kind: 'ai_training', q: '50%_off' }),
    NOW
  );

  it('keep to the period, the agent and its kind', () => {
    const sql = eventFilter(scope, 'now', 'search');
    // Postgres's placeholders (Prisma.Sql text; its `sql` uses "?")
    expect(sql.text).toMatch(/e\."at" >= \$1 AND e\."at" < \$2/);
    expect(sql.values).toEqual([scope.from, scope.to, 'search', 'GPTBot', 'ai_training']);
    expect(eventFilter(scope, 'before').values.slice(0, 2)).toEqual([scope.prevFrom, scope.prevTo]);
  });

  it('take a searched text literally', () => {
    const sql = listFilter(scope);
    expect(sql.values).toContain('%50\\%\\_off%');
  });
});

describe('a report over an empty table', () => {
  const scope = agentTrafficScopeOf(
    agentTrafficQuerySchema.parse({ from: new Date(NOW.getTime() - DAY).toISOString() }),
    NOW
  );

  it('has its every part, and a point for every hour', async () => {
    const overview = await overviewReport(scope);
    expect(overview.channels.now).toEqual({ search: 0, markdown: 0, mcp: 0, discovery: 0 });
    expect(overview.series.points).toHaveLength(bucketKeys(scope).length);
    expect(overview.tokens.now).toMatchObject({ pages: 0, saved: 0, reduction: null });
    expect(overview.health.now).toEqual({ total: 0, failed: 0, limited: 0, agents: 0 });

    const search = await searchReport(scope);
    expect(search.totals).toMatchObject({ questions: 0, answered: 0, avgResults: null });
    expect(search.apiCache).toEqual({ hit: 0, checked: 0 });

    const markdown = await markdownReport(scope);
    expect(markdown.tokens.series).toHaveLength(bucketKeys(scope).length);

    expect((await mcpReport(scope)).totals.requests).toBe(0);
    expect((await discoveryReport(scope)).files).toEqual([]);
    expect((await agentsReport(scope)).series).toEqual({ keys: [], points: expect.any(Array) });
    expect(await eventsExport(scope)).toEqual({ rows: [], total: 0, truncated: false });

    const live = await liveReport(scope, NOW);
    expect(live.series.points).toHaveLength(60);
    expect(live.lastHour).toBe(0);
  });

  it('reads only (every query a SELECT)', async () => {
    await overviewReport(scope);
    for (const [sql] of queryRaw.mock.calls as Array<[Prisma.Sql]>) {
      expect(sql.sql.trim()).toMatch(/^SELECT/i);
    }
  });
});
