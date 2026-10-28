/**
 * Plain text from the HTML the platform stores (job and company
 * descriptions), for job cards, meta descriptions and feeds.
 *
 * Stripping the tags is not enough: an employer's or an ATS's HTML spells
 * characters as entities (`India&#39;s`, `R&amp;D`), and shown as text those
 * read literally. The decoding matches the backend's (ingest/pipeline/text.ts).
 * React, Next's metadata and the feeds' XML escaping all escape the result,
 * so a decoded `&lt;` can't become markup.
 */

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ensp: ' ',
  emsp: ' ',
  thinsp: ' ',
  shy: '',
  zwj: '',
  zwnj: '',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  laquo: '«',
  raquo: '»',
  bull: '•',
  middot: '·',
  copy: '©',
  reg: '®',
  trade: '™',
  deg: '°',
  times: '×',
  rupee: '₹',
  inr: '₹',
  euro: '€',
  pound: '£',
};

/** Decode HTML entities: the named ones above, and every numeric one. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === '#') {
      const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : match;
    }
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

/** One line of plain text from HTML: tags become spaces, entities decode, whitespace collapses. */
export function htmlToText(html: string | null | undefined): string {
  if (!html) return '';
  return decodeEntities(
    html.replace(/<\s*(script|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, ' ').replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
}
