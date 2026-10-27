import DOMPurify from 'isomorphic-dompurify';

/**
 * Text that people type into help desk forms, made safe to store, show to
 * staff and email.
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Two shapes:
 *  · plain text (names, subjects, the requester's message): every tag is
 *    removed; a requester's message keeps its line breaks when it is turned
 *    into HTML with `plainTextToHtml`.
 *  · rich text (an agent's reply from the editor, a canned reply): an
 *    allow-list of structure and emphasis. Links keep http(s) and mailto
 *    targets and open in a new tab without a referrer. Inline styles keep
 *    only colour, background colour and alignment, which is what the
 *    editor's toolbar produces.
 *
 * Help desk routes take multipart bodies, which the global JSON sanitiser
 * (`middleware/xss-sanitize.ts`) never sees, so every field goes through one
 * of these before it is stored.
 */

const RICH_TAGS = [
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'strike',
  'del',
  'h2',
  'h3',
  'h4',
  'ul',
  'ol',
  'li',
  'blockquote',
  'hr',
  'a',
  'code',
  'pre',
  'mark',
  'span',
];

const SAFE_COLOR = /^(#[0-9a-f]{3,8}|rgba?\(\s*[\d.\s,%]+\)|[a-z]{3,20})$/i;
const SAFE_ALIGN = /^(left|right|center|justify)$/i;

const escapeMap: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Escape text for an HTML body or attribute. */
export function escapeHtml(value: string | null | undefined): string {
  return (value ?? '').replace(/[&<>"']/g, (c) => escapeMap[c]);
}

/** Every tag removed, entities decoded, whitespace runs kept as typed. */
export function stripTags(value: string | null | undefined): string {
  if (!value) return '';
  const clean = DOMPurify.sanitize(value, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] }) as string;
  return decodeEntities(clean).trim();
}

/** A single-line plain field: tags removed, whitespace collapsed, capped. */
export function cleanLine(value: string | null | undefined, max = 200): string {
  return stripTags(value).replace(/\s+/g, ' ').trim().slice(0, max);
}

function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&amp;/g, '&');
}

/** Keep only colour, background colour and alignment from an inline style. */
function filterStyle(style: string): string {
  const kept: string[] = [];
  for (const part of style.split(';')) {
    const idx = part.indexOf(':');
    if (idx <= 0) continue;
    const prop = part.slice(0, idx).trim().toLowerCase();
    const value = part
      .slice(idx + 1)
      .trim()
      .replace(/\s*!important$/i, '');
    if ((prop === 'color' || prop === 'background-color') && SAFE_COLOR.test(value)) {
      kept.push(`${prop}: ${value}`);
    } else if (prop === 'text-align' && SAFE_ALIGN.test(value)) {
      kept.push(`${prop}: ${value.toLowerCase()}`);
    }
  }
  return kept.join('; ');
}

/** An agent's rich text reduced to the allow-list. */
export function sanitizeRichHtml(html: string | null | undefined, maxChars = 20_000): string {
  if (!html) return '';
  let input = html.length > maxChars * 2 ? html.slice(0, maxChars * 2) : html;
  // The page has its own top-level headings.
  input = input.replace(/<(\/?)h1(\s[^>]*)?>/gi, '<$1h2>');
  let clean = DOMPurify.sanitize(input, {
    ALLOWED_TAGS: RICH_TAGS,
    ALLOWED_ATTR: ['href', 'style'],
    ALLOW_DATA_ATTR: false,
    ALLOWED_URI_REGEXP: /^(https?:\/\/|mailto:)/i,
    KEEP_CONTENT: true,
  }) as string;
  // DOMPurify normalises attributes to double quotes, so these are reliable.
  clean = clean.replace(/\sstyle="([^"]*)"/gi, (_m, style: string) => {
    const kept = filterStyle(style);
    return kept ? ` style="${kept}"` : '';
  });
  clean = clean.replace(
    /<a\s+href="([^"]*)"([^>]*)>/gi,
    (_m, href: string) => `<a href="${href}" target="_blank" rel="noopener noreferrer nofollow">`
  );
  // An <a> that lost its href (javascript: etc.) is just text.
  clean = clean.replace(/<a(\s+(?!href)[^>]*)?>([\s\S]*?)<\/a>/gi, '$2');
  clean = clean.replace(/<(p|span|mark)>\s*<\/\1>/gi, '');
  return clean.trim().slice(0, maxChars);
}

/** Plain text as paragraphs, line breaks kept, everything escaped. */
export function plainTextToHtml(text: string | null | undefined): string {
  const value = (text ?? '').replace(/\r\n?/g, '\n').trim();
  if (!value) return '';
  return value
    .split(/\n{2,}/)
    .map((para) => `<p>${escapeHtml(para).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

/** Readable plain text from stored HTML (email text parts, search, matching). */
export function htmlToPlainText(html: string | null | undefined): string {
  if (!html) return '';
  const withBreaks = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|blockquote|pre)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ');
  return stripTags(withBreaks)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** True when the HTML has no visible text (an empty editor sends "<p></p>"). */
export function isBlankHtml(html: string | null | undefined): boolean {
  return htmlToPlainText(html).replace(/\s+/g, '') === '';
}

/** A short single-line preview. */
export function excerpt(html: string | null | undefined, max = 160): string {
  const text = htmlToPlainText(html).replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}
