/**
 * Whether a landing page is worth a search engine's time. Shared by the pages'
 * robots tag and the sitemap, so a page is never listed and refused at once.
 */

/** Fewer results than this is a thin page: one job is enough (owner decision, 4 Nov 2026). */
const MIN_RESULTS = 1;
/** A page holding this share of everything is the main list again, under another name. */
const NEARLY_EVERYTHING = 0.9;
/** Below this many in all, a small site's filtered page could look like "nearly everything". */
const MIN_TOTAL_TO_COMPARE = 50;

/**
 * False for a thin page and for one that lists almost everything. A count that
 * couldn't be read never takes a page out of the index.
 */
export function landingWorthIndexing(count: number | null, total: number | null): boolean {
  if (count === null) return true;
  if (count < MIN_RESULTS) return false;
  return !(total !== null && total >= MIN_TOTAL_TO_COMPARE && count >= total * NEARLY_EVERYTHING);
}
