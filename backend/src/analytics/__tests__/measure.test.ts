/** Counting over a period and the one before it, and what isn't on record that far back. */
const mockAsk = jest.fn();
jest.mock('../../config/prisma', () => {
  const prisma = { $queryRaw: (...a: unknown[]) => mockAsk(...a) };
  return { __esModule: true, prisma, default: prisma };
});

import { Prisma } from '@prisma/client';
import { inEither, measure, nowAndBefore, sumNowAndBefore, sumOf } from '../measure';
import { periodOf } from '../period';
import * as records from '../records';

const NOW = new Date('2026-12-24T06:00:00Z');
const week = periodOf({ range: '7d' }, NOW);
const alone = periodOf({ range: '7d', compare: 'none' }, NOW);
const ROWS = Prisma.sql`SELECT 1`;
const EARLY = new Date('2026-01-01T00:00:00Z');
const text = (sql: Prisma.Sql) => sql.strings.join('?');
/** The query `measure` sent */
const sent = () => {
  const [strings, ...values] = mockAsk.mock.calls[0] as [TemplateStringsArray, ...Prisma.Sql[]];
  return Prisma.sql(strings, ...values);
};

beforeEach(() => {
  mockAsk.mockReset().mockResolvedValue([
    { kind: 'sent', span: 'now', start: null, total: 5 },
    { kind: 'sent', span: 'now', start: '2026-12-18', total: 2 },
    { kind: 'sent', span: 'now', start: '2026-12-24', total: 3 },
    { kind: 'sent', span: 'before', start: null, total: 4 },
    // Already moved under the day it is compared with
    { kind: 'sent', span: 'before', start: '2026-12-20', total: 4 },
  ]);
});

describe('measure', () => {
  it('gives each day of the period its number, and 0 where nothing happened', async () => {
    const { sent: s, seen } = await measure(['sent', 'seen'] as const, ROWS, week);
    expect(s).toEqual({
      now: 5,
      before: 4,
      points: [2, 0, 0, 0, 0, 0, 3],
      beforePoints: [0, 0, 4, 0, 0, 0, 0],
    });
    expect(seen).toEqual({
      now: 0,
      before: 0,
      points: Array(7).fill(0),
      beforePoints: Array(7).fill(0),
    });
  });

  it('counts people once in the period, not once a day added up', async () => {
    await measure(['sent'] as const, ROWS, week, { distinct: true });
    expect(text(sent())).toContain('COUNT(DISTINCT s."id")');
    expect(text(sent())).toContain('GROUPING SETS');
  });

  it('compares with nothing when nothing is asked, or the records begin later', async () => {
    const before = async (p: typeof week, recordsSince?: Date | null) =>
      (await measure(['sent'] as const, ROWS, p, { recordsSince })).sent;
    expect(await before(alone)).toMatchObject({ now: 5, before: null, beforePoints: null });
    expect(await before(week, EARLY)).toMatchObject({ before: 4 });
    expect(await before(week, new Date('2026-12-15T00:00:00Z'))).toMatchObject({ before: null });
    // Nothing on record at all
    expect(await before(week, null)).toMatchObject({ before: null, beforePoints: null });
  });

  it('takes the beginning of the records for each kind on its own', async () => {
    const s = await measure(['sent', 'seen', 'other'] as const, ROWS, week, {
      recordsSince: { sent: EARLY, seen: null },
    });
    expect([s.sent.before, s.seen.before, s.other.before]).toEqual([4, null, 0]);
  });
});

describe('sumOf', () => {
  const part = (now: number, before: number | null) => ({
    now,
    before,
    points: [now, 0],
    beforePoints: before === null ? null : [0, before],
  });
  it('adds series up, and compares only what is on record for all of them', () => {
    expect(sumOf(part(2, 1), part(3, 4))).toEqual({
      now: 5,
      before: 5,
      points: [5, 0],
      beforePoints: [0, 5],
    });
    expect(sumOf(part(2, 1), part(3, null))).toMatchObject({
      now: 5,
      before: null,
      beforePoints: null,
    });
  });
});

describe('the pieces of a query', () => {
  const at = Prisma.sql`x."at"`;
  it('say null, not 0, for a period that isn’t compared', () => {
    expect(text(nowAndBefore(at, alone))).toContain('NULL::int');
    expect(text(nowAndBefore(at, week))).not.toContain('NULL');
    expect(text(sumNowAndBefore(at, alone, Prisma.sql`x."n"`))).toContain('NULL::float8');
  });
  it('reach over both periods, or the one there is', () => {
    expect(inEither(at, week).values).toEqual([
      week.from,
      week.to,
      week.before!.from,
      week.before!.to,
    ]);
    expect(inEither(at, alone).values).toEqual([alone.from, alone.to]);
  });
});

describe('when the records begin', () => {
  /** The module as a pod has it just after its start: nothing held yet */
  const load = (): typeof records => {
    let fresh!: typeof records;
    jest.isolateModules(() => {
      fresh = jest.requireActual('../records');
    });
    return fresh;
  };

  it('is asked once, not for every card', async () => {
    mockAsk.mockResolvedValue([
      { visits: EARLY, searches: null, events: EARLY, leads: EARLY, agents: null },
    ]);
    const { recordsBegan, recordsOf } = load();
    expect(await recordsBegan('visits')).toEqual(EARLY);
    expect(await recordsOf({ found: 'searches', went: 'leads' })).toEqual({
      found: null,
      went: EARLY,
    });
    expect(mockAsk).toHaveBeenCalledTimes(1);
  });

  it('is asked again after a failure', async () => {
    const { recordsBegan } = load();
    mockAsk.mockRejectedValueOnce(new Error('gone'));
    await expect(recordsBegan('visits')).rejects.toThrow('gone');
    mockAsk.mockResolvedValue([{ visits: EARLY }]);
    expect(await recordsBegan('visits')).toEqual(EARLY);
  });

  it('leaves out the period before where it isn’t whole on record', async () => {
    mockAsk.mockResolvedValue([{ visits: new Date('2026-12-15T00:00:00Z'), leads: EARLY }]);
    const { onRecord } = load();
    expect((await onRecord(week, 'visits')).before).toBeNull();
    expect((await onRecord(week, 'leads')).before).toEqual(week.before);
    // Openings of a profile were mostly lost before 25 Dec 2026
    expect((await onRecord(week, 'profileViews')).before).toBeNull();
    expect((await onRecord(alone, 'leads')).before).toBeNull();
  });
});
