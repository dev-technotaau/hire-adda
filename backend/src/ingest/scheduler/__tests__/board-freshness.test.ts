/**
 * A source with boards as the SourceSilent alert sees it
 * (ingest/scheduler/board-freshness.ts): its boards' latest read, and the
 * shortest gap planned for a healthy board, a week for a resting one.
 */
import { boardCadenceMinutes, boardSourceFreshness, type BoardTiming } from '../board-freshness';

const NOW = new Date('2026-11-13T09:00:00Z');
const H = 3_600_000;
const WEEK_MIN = 7 * 24 * 60;
const at = (hoursAgo: number) => new Date(NOW.getTime() - hoursAgo * H);
const board = (b: Partial<BoardTiming>): BoardTiming => ({
  cadenceMinutes: null,
  lastSuccessAt: null,
  nextRunAt: null,
  consecutiveFailures: 0,
  pausedUntil: null,
  ...b,
});
/** A board that rests a week after its success `hoursAgo` (quiet-board.ts). */
const resting = (hoursAgo: number) =>
  board({
    lastSuccessAt: at(hoursAgo),
    nextRunAt: new Date(at(hoursAgo).getTime() + 7 * 24 * H),
  });

describe('boardCadenceMinutes', () => {
  it("is the board's own cadence, else the source's interval, at least 30 minutes", () => {
    expect(boardCadenceMinutes({ cadenceMinutes: 120 }, 60)).toBe(120);
    expect(boardCadenceMinutes({ cadenceMinutes: null }, 1440)).toBe(1440);
    expect(boardCadenceMinutes({ cadenceMinutes: null }, null)).toBe(60);
    expect(boardCadenceMinutes({ cadenceMinutes: 5 }, 60)).toBe(30);
  });
});

describe('boardSourceFreshness', () => {
  it('reads weekly when every board rests (BambooHR, 13 Nov 2026)', () => {
    expect(boardSourceFreshness([resting(23), resting(24), resting(30)], 60, NOW)).toEqual({
      lastSuccessAt: at(23),
      cadenceMinutes: WEEK_MIN,
    });
  });

  it('takes the shortest planned gap: one hourly board among resting ones', () => {
    const hourly = board({
      lastSuccessAt: at(0.5),
      nextRunAt: new Date(at(0.5).getTime() + 0.4 * H),
    });
    expect(boardSourceFreshness([resting(10), hourly], 60, NOW)).toEqual({
      lastSuccessAt: at(0.5),
      cadenceMinutes: 60,
    });
  });

  it('leaves a failing board out of the cadence, not out of the latest read', () => {
    const failing = board({ lastSuccessAt: at(2), consecutiveFailures: 3, nextRunAt: at(-1) });
    expect(boardSourceFreshness([resting(30), failing], 60, NOW)).toEqual({
      lastSuccessAt: at(2),
      cadenceMinutes: WEEK_MIN,
    });
  });

  it('falls back to the plain cadence when every board fails, so an outage alerts', () => {
    const daily = board({ lastSuccessAt: at(50), consecutiveFailures: 4, cadenceMinutes: 1440 });
    const hourly = board({ lastSuccessAt: at(70), consecutiveFailures: 9 });
    expect(boardSourceFreshness([daily, hourly], 60, NOW)).toEqual({
      lastSuccessAt: at(50),
      cadenceMinutes: 60,
    });
  });

  it('skips a board paused by staff until its pause ends', () => {
    const paused = board({ lastSuccessAt: at(1), pausedUntil: at(-24) });
    const ended = board({ lastSuccessAt: at(3), pausedUntil: at(1), cadenceMinutes: 120 });
    expect(boardSourceFreshness([paused, ended], 60, NOW)).toEqual({
      lastSuccessAt: at(3),
      cadenceMinutes: 120,
    });
  });

  it("keeps the cadence when a run by hand came after the board's next run time", () => {
    const manual = board({ lastSuccessAt: at(1), nextRunAt: at(5), cadenceMinutes: 1440 });
    expect(boardSourceFreshness([manual], 60, NOW).cadenceMinutes).toBe(1440);
  });

  it('has no last read, and the interval as cadence, before any board is read', () => {
    expect(boardSourceFreshness([], 60, NOW)).toEqual({ lastSuccessAt: null, cadenceMinutes: 60 });
    expect(boardSourceFreshness([board({})], 1440, NOW)).toEqual({
      lastSuccessAt: null,
      cadenceMinutes: 1440,
    });
  });
});
