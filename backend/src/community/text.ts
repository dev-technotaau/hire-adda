import { htmlToText } from '../ingest/pipeline/text';
import { sanitizeHtml } from '../utils/html-sanitizer';
import { cutText } from '../utils/savable';
import { POST_HIGHLIGHTS, POST_TEXT_COLOURS } from './palette';
import { plainLetters } from './plain-text';

/**
 * A post's text: cleaned when it's saved, and read for hashtags, search and
 * word counts (docs/community-feed/PLAN.md 6.2, 7.6, 8).
 */

/** The editor's own tags. Headings start at h3: the post's headline is the h2 above them. */
const POST_TAGS = [
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'h3',
  'h4',
  'ul',
  'ol',
  'li',
  'blockquote',
  'hr',
  'a',
  'code',
  'mark',
  'span',
];

const COLOURS: ReadonlySet<string> = new Set(POST_TEXT_COLOURS);
const HIGHLIGHTS: ReadonlySet<string> = new Set(POST_HIGHLIGHTS);

/** "rgb(30, 64, 175)" (as browsers write colours) or "#1E40AF", as "#1e40af" */
function hexColour(value: string): string {
  const v = value.trim().toLowerCase();
  const rgb =
    /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*1(?:\.0+)?\s*)?\)$/.exec(v);
  if (!rgb) return v;
  const hex = rgb.slice(1, 4).map((n) => Math.min(255, Number(n)).toString(16).padStart(2, '0'));
  return `#${hex.join('')}`;
}

/** Keep alignment, and only the palette's colours. */
function postStyle(style: string, tag: string): string {
  const kept: string[] = [];
  for (const part of style.split(';')) {
    const at = part.indexOf(':');
    if (at <= 0) continue;
    const name = part.slice(0, at).trim().toLowerCase();
    const value = part
      .slice(at + 1)
      .replace(/!important/i, '')
      .trim();
    if (name === 'text-align' && /^(left|center|right)$/i.test(value)) {
      if (value.toLowerCase() !== 'left') kept.push(`text-align: ${value.toLowerCase()}`);
    } else if (name === 'color' && tag === 'span') {
      const hex = hexColour(value);
      if (COLOURS.has(hex)) kept.push(`color: ${hex}`);
    } else if (name === 'background-color' && tag === 'mark') {
      const hex = hexColour(value);
      if (HIGHLIGHTS.has(hex)) kept.push(`background-color: ${hex}`);
    }
  }
  return kept.join('; ');
}

/**
 * A post's rich text, reduced to what posts allow: the editor's tags, the
 * palette's colours, and web, email and phone links. Links say they're not
 * ours (`nofollow ugc`) and open in a new tab.
 */
export function cleanPostHtml(html: string, maxChars: number): string {
  if (!html) return '';
  // Page headings come in as the post's own levels, before anything is dropped
  const levelled = cutText(html, maxChars * 2)
    .replace(/<(\/?)h[12](\s[^>]*)?>/gi, '<$1h3>')
    .replace(/<(\/?)h[56](\s[^>]*)?>/gi, '<$1h4>')
    .replace(/<(\/?)(strike|del)(\s[^>]*)?>/gi, '<$1s>');
  let clean = sanitizeHtml(levelled, {
    ALLOWED_TAGS: POST_TAGS,
    ALLOWED_ATTR: ['href', 'style'],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    ALLOWED_URI_REGEXP: /^(?:https?:\/\/|mailto:|tel:)/i,
    KEEP_CONTENT: true,
  });
  // The cleaner writes attributes in double quotes, so these patterns are safe
  clean = clean.replace(
    /<(\w+)((?:\s+href="[^"]*")?)\s+style="([^"]*)"((?:\s+href="[^"]*")?)>/gi,
    (_m, tag: string, before: string, style: string, after: string) => {
      const kept = postStyle(style, tag.toLowerCase());
      return `<${tag}${before}${after}${kept ? ` style="${kept}"` : ''}>`;
    }
  );
  clean = clean.replace(
    /<a\s+href="([^"]*)"[^>]*>/gi,
    (_m, href: string) =>
      `<a href="${href}" target="_blank" rel="nofollow ugc noopener noreferrer">`
  );
  // A link that lost its address is just its text
  clean = clean.replace(/<a(?![^>]*\shref=)[^>]*>([\s\S]*?)<\/a>/gi, '$1');
  // Styles that carried nothing
  clean = clean.replace(/<(span)>((?:(?!<span)[\s\S])*?)<\/\1>/gi, '$2');
  clean = clean.replace(/(?:<p>(?:\s|<br\s*\/?>)*<\/p>)+$/i, '').trim();
  return clean.length > maxChars ? cutHtml(clean, maxChars) : clean;
}

/** Cut cleaned HTML at the end of its last whole block that fits. */
function cutHtml(html: string, max: number): string {
  const head = html.slice(0, max);
  const at = Math.max(
    ...['</p>', '</ul>', '</ol>', '</h3>', '</h4>', '</blockquote>'].map((end) => {
      const i = head.lastIndexOf(end);
      return i === -1 ? -1 : i + end.length;
    })
  );
  return at > 0 ? head.slice(0, at) : '';
}

/** Formatting inside a line. Elsewhere, a tag separates words. */
const INLINE_TAGS = /<\/?(?:a|b|code|em|i|mark|s|span|strong|sub|sup|u)(?:\s[^>]*)?>/gi;

/**
 * Its visible words, in plain letters, with line breaks. Formatting goes
 * without leaving a space: "<strong>two</strong>, or" is "two, or", and an
 * email or number with part of it in bold stays whole.
 */
export const textOf = (html: string): string =>
  html ? plainLetters(htmlToText(html.replace(INLINE_TAGS, ''))) : '';

/** True when it has no visible text (an empty editor sends "<p></p>"). */
export const isBlank = (html: string): boolean => textOf(html).replace(/\s+/g, '') === '';

/** How many words, in any script. */
export function wordCount(text: string): number {
  return text.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'’.-]*/gu)?.length ?? 0;
}

/** How many characters a reader sees (an emoji or a joined letter is one). */
export function charCount(text: string): number {
  return [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text)].length;
}

const HASHTAG = /(^|[^\p{L}\p{N}_&#/])#([\p{L}\p{N}_][\p{L}\p{M}\p{N}_]{1,39})/gu;

/** One hashtag as it was typed ("NoidaJobs"), without the # or anything it can't have. */
export const hashtagText = (raw: string): string =>
  plainLetters(raw)
    .normalize('NFC')
    .replace(/^#+/, '')
    .replace(/[^\p{L}\p{M}\p{N}_]+/gu, '')
    .slice(0, 40);

/** One hashtag as it's stored and filtered by: no #, lower case; null when it isn't one. */
export function hashtagKey(raw: string): string | null {
  const tag = hashtagText(raw).toLowerCase().slice(0, 40);
  // A number alone ("#1") isn't a hashtag, and nor is anything with a phone number in it
  return tag.length >= 2 && /\p{L}/u.test(tag) && !/\p{Nd}{7}/u.test(tag) ? tag : null;
}

/** The hashtags in a text, as stored, each once, in order. */
export function hashtagsIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(HASHTAG)) {
    const key = hashtagKey(m[2]);
    if (key && !out.includes(key)) out.push(key);
  }
  return out;
}

/** Cleaned HTML with the hashtags in its text linked to the feed filtered by them. */
export function linkHashtags(html: string): string {
  let inLink = 0;
  return html.replace(/<(\/?)(\w+)[^>]*>|[^<]+/g, (part, closing: string, tag: string) => {
    if (tag) {
      if (tag.toLowerCase() === 'a') inLink += closing ? -1 : 1;
      return part;
    }
    if (inLink > 0) return part;
    return part.replace(HASHTAG, (whole, before: string, name: string) => {
      const key = hashtagKey(name);
      if (!key) return whole;
      const href = `/community?tag=${encodeURIComponent(key)}`;
      return `${before}<a href="${href}" data-hashtag="${key}">#${name}</a>`;
    });
  });
}

/**
 * Text as it's searched: lower case, compatibility forms and spaces evened
 * out, invisible characters gone. Letters with marks stay as they are, so
 * Hindi and the other Indian languages search as written.
 */
export function searchable(...parts: Array<string | null | undefined>): string {
  return plainLetters(parts.filter(Boolean).join(' '))
    .normalize('NFKC')
    .replace(/\p{Cf}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}@+#.&/-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The words of a search, each of which a post must have (at most 8). */
export function searchWords(query: string): string[] {
  return [...new Set(searchable(query).split(' ').filter(Boolean))].slice(0, 8);
}

/** A name with case, spaces, punctuation and Latin accents set aside, to compare names. */
export function nameKey(name: string): string {
  return (
    plainLetters(name)
      .normalize('NFKD')
      // Accents on Latin letters; other scripts' vowel signs are part of the name
      .replace(/\p{Script=Inherited}+/gu, '')
      .normalize('NFC')
      .replace(/\p{Cf}+/gu, '')
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}]+/gu, '')
  );
}

/**
 * Finds some words anywhere in a text, in any case and with any spacing
 * between them. Only whole ones: "Ravi" isn't found in "Ravindra". Null when
 * there are none to find.
 */
export function wordsPattern(words: string[]): RegExp | null {
  const parts = words.map((word) =>
    word
      .trim()
      .split(/\s+/)
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('\\s+')
  );
  return parts.length > 0
    ? new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(?:${parts.join('|')})(?![\\p{L}\\p{M}\\p{N}])`, 'giu')
    : null;
}

/** A text in one line, cut at a word. */
export function shorten(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const cut = cutText(flat, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}
