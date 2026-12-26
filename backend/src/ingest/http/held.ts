/**
 * A request the engine itself held back (26 Dec 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The engine is stopped, a daily limit is reached, or its proxy can't be used:
 * nothing left, so nothing was learned about the site. It is an error, not a
 * request's outcome, so it ends the work in progress instead of being read as
 * "this page failed" on the next thousand pages: a board's run ends CANCELLED
 * (never FAILED), and a website, a name, a link or a logo being checked stays
 * as it was, due another time. Whoever catches errors to carry on must let
 * this one through (`isHeld`).
 */

export type HeldReason =
  /** The engine is stopped, paused, or switched off in code */
  | 'stopped'
  | 'paused'
  | 'off'
  /** The crawler's proxy isn't set up, or can't be reached */
  | 'proxy'
  /** The day's new websites, or its missing pages, are used up */
  | 'new_websites'
  | 'missing_pages'
  /** What was asked can't be written down any more */
  | 'log';

export class CrawlHeldError extends Error {
  constructor(
    readonly reason: HeldReason,
    message: string
  ) {
    super(message);
    this.name = 'CrawlHeldError';
  }
}

export function isHeld(err: unknown): err is CrawlHeldError {
  return err instanceof CrawlHeldError;
}

/** Held back until tomorrow (IST), rather than until the engine or its proxy is back. */
export function heldForToday(err: CrawlHeldError): boolean {
  return err.reason === 'new_websites' || err.reason === 'missing_pages';
}
