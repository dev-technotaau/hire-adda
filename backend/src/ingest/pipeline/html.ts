import DOMPurify from 'isomorphic-dompurify';
import { textToHtml } from './text';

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

/** Sanitise HTML (or plain text, turned into paragraphs) to the allow-list. */
export function sanitiseDescription(input: string, isHtml: boolean): string {
  if (!input) return '';
  let html = isHtml ? input : textToHtml(input);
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
  let clean = DOMPurify.sanitize(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    ALLOWED_URI_REGEXP: /^https?:\/\//i,
    KEEP_CONTENT: true,
  }) as string;
  if (clean.length > MAX_DESCRIPTION_CHARS) {
    // Re-sanitising closes whatever tags the cut left open.
    clean = DOMPurify.sanitize(clean.slice(0, MAX_DESCRIPTION_CHARS), {
      ALLOWED_TAGS,
      ALLOWED_ATTR,
      ALLOWED_URI_REGEXP: /^https?:\/\//i,
    }) as string;
  }
  // External links: nofollow, new tab, no referrer leak.
  clean = clean.replace(
    /<a\s+href="([^"]*)"\s*>/gi,
    '<a href="$1" rel="nofollow noopener noreferrer" target="_blank">'
  );
  // Empty paragraphs left by stripped content.
  return clean.replace(/<(p|div|span)>\s*(<br\s*\/?>)?\s*<\/\1>/gi, '').trim();
}
