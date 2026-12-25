/** One tab of a report: only what the person may see, each card failing alone, the shared ones kept. */
const kept = new Map<string, string>();
const mockSet = jest.fn(async (key: string, value: string, ..._ttl: unknown[]) => {
  kept.set(key, value);
});
jest.mock('../../config/redis', () => ({
  redis: {
    get: async (key: string) => kept.get(key) ?? null,
    set: (...a: [string, string, string, number]) => mockSet(...a),
  },
}));
const mockWarn = jest.fn();
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { warn: (...a: unknown[]) => mockWarn(...a) },
}));

import type { Block } from '../blocks';
import { periodOf } from '../period';
import { runAll, runTab, type Part, type Report } from '../run';

const NOW = new Date('2026-12-24T06:00:00Z');
const MONTH = periodOf({ range: '30d' }, NOW);
type Who = { may: string[] };
const boss: Who = { may: ['money', 'people'] };

const tiles = (key: string, label: string): Block => ({
  kind: 'tiles',
  key,
  title: 'At a glance',
  tiles: [{ key: label, label, value: 1 }],
});
const table = (key: string, name: string): Block => ({
  kind: 'table',
  key,
  title: 'Checks',
  columns: [{ key: 'name', label: 'Check' }],
  rows: [{ name }],
});
const part = (key: string, load: Part<Who>['load'], more: Partial<Part<Who>> = {}): Part<Who> => ({
  key,
  title: `Card ${key}`,
  load,
  ...more,
});
const report = (parts: Array<Part<Who>>): Report<Who> => ({
  name: 'test',
  lane: 'staff',
  tabs: [
    { key: 'overview', label: 'Overview', parts },
    {
      key: 'money',
      label: 'Money',
      can: (c) => c.may.includes('money'),
      parts: [part('cash', async () => tiles('cash', 'Cash'))],
    },
  ],
});

beforeEach(() => {
  kept.clear();
  jest.clearAllMocks();
});

describe('the tabs', () => {
  const r = report([part('a', async () => tiles('a', 'One'))]);
  it('are those the person may open, the asked one or the first', async () => {
    expect((await runTab(r, boss, MONTH, 'money'))!.tab).toBe('money');
    const answer = (await runTab(r, { may: [] }, MONTH, 'money'))!;
    expect([answer.tab, answer.tabs.map((t) => t.key)]).toEqual(['overview', ['overview']]);
    expect((await runTab(r, boss, MONTH, 'nonsense'))!.tab).toBe('overview');
    expect(await runTab({ ...r, tabs: [r.tabs[1]] }, { may: [] }, MONTH)).toBeNull();
  });

  it('come with the days they are about', async () => {
    const { period } = (await runTab(r, boss, MONTH))!;
    expect(period).toMatchObject({
      firstDay: '2026-11-25',
      lastDay: '2026-12-24',
      by: 'day',
      before: { firstDay: '2026-10-26', lastDay: '2026-11-24' },
    });
    expect(period.buckets).toHaveLength(30);
  });

  it('all go into a file, or the one asked for', async () => {
    expect((await runAll(r, boss, MONTH)).map((t) => t.key)).toEqual(['overview', 'money']);
    expect((await runAll(r, boss, MONTH, 'money')).map((t) => t.key)).toEqual(['money']);
    // Never a tab the person can't open
    expect(await runAll(r, { may: [] }, MONTH, 'money')).toEqual([]);
  });
});

describe('the cards', () => {
  it('fail alone, by name, and the log hears of it once a minute', async () => {
    const r = report([
      part('good', async () => tiles('good', 'One')),
      part('bad', async () => Promise.reject(new Error('no such column'))),
    ]);
    for (let i = 0; i < 3; i += 1) {
      const { blocks } = (await runTab(r, boss, MONTH))!;
      expect(blocks.map((b) => [b.kind, b.key, b.title])).toEqual([
        ['tiles', 'good', 'At a glance'],
        ['failed', 'bad', 'Card bad'],
      ]);
    }
    expect(mockWarn).toHaveBeenCalledTimes(1);
    expect(mockWarn.mock.calls[0][0]).toContain('overview, bad');
  });

  it('aren’t worked out for someone who may not see them', async () => {
    const load = jest.fn(async () => tiles('people', 'People'));
    const r = report([part('people', load, { can: (c) => c.may.includes('people') })]);
    expect((await runTab(r, { may: [] }, MONTH))!.blocks).toEqual([]);
    expect(load).not.toHaveBeenCalled();
    expect((await runTab(r, boss, MONTH))!.blocks).toHaveLength(1);
  });

  it('may have nothing to say', async () => {
    const r = report([
      part('none', async () => null),
      part('two', async () => [tiles('x', 'X'), table('y', 'Y')]),
    ]);
    expect((await runTab(r, boss, MONTH))!.blocks.map((b) => b.key)).toEqual(['x', 'y']);
  });

  it('of one row or table are put together, in order', async () => {
    const r = report([
      part('one', async () => tiles('glance', 'Visits')),
      part('checks1', async () => table('checks', 'Company claims')),
      part('two', async () => tiles('glance', 'Payments')),
      part('checks2', async () => table('checks', 'Refunds')),
      // The same name for another kind of card is another card
      part('three', async () => table('glance', 'Something else')),
    ]);
    const { blocks } = (await runTab(r, boss, MONTH))!;
    expect(blocks.map((b) => `${b.kind} ${b.key}`)).toEqual([
      'tiles glance',
      'table checks',
      'table glance',
    ]);
    expect(blocks[0].kind === 'tiles' && blocks[0].tiles.map((t) => t.label)).toEqual([
      'Visits',
      'Payments',
    ]);
    expect(blocks[1].kind === 'table' && blocks[1].rows.map((x) => x.name)).toEqual([
      'Company claims',
      'Refunds',
    ]);
  });

  it('that everyone sees alike are kept, for these days; a person’s own never', async () => {
    const shared = jest.fn(async () => tiles('all', 'All'));
    const own = jest.fn(async () => tiles('own', 'Own'));
    const r = report([part('all', shared, { keep: 120 }), part('own', own)]);
    await runTab(r, boss, MONTH);
    await runTab(r, boss, MONTH);
    expect([shared.mock.calls.length, own.mock.calls.length]).toEqual([1, 2]);
    await runTab(r, boss, periodOf({ range: '7d' }, NOW));
    expect(shared).toHaveBeenCalledTimes(2);
    expect(mockSet.mock.calls.every(([, , ex, ttl]) => ex === 'EX' && ttl === 120)).toBe(true);
    expect([...kept.keys()].every((k) => k.startsWith('analytics:1:test:overview:all:'))).toBe(
      true
    );
  });

  it('are worked out a few at a time', async () => {
    let running = 0;
    let most = 0;
    const slow = async () => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((resolve) => setImmediate(resolve));
      running -= 1;
      return null;
    };
    await runTab(report(Array.from({ length: 20 }, (_, i) => part(`p${i}`, slow))), boss, MONTH);
    expect(most).toBe(6);
  });

  it('are given up on after ten seconds', async () => {
    jest.useFakeTimers();
    try {
      const answer = runTab(
        report([part('stuck', () => new Promise(() => undefined))]),
        boss,
        MONTH
      );
      await jest.advanceTimersByTimeAsync(10_000);
      expect((await answer)!.blocks).toEqual([
        { kind: 'failed', key: 'stuck', title: 'Card stuck' },
      ]);
    } finally {
      jest.useRealTimers();
    }
  });
});
