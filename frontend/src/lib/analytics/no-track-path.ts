/**
 * Internal/admin route prefixes where marketing + analytics trackers (Meta
 * Pixel, GA, GTM) must NOT load. These are authenticated staff surfaces — firing
 * a marketing pixel there is pointless, pollutes conversion analytics, tracks
 * admin activity, and (when an ad-blocker closes the request) spams the console
 * with ERR_CONNECTION_CLOSED. `/portal` is the staff sign-in page. User-facing
 * dashboards (employer/candidate/vendor) are intentionally NOT excluded —
 * conversions happen there.
 */
const NO_TRACK_PREFIXES = ['/super-admin', '/admin', '/portal'];

/**
 * Pages whose address carries an access token or an email address: the help
 * desk's emailed ticket and feedback links (`/support/ticket/TKT-…?t=…`,
 * `/support/feedback?…&t=…`), password reset and email verification links
 * (`?token=`, `?email=`), and the emailed company-claim, employer notice,
 * opt-out and employment-verification links (the token in the path).
 * No third-party tracker may load there, because third-party scripts record
 * the full page URL; `components/analytics/TrackerGate.tsx` keeps them off,
 * and lib/analytics/track.ts sends them nothing while one is open. Reach
 * them with a full page load (a plain <a>), never client-side navigation, so
 * scripts loaded earlier can't see them. Hire Adda's own tracking still
 * counts them, with the token taken out of the path.
 */
const TOKEN_LINK_PREFIXES = [
  '/support',
  '/auth/reset-password',
  '/auth/verify-email',
  '/auth/forgot-password',
  '/company-claim/info',
  '/company-claim/onboard',
  '/employers/notice',
  '/employers/opt-out/confirm',
  '/verify-employment',
];

const matches = (prefixes: string[], pathname: string) =>
  prefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`));

export function isTokenLinkPath(pathname: string | null | undefined): boolean {
  return !!pathname && matches(TOKEN_LINK_PREFIXES, pathname);
}

export function isNoTrackPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return matches(NO_TRACK_PREFIXES, pathname) || isTokenLinkPath(pathname);
}

/**
 * This page load is the visitor analytics' heatmap preview: the console at
 * /super-admin/conversions frames the live page (`?ha_heatmap=1`) to draw its
 * clicks over it. Nothing is counted there, by Hire Adda or any tag.
 */
export function isHeatmapPreview(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return (
      window.self !== window.top &&
      new URLSearchParams(window.location.search).get('ha_heatmap') === '1'
    );
  } catch {
    return false;
  }
}
