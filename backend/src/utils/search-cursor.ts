/**
 * Deep-page cursors for search (`search_after`).
 *
 * OpenSearch serves `from + size` only up to `max_result_window` (10,000).
 * Past that, a page starts after the sort values of the previous page's last
 * hit; those values travel to the client as an opaque, URL-safe string.
 */

export function encodeSearchCursor(sortValues: unknown[]): string {
  return Buffer.from(JSON.stringify(sortValues)).toString('base64url');
}

/** The sort values in a cursor, or undefined for anything that isn't one of ours. */
export function decodeSearchCursor(cursor: string): Array<string | number> | undefined {
  try {
    const value: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (
      Array.isArray(value) &&
      value.length > 0 &&
      value.length <= 4 &&
      value.every((v) => typeof v === 'string' || typeof v === 'number')
    ) {
      return value as Array<string | number>;
    }
  } catch {
    // fall through
  }
  return undefined;
}
