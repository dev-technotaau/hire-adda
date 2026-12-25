/**
 * What someone signed out was doing, carried through signing in (22 Dec 2026).
 *
 * A button that needs an account (apply, save, follow, save a search) sends a
 * visitor to sign in with `?redirect=<where to come back to>`, and that
 * address says what to finish (`?action=apply`). The address must be a page
 * that finishes it (hooks/use-action-trigger): Apply and Save came back to the
 * public job page, which did nothing with it, so people signed in and landed
 * where they had started.
 */

/** What to finish after signing in: the `?action=` the page it comes back to reads */
export type AuthIntent =
  | 'apply'
  | 'save'
  | 'contact'
  | 'fetch_more'
  | 'follow'
  | 'save_search'
  | 'create_alert';

/** Only a base for reading a path; never shown or fetched */
const BASE = 'https://hireadda.invalid';

/**
 * `address` (a path on this site, with its own query) with what to finish
 * there: "/candidate/jobs/1" → "/candidate/jobs/1?action=apply". `target`
 * says which of the page's buttons it was, where the page has several (a
 * company to follow): only that one carries on.
 */
export function continueAddress(address: string, intent: AuthIntent, target?: string): string {
  const url = new URL(address, BASE);
  url.searchParams.set('action', intent);
  if (target) url.searchParams.set('for', target);
  else url.searchParams.delete('for');
  return `${url.pathname}${url.search}${url.hash}`;
}
