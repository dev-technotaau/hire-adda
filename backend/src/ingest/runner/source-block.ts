/**
 * The source's "blocked" mark and rule L1 (blocked for 24 hours pauses the
 * source for a legal review), after a run its target refused (a 403, a
 * challenge page, robots.txt).
 *
 * Only the source's own refusal marks it: a run with no board (a single-feed
 * source, a discovery run). A board that blocks us, an employer's robots.txt or
 * a 403 on its own site, blocks only itself, through its own circuit and
 * failure count (execute.ts). Owner decision, 5 Nov 2026: seven Workday
 * employers' robots.txt had marked the whole Workday source blocked, red on the
 * Sources page, and 24 hours of that would have paused all 283 of its boards.
 */
export const BLOCKED_PAUSE_MS = 24 * 60 * 60_000;

export interface SourceBlock {
  /** This failure marks the source blocked */
  mark: boolean;
  /** When the source has been blocked since, after this failure */
  blockedSince: Date | null;
  /** Rule L1: blocked 24 hours or more, so the source is paused */
  pause: boolean;
}

export function sourceBlockAfterFailure(args: {
  /** The run was refused (FetchError.blocked) */
  blocked: boolean;
  /** The run read one board of the source */
  boardRun: boolean;
  /** The source's mark before this run */
  blockedSince: Date | null;
  now: Date;
}): SourceBlock {
  const mark = args.blocked && !args.boardRun;
  const blockedSince = mark ? (args.blockedSince ?? args.now) : args.blockedSince;
  const pause =
    mark &&
    blockedSince !== null &&
    args.now.getTime() - blockedSince.getTime() >= BLOCKED_PAUSE_MS;
  return { mark, blockedSince, pause };
}
