/**
 * Board keys, checked before a board is filed
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A board key is what an ATS's public API takes: a Lever site, a Greenhouse
 * token, `{tenant}|{wdN}|{site}` for Workday, `{pod host}|{site}` for Oracle,
 * a careers site's domain. One read off a careers page can carry leftovers of
 * the page itself: an HTML entity the scanner didn't decode (`CX_1001&` from
 * `CX_1001&#x2F;job…`, `Grubhub_Careers&quot;,`), a script's template
 * (`${CONFIG.company}`), or a part the link didn't have (`host|` for an Oracle
 * link with no site). Oracle still answers for `CX_1001&`, but the job links
 * built from it don't open, and a second board for the same site fights the
 * right one over the same jobs: every run of either is held, and the stale
 * fuse hides the jobs (JPMorgan, 3–4 Nov 2026). So no such key is filed
 * (discovery, the census, admin's Add board, employer connect), and
 * `repairBoardKey` reads the key a malformed one was meant to be
 * (discovery/repair-board-keys).
 */

/**
 * What no board key has: markup and its entities, quotes, a script's template,
 * a URL's query or fragment, separators, spaces, an undecoded escape.
 */
const JUNK = /[&"'<>\\`{}$;,?#\s]|%[0-9a-f]{2}/i;

/** Why a board key can't be used (in words for a person), or null when it can. */
export function boardKeyProblem(key: string): string | null {
  if (!key.trim()) return 'it is empty';
  const junk = key.match(JUNK)?.[0];
  if (junk) return /\s/.test(junk) ? 'it has a space in it' : `it has ${junk} in it`;
  // Workday's and Oracle's keys have parts; each one names something.
  if (key.split('|').some((part) => !part)) return 'a part of it is empty';
  return null;
}

/**
 * The key a malformed one was meant to be: what comes before its first
 * leftover, when that is a usable key (`jpmc.fa.oraclecloud.com|CX_1001&` →
 * `jpmc.fa.oraclecloud.com|CX_1001`). Null when nothing usable is left
 * (`${CONFIG.company}`), when a part is missing (`repsol|wd3|`), and for a
 * key that is fine as it is.
 */
export function repairBoardKey(key: string): string | null {
  const cut = key.split(JUNK)[0] ?? '';
  return cut !== key && !boardKeyProblem(cut) ? cut : null;
}
