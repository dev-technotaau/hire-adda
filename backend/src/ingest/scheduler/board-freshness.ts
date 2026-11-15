import type { JobSourceBoard } from '@prisma/client';

/**
 * How often a source's boards are read, for the SourceSilent alert
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Each board runs on its own clock: its cadence (the board's own, else the
 * source's fetch interval), pushed out to a week while it rests under the
 * no-India rule (quiet-board.ts). Judging a source with boards by its fetch
 * interval alone made one whose boards all rest "silent" for good: BambooHR on
 * 13 Nov 2026, whose 3 boards are read weekly against a 60-minute interval.
 * Its last success was also the source's own timestamp, which the daily expiry
 * and removal runs move as well, so it said nothing about the boards' reads.
 */

/** The minutes between a board's scheduled runs (the dispatcher's rule). */
export function boardCadenceMinutes(
  board: Pick<JobSourceBoard, 'cadenceMinutes'>,
  intervalMinutes: number | null | undefined
): number {
  return Math.max(30, board.cadenceMinutes ?? intervalMinutes ?? 60);
}

export type BoardTiming = Pick<
  JobSourceBoard,
  'cadenceMinutes' | 'lastSuccessAt' | 'nextRunAt' | 'consecutiveFailures' | 'pausedUntil'
>;

export interface SourceFreshness {
  /** The latest successful read of any of its boards (null: none yet) */
  lastSuccessAt: Date | null;
  /** The shortest gap planned between reads of a healthy board, in minutes */
  cadenceMinutes: number;
}

/**
 * A source with boards as the SourceSilent alert should see it: its boards'
 * latest successful read, and the shortest gap the scheduler plans between
 * reads of a healthy board (one whose last run succeeded): its cadence, or
 * the week it rests. Boards paused by staff don't count. With no healthy
 * board (every one failing), the boards' plain cadence, so an outage of the
 * whole source still alerts after 3 of them.
 */
export function boardSourceFreshness(
  boards: readonly BoardTiming[],
  intervalMinutes: number | null | undefined,
  now: Date
): SourceFreshness {
  const counted = boards.filter((b) => !b.pausedUntil || b.pausedUntil <= now);
  let lastSuccessAt: Date | null = null;
  const planned: number[] = [];
  for (const b of counted) {
    if (!b.lastSuccessAt) continue;
    if (!lastSuccessAt || b.lastSuccessAt > lastSuccessAt) lastSuccessAt = b.lastSuccessAt;
    if (b.consecutiveFailures > 0) continue;
    // A rest sets the next run well past the cadence right after a success;
    // an ordinary run sets it at dispatch, so it falls inside the cadence.
    const rest = b.nextRunAt ? (b.nextRunAt.getTime() - b.lastSuccessAt.getTime()) / 60_000 : 0;
    planned.push(Math.max(boardCadenceMinutes(b, intervalMinutes), rest));
  }
  const pool = planned.length
    ? planned
    : counted.map((b) => boardCadenceMinutes(b, intervalMinutes));
  const cadenceMinutes = pool.length
    ? Math.min(...pool)
    : boardCadenceMinutes({ cadenceMinutes: null }, intervalMinutes);
  return { lastSuccessAt, cadenceMinutes: Math.round(cadenceMinutes) };
}
