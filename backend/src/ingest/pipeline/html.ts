import { sanitizeHtml } from '../../utils/html-sanitizer';
import { decodeEntities, textToHtml } from './text';

/**
 * Job descriptions sanitised to an allow-list (master §10.5)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Structure only: paragraphs, lists, headings, emphasis, tables and links.
 * No scripts, iframes, forms, images, styles, classes or inline handlers.
 * Links keep http(s) targets only and open as nofollow. Headings are at most
 * h3, under the page's own h1/h2. Text is cut at 50,000 characters.
 */

export const MAX_DESCRIPTION_CHARS = 50_000;

const ALLOWED_TAGS = [
  'p',
  'br',
  'ul',
  'ol',
  'li',
  'strong',
  'b',
  'em',
  'i',
  'u',
  'h3',
  'h4',
  'h5',
  'blockquote',
  'a',
  'span',
  'div',
  'table',
  'thead',
  'tbody',
  'tr',
  'td',
  'th',
  'hr',
  'sub',
  'sup',
];
const ALLOWED_ATTR = ['href'];

/** The tags a description is written in. */
const MARKUP =
  'p|div|span|ul|ol|li|br|hr|strong|b|em|i|u|h[1-6]|blockquote|table|thead|tbody|tr|td|th|a';
/** `<` and `>` entity-encoded, once or twice: `&lt;`, `&#60;`, `&amp;lt;`… */
const LT = '&(?:amp;)?(?:lt|#0*60|#x0*3c);';
const GT = '&(?:amp;)?(?:gt|#0*62|#x0*3e);';
/** One of the tags encoded: `&lt;p&gt;`, `&lt;br /&gt;`, `&amp;lt;/li&amp;gt;`. */
const ENCODED_TAG = new RegExp(`${LT}/?(?:${MARKUP})\\b(?:(?!${GT})[^<>]){0,1000}${GT}`, 'gi');
/** One of them written as a tag. */
const REAL_TAG = new RegExp(`</?(?:${MARKUP})\\b[^<>]{0,1000}>`, 'gi');
/** A tag that closes an element or breaks a line, encoded or written. */
const CLOSES_OR_BREAKS = new RegExp(`^(?:<|${LT})(?:/|[bh]r\\b)`, 'i');

/**
 * Tags that are a text's markup, not words in it: two or more, and one of
 * them closes an element or breaks a line. A sentence that mentions
 * "<div>, <span> and <table>" does neither.
 */
function isMarkup(tags: string[]): boolean {
  return tags.length >= 2 && tags.some((tag) => CLOSES_OR_BREAKS.test(tag));
}

/**
 * A description sent as entity-encoded HTML, decoded into HTML (6 Nov 2026).
 * Careers sites' JSON-LD (Cisco's among them) gives `&lt;p&gt;&lt;b&gt;Meet
 * the Team…`: the allow-list saw text, not tags, and kept it encoded, so 1,387
 * job pages showed "<p>", "<ul>" and "<li>" as text. Decoded only when the
 * encoded tags are its markup (isMarkup) and outnumber the written ones, so
 * an HTML description that mentions "&lt;div&gt;" keeps the mention. Twice
 * at most, for HTML encoded twice. The allow-list runs after, on the result.
 */
export function decodeEncodedHtml(input: string): string {
  let html = input;
  for (let pass = 0; pass < 2; pass++) {
    const encoded = html.match(ENCODED_TAG) ?? [];
    if (encoded.length <= (html.match(REAL_TAG)?.length ?? 0) || !isMarkup(encoded)) break;
    html = decodeEntities(html);
  }
  return html;
}

/** Sanitise HTML (or plain text, turned into paragraphs) to the allow-list. */
export function sanitiseDescription(input: string, isHtml: boolean): string {
  if (!input) return '';
  // Far more than is kept (the cut below), and it keeps the tag checks short.
  const source =
    input.length > MAX_DESCRIPTION_CHARS * 4 ? input.slice(0, MAX_DESCRIPTION_CHARS * 4) : input;
  const decoded = decodeEncodedHtml(source);
  // A field a connector reads as plain text that carries HTML after all,
  // encoded or written, is read as HTML: escaping it would show the tags.
  const asHtml = isHtml || decoded !== source || isMarkup(decoded.match(REAL_TAG) ?? []);
  let html = asHtml ? decoded : textToHtml(source);
  // Top-level headings would compete with the page's own.
  html = html
    .replace(/<(\/?)h[12](\s[^>]*)?>/gi, '<$1h3>')
    .replace(/<(\/?)h6(\s[^>]*)?>/gi, '<$1h5>');
  // mailto: and tel: links are contact details: keep the text, drop the link.
  html = html.replace(
    /<a\b[^>]*href\s*=\s*["']?\s*(?:mailto|tel|sms|whatsapp):[^>]*>([\s\S]*?)<\/a>/gi,
    '$1'
  );
  if (html.length > MAX_DESCRIPTION_CHARS * 2) html = html.slice(0, MAX_DESCRIPTION_CHARS * 2);
  let clean = sanitizeHtml(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    ALLOWED_URI_REGEXP: /^https?:\/\//i,
    KEEP_CONTENT: true,
  });
  if (clean.length > MAX_DESCRIPTION_CHARS) {
    // Re-sanitising closes whatever tags the cut left open.
    clean = sanitizeHtml(clean.slice(0, MAX_DESCRIPTION_CHARS), {
      ALLOWED_TAGS,
      ALLOWED_ATTR,
      ALLOWED_URI_REGEXP: /^https?:\/\//i,
    });
  }
  // External links: nofollow, new tab, no referrer leak.
  clean = clean.replace(
    /<a\s+href="([^"]*)"\s*>/gi,
    '<a href="$1" rel="nofollow noopener noreferrer" target="_blank">'
  );
  // Empty paragraphs left by stripped content.
  return clean.replace(/<(p|div|span)>\s*(<br\s*\/?>)?\s*<\/\1>/gi, '').trim();
}
