/**
 * A page's indexing rules, merged as search engines read them: its robots
 * meta tags and its X-Robots-Tag headers together, the most restrictive rule
 * winning. Pages as Markdown carry them on (lib/agent/markdown-page.ts).
 * Until 8 Dec 2026 they didn't: a page kept out of search engines in its HTML
 * (a job whose source doesn't allow indexing, a thin landing page, a sign-in
 * page) went out as Markdown with only next.config.ts's site-wide
 * `X-Robots-Tag: index, follow`.
 *
 * A rule for one crawler ("googlebot: noindex") is read as a rule for every
 * crawler: the Markdown copy is then stricter than the page, never looser.
 */

/** Rules with a value after the colon (`max-snippet:-1`), which isn't a crawler's name */
const VALUED = new Set([
  'max-snippet',
  'max-image-preview',
  'max-video-preview',
  'unavailable_after',
]);

/** Rules kept as they are, in this order */
const FLAGS = [
  'noarchive',
  'nocache',
  'nosnippet',
  'noimageindex',
  'notranslate',
  'indexifembedded',
] as const;

/** max-image-preview's values, the most restrictive first */
const IMAGE_PREVIEW = ['none', 'standard', 'large'] as const;

/**
 * Rules this file doesn't know (e.g. "noai") are passed on as they are, this
 * many at most. Every piece is read, so a "noindex" is never lost behind them.
 */
const MAX_OTHER = 16;
const OTHER_RULE = /^[a-z][a-z0-9_-]{0,40}$/;

export interface RobotsRules {
  /** The rules as one X-Robots-Tag value, or null when the page has none */
  header: string | null;
  noindex: boolean;
  nofollow: boolean;
}

/** The tighter of two limits, -1 meaning no limit */
function tighter(a: number | null, b: number): number {
  if (a === null || a === -1) return b;
  if (b === -1) return a;
  return Math.min(a, b);
}

/**
 * The rules in `values` (meta tag contents and header values, each a
 * comma-separated list) as one set: noindex over index, nofollow over follow,
 * "none" as both, nosnippet over max-snippet, the smallest limits and the
 * earliest unavailable_after.
 */
export function mergeRobots(values: ReadonlyArray<string | null | undefined>): RobotsRules {
  let index = false;
  let noindex = false;
  let follow = false;
  let nofollow = false;
  const flags = new Set<string>();
  const other = new Set<string>();
  let snippet: number | null = null;
  let video: number | null = null;
  let image: number | null = null;
  let unavailable: number | null = null;

  const pieces = values.flatMap((value) => (value ?? '').split(','));
  for (const piece of pieces) {
    let rule = piece.trim();
    // A crawler's name before the rule: the rule, for every crawler
    const named = /^([a-z][a-z0-9_-]*)\s*:\s*(.*)$/i.exec(rule);
    if (named && !VALUED.has(named[1].toLowerCase())) rule = named[2].trim();
    if (!rule) continue;

    const valued = /^([a-z_-]+)\s*:\s*(.+)$/i.exec(rule);
    if (valued) {
      const name = valued[1].toLowerCase();
      const value = valued[2].trim();
      if (name === 'max-snippet' || name === 'max-video-preview') {
        const n = Number(value);
        if (Number.isInteger(n) && n >= -1) {
          if (name === 'max-snippet') snippet = tighter(snippet, n);
          else video = tighter(video, n);
        }
      } else if (name === 'max-image-preview') {
        const i = IMAGE_PREVIEW.indexOf(value.toLowerCase() as (typeof IMAGE_PREVIEW)[number]);
        if (i >= 0) image = image === null ? i : Math.min(image, i);
      } else if (name === 'unavailable_after') {
        const at = Date.parse(value);
        if (Number.isFinite(at) && (unavailable === null || at < unavailable)) unavailable = at;
      }
      continue;
    }

    const word = rule.toLowerCase();
    if (word === 'none') {
      noindex = true;
      nofollow = true;
    } else if (word === 'all') {
      index = true;
      follow = true;
    } else if (word === 'noindex') noindex = true;
    else if (word === 'index') index = true;
    else if (word === 'nofollow') nofollow = true;
    else if (word === 'follow') follow = true;
    else if ((FLAGS as readonly string[]).includes(word)) flags.add(word);
    else if (other.size < MAX_OTHER && OTHER_RULE.test(word)) other.add(word);
  }

  const rules: string[] = [];
  if (noindex) rules.push('noindex');
  else if (index) rules.push('index');
  if (nofollow) rules.push('nofollow');
  else if (follow) rules.push('follow');
  for (const flag of FLAGS) if (flags.has(flag)) rules.push(flag);
  if (snippet !== null && !flags.has('nosnippet')) rules.push(`max-snippet:${snippet}`);
  if (image !== null) rules.push(`max-image-preview:${IMAGE_PREVIEW[image]}`);
  if (video !== null) rules.push(`max-video-preview:${video}`);
  // Written as an ISO date, never the page's own text: only checked values reach the header
  if (unavailable !== null) rules.push(`unavailable_after: ${new Date(unavailable).toISOString()}`);
  rules.push(...[...other].sort());

  return { header: rules.length > 0 ? rules.join(', ') : null, noindex, nofollow };
}
