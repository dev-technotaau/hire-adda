/**
 * Small text helpers shared by the pipeline stages.
 */

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  bull: '•',
  middot: '·',
  rupee: '₹',
  inr: '₹',
};

/** Decode HTML entities (named ones above, and numeric). */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === '#') {
      const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : match;
    }
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

/** Plain text from HTML: block ends become line breaks, tags go, entities decode. */
export function htmlToText(html: string): string {
  return collapseWhitespace(
    decodeEntities(
      html
        .replace(/<\s*(script|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, ' ')
        .replace(/<\s*br\s*\/?\s*>/gi, '\n')
        .replace(/<\s*\/\s*(p|div|li|h[1-6]|tr|blockquote|section|article)\s*>/gi, '\n')
        .replace(/<\s*li[^>]*>/gi, '• ')
        .replace(/<[^>]+>/g, ' ')
    ),
    true
  );
}

/** Collapse runs of spaces; keep single line breaks when `keepLines`. */
export function collapseWhitespace(text: string, keepLines = false): string {
  if (!keepLines) return text.replace(/\s+/g, ' ').trim();
  return text
    .split(/\n/)
    .map((line) => line.replace(/[^\S\n]+/g, ' ').trim())
    .filter((line, i, all) => line !== '' || (i > 0 && all[i - 1] !== ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Lower-case, accents stripped, punctuation to spaces, single-spaced: for matching. */
export function normaliseForMatch(text: string | null | undefined): string {
  if (!text) return '';
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9+#.&\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Cut text at a word boundary, adding an ellipsis when it was cut. */
export function truncateWords(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

/** Escape text for HTML. */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Plain text to simple paragraphs. */
export function textToHtml(text: string): string {
  return text
    .split(/\n{2,}/)
    .map((para) => para.trim())
    .filter(Boolean)
    .map((para) => `<p>${escapeHtml(para).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

/** A date from ISO text, epoch ms or a Date; null when unreadable or absurd. */
export function toDate(value: string | number | Date | null | undefined): Date | null {
  if (value === null || value === undefined || value === '') return null;
  let d: Date;
  if (value instanceof Date) d = value;
  else if (typeof value === 'number') d = new Date(value < 1e12 ? value * 1000 : value);
  else if (/^\d{10,13}$/.test(value.trim())) {
    const n = Number(value.trim());
    d = new Date(n < 1e12 ? n * 1000 : n);
  } else d = new Date(value);
  const t = d.getTime();
  // Before 2000 or more than a year ahead: not a real posting date.
  if (!Number.isFinite(t) || t < Date.UTC(2000, 0, 1) || t > Date.now() + 366 * 86_400_000) {
    return null;
  }
  return d;
}
