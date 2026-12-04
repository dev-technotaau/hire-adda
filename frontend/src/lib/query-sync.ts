/**
 * Filters kept in the page's address (3 Dec 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The job and company listings and the employer's candidate search keep their
 * filters in the address with router.replace, so Back and shared links bring
 * a search back. They used to compare the new query with the address as
 * text. The same filters in another order (after Back, or in a link made
 * elsewhere), or an address with utm_*, gclid or fbclid in it, then made them
 * replace the address for nothing, and router.replace loads the page's data
 * from the server again. Sentry, 1 Dec 2026 (HIRE-ADDA-WEB-12): such a load,
 * just after Back, was cut off by a dropped connection, and the visitor got
 * an error screen in place of a page Next already had.
 */

/** A page's own part of a query, the same whatever order its keys come in */
function ownPart(sp: URLSearchParams, isOwn: (key: string) => boolean): string {
  const pairs: string[] = [];
  sp.forEach((value, key) => {
    if (isOwn(key)) pairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
  });
  return pairs.sort().join('&');
}

/**
 * The query to put in the address for a page's own parameters `next`, or
 * null when the address says the same already, in any order. What isn't the
 * page's own (utm_*, gclid, fbclid, a share link's) stays as it is.
 */
export function queryToReplace(
  next: URLSearchParams,
  current: URLSearchParams | null | undefined,
  isOwn: (key: string) => boolean,
): string | null {
  const now = new URLSearchParams(current?.toString() ?? '');
  if (ownPart(next, isOwn) === ownPart(now, isOwn)) return null;

  const query = new URLSearchParams();
  next.forEach((value, key) => {
    if (isOwn(key)) query.append(key, value);
  });
  now.forEach((value, key) => {
    if (!isOwn(key)) query.append(key, value);
  });
  return query.toString();
}
