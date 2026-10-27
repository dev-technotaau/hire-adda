/**
 * Internal/admin route prefixes where marketing + analytics trackers (Meta
 * Pixel, GA, GTM) must NOT load. These are authenticated staff surfaces — firing
 * a marketing pixel there is pointless, pollutes conversion analytics, tracks
 * admin activity, and (when an ad-blocker closes the request) spams the console
 * with ERR_CONNECTION_CLOSED. User-facing dashboards (employer/candidate/vendor)
 * are intentionally NOT excluded — conversions happen there.
 */
const NO_TRACK_PREFIXES = ['/super-admin', '/admin'];

/**
 * Pages whose address carries an access token: the help desk's emailed ticket
 * and feedback links (`/support/ticket/TKT-…?t=…`, `/support/feedback?…&t=…`).
 * No tracker of any kind may load there, because third-party scripts record
 * the full page URL. `components/analytics/TrackerGate.tsx` keeps every
 * tracker off these pages; reach them with a full page load (a plain <a>),
 * never client-side navigation, so scripts loaded earlier can't see them.
 */
const TOKEN_LINK_PREFIXES = ['/support'];

const matches = (prefixes: string[], pathname: string) =>
  prefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`));

export function isTokenLinkPath(pathname: string | null | undefined): boolean {
  return !!pathname && matches(TOKEN_LINK_PREFIXES, pathname);
}

export function isNoTrackPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return matches(NO_TRACK_PREFIXES, pathname) || isTokenLinkPath(pathname);
}
