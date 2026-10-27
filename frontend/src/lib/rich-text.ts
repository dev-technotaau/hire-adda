import DOMPurify from 'isomorphic-dompurify';

/**
 * Rich text from the editor and the help desk, on the client.
 *
 * The API already sanitises every stored message (backend utils/rich-text);
 * `safeMessageHtml` runs the same allow-list again before anything is put
 * into the page, so a message never relies on one layer alone.
 */

const ALLOWED_TAGS = [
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

/** Text content of HTML, for emptiness checks and previews. */
export function richTextToPlain(html: string | null | undefined): string {
  if (!html) return '';
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|blockquote|pre)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

/** True for "", "<p></p>", "<p><br></p>" and other HTML with no visible text. */
export function isRichTextEmpty(html: string | null | undefined): boolean {
  return richTextToPlain(html).replace(/\s+/g, '') === '';
}

/** A stored message body, safe to render with dangerouslySetInnerHTML. */
export function safeMessageHtml(html: string | null | undefined): string {
  if (!html) return '';
  // Bodies from before Oct 2026 are plain text without tags: keep their line breaks
  const source = /<[a-z][\s\S]*>/i.test(html) ? html : html.replace(/\n/g, '<br>');
  const clean = DOMPurify.sanitize(source, {
    ALLOWED_TAGS,
    ALLOWED_ATTR: ['href', 'target', 'rel', 'style'],
    ALLOWED_URI_REGEXP: /^(https?:\/\/|mailto:)/i,
  }) as string;
  return clean
    .replace(/\sstyle="([^"]*)"/gi, (_m, style: string) => {
      const kept = style
        .split(';')
        .map((part) => part.trim())
        .filter(
          (part) =>
            /^(color|background-color)\s*:\s*(#[0-9a-f]{3,8}|rgba?\([\d.\s,%]+\)|[a-z]{3,20})$/i.test(
              part,
            ) || /^text-align\s*:\s*(left|right|center|justify)$/i.test(part),
        );
      return kept.length ? ` style="${kept.join('; ')}"` : '';
    })
    .replace(
      /<a\s+href="([^"]*)"[^>]*>/gi,
      '<a href="$1" target="_blank" rel="noopener noreferrer nofollow">',
    );
}
