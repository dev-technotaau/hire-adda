import { FIELDS, labelKey, type MessageField } from '../message-labels';
import { MESSAGE_MAX } from '../smart-fill';
import type { ChatMessage, TextData } from './sources';

/**
 * Where each post starts in a text, and which messages of a chat are posts
 * (PLAN.md 6.7). These are only suggestions. Staff see them first, and can
 * join, split, add or leave out any of them.
 */

/** A line that only separates two posts: "---", "=====", "⭐⭐⭐" */
const SEPARATOR =
  /^\s*(?:([-–—_=*~#•.+])(?:\s*\1){2,}|(\p{Extended_Pictographic})\u{FE0F}?(?:\s*\2\u{FE0F}?){2,})\s*$/u;

export const isSeparator = (line: string): boolean => SEPARATOR.test(line);

/** How a message about a new job usually begins */
const OPENING =
  /^[\s\p{Extended_Pictographic}\u{FE0F}*_~•#>-]{0,12}(?:(?:urgent(?:ly)?|immediate|mega|bulk|direct|new|latest|today(?:'s)?)\s+){0,3}(?:hiring\b|requirements?\b|required\b|walk[\s-]?in\b|(?:job\s+)?(?:openings?|vacanc(?:y|ies))\b|job\s+(?:alert|update|post)\b|we(?:'re|\s+are)\s+(?:urgently\s+)?(?:hiring|looking\s+for)\b|looking\s+for\b|wanted\b|भर्ती|आवश्यकता)/iu;

const STARTS_POST: ReadonlySet<MessageField> = new Set(['title', 'wanted', 'company']);

/** The field a line's label is for: "*Job Title* : Sales" */
function fieldOf(line: string): MessageField | undefined {
  const label =
    /^[^\p{L}]{0,12}([\p{L}\p{M}][\p{L}\p{M}\p{N} .&/]{1,40}?)\s*[*_~]{0,2}\s*[:：–—-]/u.exec(
      line
    )?.[1];
  return label ? FIELDS.get(labelKey(label)) : undefined;
}

/** The first line from here with something on it; past the end when there's none */
function nextLine(lines: readonly string[], from: number): number {
  let at = from;
  while (at < lines.length && (!lines[at].trim() || isSeparator(lines[at]))) at += 1;
  return at;
}

/** Suggested starts, as line numbers from 0. The first is the first line with something on it. */
export function suggestStarts({ text, headings }: TextData): number[] {
  const lines = text.split('\n');
  const first = nextLine(lines, 0);
  if (first >= lines.length) return [];
  const starts = (found: number[]) =>
    [...new Set([first, ...found.map((at) => nextLine(lines, at))])]
      .filter((at) => at < lines.length)
      .sort((a, b) => a - b);

  // What someone put there to separate them is the surest
  const separators = lines.flatMap((line, i) => (isSeparator(line) ? [i] : []));
  const separated = starts(separators);
  if (separated.length > 1) return separated;

  // The document's own headings, once there are a few, unless each is only a label
  const named = headings.filter((at) => !fieldOf(`${lines[at]}:`));
  if (named.length > 1) return starts(named);

  // A line that begins as these messages do, after an empty one
  const after = (i: number) => i === 0 || !lines[i - 1].trim();
  const openings = lines.flatMap((line, i) =>
    after(i) && OPENING.test(line) && line.length <= 160 ? [i] : []
  );
  if (openings.length > 1) return starts(openings);

  // The same label again: each post has its own "Position:", say
  for (const field of STARTS_POST) {
    const same = lines.flatMap((line, i) => (after(i) && fieldOf(line) === field ? [i] : []));
    if (same.length > 1) return starts(same);
  }

  // Two empty lines together, where one is usual
  const gaps = lines.flatMap((line, i) =>
    i > 1 && line.trim() && !lines[i - 1].trim() && !lines[i - 2].trim() ? [i] : []
  );
  return starts(gaps);
}

export interface TextPart {
  /** Its first line, from 0 */
  start: number;
  text: string;
}

/** A text as its parts, without the lines that only separate them */
export function partsOf(text: string, starts: readonly number[]): TextPart[] {
  const lines = text.split('\n');
  const from = [...new Set(starts)]
    .filter((at) => at >= 0 && at < lines.length)
    .sort((a, b) => a - b);
  return from.flatMap((start, i) => {
    const part = lines.slice(start, from[i + 1]);
    while (part.length > 0 && (!part[0].trim() || isSeparator(part[0]))) part.shift();
    while (part.length > 0 && (!part.at(-1)?.trim() || isSeparator(part.at(-1) ?? ''))) part.pop();
    const words = part.join('\n');
    return /[\p{L}\p{N}]/u.test(words) ? [{ start, text: words }] : [];
  });
}

export const isTooLong = (text: string): boolean => text.length > MESSAGE_MAX;

/** Whether a chat message looks like a post, rather than someone's reply */
export function looksLikePost(text: string): boolean {
  if (text.length < 40) return false;
  const lines = text.split('\n').filter((line) => line.trim());
  const labelled = lines.filter((line) => fieldOf(line)).length;
  return (
    labelled >= 2 ||
    (OPENING.test(text) && text.length >= 60) ||
    (text.length >= 200 &&
      /\b(?:salary|ctc|lpa|vacanc|openings?|interview|experience|fresher)/i.test(text))
  );
}

/** The messages to start with ticked, newest first, up to as many as a batch can have */
export const suggestMessages = (messages: readonly ChatMessage[], most: number): number[] =>
  messages
    .flatMap((message, i) => (looksLikePost(message.text) && !isTooLong(message.text) ? [i] : []))
    .slice(-most);
