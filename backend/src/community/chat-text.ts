/**
 * A WhatsApp message (or any plain text) as a post's HTML (PLAN.md 6.2, 6.4,
 * 6.7): its *bold*, _italic_, ~strikethrough~ and `code`, its lists and its
 * quotes become formatting, and its lines stay together as they were.
 *
 * The editor does the same when one is pasted: keep this in step with
 * frontend/src/lib/rich-text-paste.ts (chatTextHtml). Both have the same
 * examples in their tests.
 */

import { plainLetters } from './plain-text';

const BULLET_LINE = /^\s*[•·▪●◦‣\-–*]\s+(.+)$/;
const NUMBER_LINE = /^\s*\d{1,3}[.)]\s+(.+)$/;
const QUOTE_LINE = /^\s*>\s?(.+)$/;

/** Marks in these are part of them: web addresses, emails (within their limits) and hashtags */
const WHOLE =
  /(?:https?:\/\/|www\.)[^\s*~`]+|[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63})+|#[\p{L}\p{M}\p{N}_]+/gu;
const WORD = /[\p{L}\p{M}\p{N}]/u;
const MARKS: Record<string, string> = { '*': 'strong', _: 'em', '~': 's', '`': 'code' };

export const escapeHtml = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** One line as HTML. A mark counts only around words, as in WhatsApp. */
function lineHtml(line: string): string {
  const whole = [...line.matchAll(WHOLE)].map((m) => [m.index, m.index + m[0].length]);
  const inWhole = (i: number) => whole.some(([from, to]) => i >= from && i < to);
  const wordAt = (i: number) => i >= 0 && i < line.length && WORD.test(line[i]);
  const spaceAt = (i: number) => i < 0 || i >= line.length || /\s/.test(line[i]);
  let html = '';
  let from = 0;
  for (let i = 0; i < line.length; i++) {
    // WhatsApp's ```code``` is the same as `code`
    const mark = line.startsWith('```', i) ? '```' : line[i];
    const tag = MARKS[mark[0]];
    if (!tag || inWhole(i) || wordAt(i - 1) || spaceAt(i + mark.length)) continue;
    let end = line.indexOf(mark, i + mark.length + 1);
    while (end !== -1 && (inWhole(end) || spaceAt(end - 1) || wordAt(end + mark.length))) {
      end = line.indexOf(mark, end + 1);
    }
    if (end === -1) continue;
    const inner = line.slice(i + mark.length, end);
    html += escapeHtml(line.slice(from, i));
    html += `<${tag}>${tag === 'code' ? escapeHtml(inner) : lineHtml(inner)}</${tag}>`;
    from = end + mark.length;
    i = from - 1;
  }
  return html + escapeHtml(line.slice(from));
}

/** A text's lines as HTML: '' when there's nothing in it. */
export function chatHtml(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').trim().split('\n');
  const parts: string[] = [];
  let paragraph: string[] = [];
  const close = () => {
    if (paragraph.length > 0) parts.push(`<p>${paragraph.join('<br>')}</p>`);
    paragraph = [];
  };
  /** The lines from here that all match, as what's in them */
  const run = (from: number, pattern: RegExp): string[] => {
    const items: string[] = [];
    for (let i = from; i < lines.length; i++) {
      const found = pattern.exec(lines[i]);
      if (!found) break;
      items.push(lineHtml(found[1].trim()));
    }
    return items;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) {
      close();
      continue;
    }
    const quoted = run(i, QUOTE_LINE);
    if (quoted.length > 0) {
      close();
      parts.push(`<blockquote><p>${quoted.join('<br>')}</p></blockquote>`);
      i += quoted.length - 1;
      continue;
    }
    const bullets = run(i, BULLET_LINE);
    const numbers = run(i, NUMBER_LINE);
    const items = bullets.length > 1 ? bullets : numbers;
    // One line alone is a sentence that happens to start so
    if (items.length > 1) {
      close();
      const tag = items === bullets ? 'ul' : 'ol';
      parts.push(`<${tag}>${items.map((t) => `<li><p>${t}</p></li>`).join('')}</${tag}>`);
      i += items.length - 1;
      continue;
    }
    paragraph.push(lineHtml(line));
  }
  close();
  return parts.join('');
}

/** A text's lines without any formatting, as much as fits: for when that's too long. */
export function plainHtml(text: string, max: number): string {
  let html = '';
  for (const line of text.split('\n')) {
    const next = line.trim() ? `<p>${escapeHtml(line.trim())}</p>` : '';
    if (html.length + next.length > max) break;
    html += next;
  }
  return html;
}

/** A list of points as a bulleted list, or one point as a paragraph. */
export function pointsHtml(points: string[]): string {
  const items = points.map((p) => p.trim()).filter(Boolean);
  if (items.length === 0) return '';
  if (items.length === 1) return `<p>${lineHtml(items[0])}</p>`;
  return `<ul>${items.map((t) => `<li><p>${lineHtml(t)}</p></li>`).join('')}</ul>`;
}

// ── Reading a message's lines ─────────────────────────────────────────

/** Characters that take no space: joiners inside words stay, as Hindi needs them */
const INVISIBLE = new RegExp(
  `[${[0x200b, 0x200e, 0x200f, 0x2060, 0x2066, 0x2067, 0x2068, 0x2069, 0xfeff, 0xfe0f, 0x00ad]
    .map((code) => String.fromCharCode(code))
    .join('')}]`,
  'g'
);

/** "[10:15 AM, 12/1/2026] Priya HR: …", as WhatsApp Web copies each message */
const COPIED_FROM = /^\[[^\]\n]{5,40}\]\s*[^:\n]{1,60}:\s?/gm;

/**
 * A pasted message, ready to read: plain letters for the fancy ones people
 * use for headings (which screen readers can't read), no invisible
 * characters, and without the sender's name and time WhatsApp Web adds.
 */
export const tidyMessage = (text: string): string =>
  text
    .replace(/\r\n?/g, '\n')
    .replace(INVISIBLE, '')
    .replace(COPIED_FROM, '')
    .replace(/[^\S\n]+/g, ' ')
    .split('\n')
    .map((line) => plainLetters(line).trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
