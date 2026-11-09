/**
 * Search results as a CV plan sells them (SEARCH_RESULT: CV Lite 500, CV Pro
 * 1500), for every place an employer is shown candidates from the CV
 * database: the search (candidate.service), recommendations and similar
 * candidates (9 Nov 2026: those two showed candidates without using any).
 *
 * Moved here unchanged from the search's own metering.
 */
import { redis } from '../config/redis';
import logger from '../config/logger';

/**
 * How long a candidate stays "already charged" against a searcher's
 * SEARCH_RESULT pool. Re-viewing within this window is free; once it lapses
 * (after inactivity) the dedup set expires and a fresh view re-bills. The
 * window is refreshed on every new charge, so an actively-searching
 * employer keeps their dedup history for the life of their plan. 60 days
 * comfortably covers monthly / quarterly plan periods.
 */
export const SEARCH_RESULT_DEDUP_TTL_SECONDS = 60 * 24 * 60 * 60;

/**
 * SEARCH_RESULT metering for a page of candidates. Plans sell a consumable
 * pool of viewable results; every NEW candidate served burns 1 unit, and new
 * candidates past what's left are dropped, so the pool can never be
 * over-spent. Candidates already charged (within the dedup window) are free
 * to see again. Searchers with `feature.search_unlimited`, or no
 * SEARCH_RESULT pool at all (admins, legacy accounts), are not metered.
 *
 * `userIdOf` gives each row's candidate user id; `note` the ledger note for
 * the number charged. Returns the rows to show.
 */
export async function meterCandidateResults<T>(
  searcherUserId: string,
  rows: T[],
  userIdOf: (row: T) => string | undefined,
  note: (charged: number) => string
): Promise<T[]> {
  let out = rows;
  try {
    const { getActiveEntitlementsForUser, consumeResource } = await import('./entitlement.service');
    const snap = await getActiveEntitlementsForUser(searcherUserId);
    if (!snap.features['feature.search_unlimited']) {
      const pool = snap.resources.SEARCH_RESULT;
      if (pool) {
        const remaining = Math.max(0, pool.totalRemaining);

        // Per-candidate dedup. The SEARCH_RESULT pool reflects the
        // UNIQUE candidates this searcher has accessed — NOT raw row
        // impressions. Re-viewing the same candidate across pages,
        // filter tweaks, refetches, or repeat searches must not
        // re-consume; without dedup the pool drains far faster than the
        // distinct candidates actually viewed (which reads as "the whole
        // result set got consumed"). Within a single forward-paginated
        // search every row is unique, so this still bills ~per page.
        const dedupKey = `search:charged:${searcherUserId}`;
        const pageIds = out.map(userIdOf).filter((id): id is string => Boolean(id));
        let alreadyCharged = new Set<string>();
        try {
          if (pageIds.length > 0) {
            // ioredis auto-pipelines these into a single round-trip.
            const flags = await Promise.all(pageIds.map((id) => redis.sismember(dedupKey, id)));
            alreadyCharged = new Set(pageIds.filter((_, i) => Number(flags[i]) === 1));
          }
        } catch {
          // Redis unavailable — degrade to "nothing pre-charged" so the
          // page is billed as before rather than served free.
          alreadyCharged = new Set();
        }

        // Walk the page in order: already-charged rows are free to
        // re-view; each NEW candidate spends 1 unit until the pool budget
        // runs out; new candidates past the budget are dropped so the
        // pool can never be over-spent (replaces the old blanket page
        // truncation, while still letting paid-for rows stay visible).
        let budget = remaining;
        const toCharge: string[] = [];
        const kept: T[] = [];
        for (const row of out) {
          const cid = userIdOf(row);
          if (cid && alreadyCharged.has(cid)) {
            kept.push(row);
            continue;
          }
          if (budget > 0) {
            kept.push(row);
            budget -= 1;
            if (cid) toCharge.push(cid);
          }
          // else: new candidate but pool exhausted — drop from this page
        }
        out = kept;

        if (toCharge.length > 0) {
          try {
            await consumeResource({
              userId: searcherUserId,
              unit: 'SEARCH_RESULT',
              amount: toCharge.length,
              refType: 'SEARCH',
              notes: note(toCharge.length),
            });
            // Mark as charged only AFTER a successful consume, so a lost
            // race doesn't hand out free future views. Best-effort — a
            // missed marker just risks re-charging that candidate later.
            try {
              await redis.sadd(dedupKey, ...toCharge);
              await redis.expire(dedupKey, SEARCH_RESULT_DEDUP_TTL_SECONDS);
            } catch {
              /* dedup marker is best-effort */
            }
          } catch (err) {
            // Results already assembled — a lost race here under-counts
            // one page rather than failing the search.
            logger.warn('SEARCH_RESULT consumption failed', {
              searcherUserId,
              count: toCharge.length,
              err: err instanceof Error ? err.message : err,
            });
          }
        }
      }
    }
  } catch (err) {
    logger.warn('SEARCH_RESULT metering skipped — snapshot read failed', {
      searcherUserId,
      err: err instanceof Error ? err.message : err,
    });
  }
  return out;
}
