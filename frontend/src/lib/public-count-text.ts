/**
 * The site's public counts (`GET /public/stats`): what they are, how an answer
 * is read and how the pages print them. The homepage's hero and impact band
 * and About's numbers all print them through here. Server pages fetch them
 * (lib/public-counts.ts) and browser components may read them too, so this
 * imports nothing server-only.
 *
 * A count that can't be read is unknown and prints as a dash, never as 0: a
 * page's HTML is what search engines and AI agents read (pages as Markdown,
 * lib/agent), and About's said "0+ Active Jobs" there until 8 Dec 2026.
 */

export interface PublicCounts {
  /** Live jobs: native ones, and external ones whose source allows landing counts */
  activeJobs?: number;
  /** Every company the directory lists, unclaimed ones included */
  companies?: number;
  /** Cities and towns with open jobs */
  cities?: number;
  /** Job roles with open jobs */
  roles?: number;
}

export const PUBLIC_COUNT_FIELDS = ['activeJobs', 'companies', 'cities', 'roles'] as const;

/**
 * The counts in an answer's `data`, as whole numbers of 0 or more. A count
 * that's missing or isn't a number is left out (unknown, never 0). Null when
 * none can be read.
 */
export function readPublicCounts(data: unknown): PublicCounts | null {
  if (!data || typeof data !== 'object') return null;
  const counts: PublicCounts = {};
  for (const field of PUBLIC_COUNT_FIELDS) {
    const n = (data as Record<string, unknown>)[field];
    if (typeof n === 'number' && Number.isFinite(n) && n >= 0) counts[field] = Math.floor(n);
  }
  return Object.keys(counts).length > 0 ? counts : null;
}

/** What a count that couldn't be read prints as */
export const UNKNOWN_COUNT = '—';

/**
 * A count as the pages print it: "12k+", "9.9k+", "850+", or "0". Rounded
 * down, because "+" says "at least": 12,600 is "12k+", not "13k+" (the
 * pages' own copies rounded to the nearest, and so overstated). Unknown
 * (missing, negative or not a number): a dash.
 */
export function publicCountText(n: number | null | undefined): string {
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return UNKNOWN_COUNT;
  const whole = Math.floor(n);
  if (whole >= 10_000) return `${Math.floor(whole / 1000)}k+`;
  if (whole >= 1000) return `${Math.floor(whole / 100) / 10}k+`;
  if (whole > 0) return `${whole}+`;
  return '0';
}
