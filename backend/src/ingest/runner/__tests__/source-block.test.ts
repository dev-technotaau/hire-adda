/**
 * Only the source's own refusal marks it blocked and, after 24 hours, pauses
 * it (rule L1); a board that blocks us blocks only itself (5 Nov 2026: seven
 * Workday employers' robots.txt had marked the whole Workday source blocked).
 */
import { BLOCKED_PAUSE_MS, sourceBlockAfterFailure } from '../source-block';

const now = new Date('2026-11-06T09:00:00.000Z');
const dayAgo = new Date(now.getTime() - BLOCKED_PAUSE_MS);
const hourAgo = new Date(now.getTime() - 60 * 60_000);

describe('sourceBlockAfterFailure', () => {
  it("doesn't mark the source when one of its boards blocks us", () => {
    expect(
      sourceBlockAfterFailure({ blocked: true, boardRun: true, blockedSince: null, now })
    ).toEqual({ mark: false, blockedSince: null, pause: false });
  });

  it("never pauses the source for a board's block, however long a mark has stood", () => {
    const block = sourceBlockAfterFailure({
      blocked: true,
      boardRun: true,
      blockedSince: dayAgo,
      now,
    });
    expect(block.mark).toBe(false);
    expect(block.pause).toBe(false);
  });

  it('marks the source blocked when the source itself refuses us', () => {
    expect(
      sourceBlockAfterFailure({ blocked: true, boardRun: false, blockedSince: null, now })
    ).toEqual({ mark: true, blockedSince: now, pause: false });
  });

  it('keeps the first time the source refused us', () => {
    const block = sourceBlockAfterFailure({
      blocked: true,
      boardRun: false,
      blockedSince: hourAgo,
      now,
    });
    expect(block).toEqual({ mark: true, blockedSince: hourAgo, pause: false });
  });

  it('pauses the source once it has refused us for 24 hours (rule L1)', () => {
    const block = sourceBlockAfterFailure({
      blocked: true,
      boardRun: false,
      blockedSince: dayAgo,
      now,
    });
    expect(block.pause).toBe(true);
  });

  it("leaves the mark as it was after a failure that isn't a refusal", () => {
    expect(
      sourceBlockAfterFailure({ blocked: false, boardRun: false, blockedSince: hourAgo, now })
    ).toEqual({ mark: false, blockedSince: hourAgo, pause: false });
  });
});
