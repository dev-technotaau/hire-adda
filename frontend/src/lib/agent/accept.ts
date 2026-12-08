/**
 * Reading an Accept header (RFC 9110 §12.5.1) for the agent features
 * (lib/agent/site.ts): which of the forms we can answer in the client
 * prefers. A media range's weight is its q (1 when it has none); for a type,
 * the most specific range that matches it decides (text/markdown over text/*
 * over *\/*); a type no range matches isn't acceptable.
 */

interface MediaRange {
  type: string;
  subtype: string;
  q: number;
}

/** Longest header read, and most ranges: anything past them is ignored */
const MAX_HEADER = 4096;
const MAX_RANGES = 64;

const TOKEN = /^[a-z0-9!#$%&'*+.^_`|~-]+$/;

export function parseAccept(header: string | null | undefined): MediaRange[] {
  if (!header) return [];
  const ranges: MediaRange[] = [];
  for (const part of header.slice(0, MAX_HEADER).split(',')) {
    if (ranges.length >= MAX_RANGES) break;
    const [media, ...params] = part.split(';');
    const [type, subtype] = media.trim().toLowerCase().split('/');
    if (!type || !subtype || !TOKEN.test(type) || !TOKEN.test(subtype)) continue;
    if (type === '*' && subtype !== '*') continue;
    let q = 1;
    for (const param of params) {
      const [name, value] = param.split('=').map((s) => s.trim().toLowerCase());
      if (name !== 'q') continue;
      const n = /^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/.test(value ?? '') ? Number(value) : NaN;
      q = Number.isFinite(n) ? n : 0;
    }
    ranges.push({ type, subtype, q });
  }
  return ranges;
}

/** The weight the client gives a type: from its most specific matching range, 0 if none matches. */
export function weightOf(ranges: MediaRange[], mediaType: string): number {
  const [type, subtype] = mediaType.toLowerCase().split('/');
  let best = -1;
  let specificity = -1;
  for (const r of ranges) {
    const level =
      r.type === type && r.subtype === subtype
        ? 2
        : r.type === type && r.subtype === '*'
          ? 1
          : r.type === '*' && r.subtype === '*'
            ? 0
            : -1;
    if (level > specificity || (level === specificity && level >= 0 && r.q > best)) {
      if (level >= 0) {
        specificity = level;
        best = r.q;
      }
    }
  }
  return best < 0 ? 0 : best;
}

/** Whether the header names this type itself (not through a wildcard) with a weight above 0. */
function namesType(ranges: MediaRange[], mediaType: string): boolean {
  const [type, subtype] = mediaType.toLowerCase().split('/');
  return ranges.some((r) => r.type === type && r.subtype === subtype && r.q > 0);
}

const MARKDOWN_TYPES = ['text/markdown', 'text/x-markdown'];

/**
 * A page request that wants Markdown: one that names text/markdown itself
 * (a wildcard never does: curl's and browsers' *\/* get HTML) and weighs it
 * at least as high as HTML. "text/markdown, text/html" gets Markdown, as at
 * Cloudflare; "text/html, text/markdown;q=0.5" and "text/markdown;q=0" get HTML.
 */
export function prefersMarkdown(header: string | null | undefined): boolean {
  if (!header || !/markdown/i.test(header)) return false;
  const ranges = parseAccept(header);
  const named = MARKDOWN_TYPES.filter((t) => namesType(ranges, t));
  if (named.length === 0) return false;
  const markdown = Math.max(...named.map((t) => weightOf(ranges, t)));
  const html = Math.max(weightOf(ranges, 'text/html'), weightOf(ranges, 'application/xhtml+xml'));
  return markdown > 0 && markdown >= html;
}

/**
 * A browser: it names HTML itself and weighs it above Markdown and JSON
 * (theirs reach those only through *\/*). The search shows such a client its
 * guide as the docs page, and its answers as plain text it can display.
 */
export function prefersHtml(header: string | null | undefined): boolean {
  if (!header || !/html/i.test(header)) return false;
  const ranges = parseAccept(header);
  if (!namesType(ranges, 'text/html')) return false;
  const html = weightOf(ranges, 'text/html');
  const other = Math.max(
    ...MARKDOWN_TYPES.map((t) => weightOf(ranges, t)),
    weightOf(ranges, 'application/json'),
  );
  return html > other;
}

/**
 * The search's answer form: Markdown unless the client names JSON itself and
 * weighs it above Markdown ("application/json" alone, or with Markdown lower).
 * A generic "application/json, text/plain, *\/*" (axios's default) still gets
 * Markdown, the form agents built for /.well-known/search expect.
 */
export function prefersJson(header: string | null | undefined): boolean {
  if (!header || !/json/i.test(header)) return false;
  const ranges = parseAccept(header);
  if (!namesType(ranges, 'application/json')) return false;
  const json = weightOf(ranges, 'application/json');
  const markdown = Math.max(...MARKDOWN_TYPES.map((t) => weightOf(ranges, t)));
  return json > markdown;
}
