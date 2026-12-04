import { IMPORT_LIMITS, type ChatMessage } from './sources';

/**
 * A chat exported from WhatsApp, or messages copied from WhatsApp Web, as
 * separate messages (PLAN.md 6.7). Who sent each one is left out, and so are
 * WhatsApp's own lines ("… joined using this group's invite link") and
 * pictures, which the text only mentions.
 */

/** WhatsApp puts these around times and names: they take no space, or a thin one */
const INVISIBLE = new RegExp(
  `[${[0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2068, 0x2069, 0xfeff]
    .map((code) => String.fromCharCode(code))
    .join('')}]`,
  'g'
);
const THIN_SPACE = new RegExp(`[${String.fromCharCode(0x202f)}${String.fromCharCode(0xa0)}]`, 'g');

const DATE = String.raw`(?<a>\d{1,4})[/.\-](?<b>\d{1,2})[/.\-](?<c>\d{1,4})`;
const TIME = String.raw`(?<h>\d{1,2})[:.](?<m>\d{2})(?:[:.]\d{2})?(?:\s?(?<half>[ap])\.?\s?m\.?)?`;
/** How each kind of copy starts a message */
const STARTS = [
  // Android: 01/12/2026, 10:15 am - Priya: …
  new RegExp(`^${DATE},?\\s+${TIME}\\s+[-–]\\s+(?<rest>.*)$`, 'i'),
  // iPhone: [01/12/26, 10:15:32 AM] Priya: …
  new RegExp(`^\\[${DATE},?\\s+${TIME}\\]\\s+(?<rest>.*)$`, 'i'),
  // WhatsApp Web: [10:15 AM, 12/1/2026] Priya: …
  new RegExp(`^\\[${TIME},\\s+${DATE}\\]\\s+(?<rest>.*)$`, 'i'),
];

interface Start {
  date: [number, number, number];
  hour: number;
  minute: number;
  rest: string;
}

function startOf(line: string): Start | null {
  // Every start has these, and checking for them first keeps long texts quick
  if (!/^\[?\d/.test(line)) return null;
  for (const pattern of STARTS) {
    const g = pattern.exec(line.slice(0, 400))?.groups;
    if (!g) continue;
    const half = g.half?.toLowerCase();
    const hour = half ? (Number(g.h) % 12) + (half === 'p' ? 12 : 0) : Number(g.h);
    if (hour > 23 || Number(g.m) > 59) continue;
    return {
      date: [Number(g.a), Number(g.b), Number(g.c)],
      hour,
      minute: Number(g.m),
      rest: g.rest + line.slice(400),
    };
  }
  return null;
}

/** WhatsApp's own lines that have a colon in them, so they look like someone's message */
const OWN_LINE =
  /\b(?:changed (?:the|this|their)|created (?:the )?group|added|removed|left|joined using|pinned a message|turned (?:on|off)|end-to-end encrypted|security code)\b/i;
/** All that the text says of a picture, video or deleted message */
const NOT_TEXT =
  /^(?:<?(?:media|image|video|audio|sticker|gif|document|contact card) omitted>?|<attached: [^>]+>|.{1,200} \(file attached\)|(?:this message was|you) deleted(?: this message)?\.?|waiting for this message\.? .*|missed (?:voice|video|group) call.*|null)$/i;
const EDITED = /\s*<this message was edited>\s*$/i;

interface Found extends Start {
  lines: string[];
}

function messagesIn(text: string): Found[] {
  const found: Found[] = [];
  for (const raw of text.replace(INVISIBLE, '').replace(THIN_SPACE, ' ').split('\n')) {
    const start = startOf(raw.trimStart());
    if (start) found.push({ ...start, lines: [] });
    else found.at(-1)?.lines.push(raw);
  }
  return found;
}

/** Whether a text is a chat: most of its first lines, or at least two, start messages. */
export function isChat(text: string): boolean {
  const starts = messagesIn(text.slice(0, 50_000));
  return starts.length >= 2 && starts.filter((s) => /^[^:]{1,100}: /.test(s.rest)).length >= 2;
}

/** Which of a date's numbers is which. In India the day comes first, unless the chat shows it can't. */
function orderOf(found: Found[]): 'DMY' | 'MDY' | 'YMD' {
  if (found.some((f) => f.date[0] > 31)) return 'YMD';
  if (found.some((f) => f.date[0] > 12)) return 'DMY';
  return found.some((f) => f.date[1] > 12) ? 'MDY' : 'DMY';
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** The people's messages in a chat, oldest first. `more`: older ones that weren't kept. */
export function readChat(text: string): { messages: ChatMessage[]; more: number } {
  const found = messagesIn(text);
  const order = orderOf(found);
  const messages = found.flatMap(({ date, hour, minute, rest, lines }): ChatMessage[] => {
    const sender = /^([^:]{1,100}): ?/.exec(rest);
    if (!sender || OWN_LINE.test(sender[1])) return [];
    const body = [rest.slice(sender[0].length), ...lines]
      .map((line) => line.trimEnd())
      .filter((line) => !NOT_TEXT.test(line.trim()))
      .join('\n')
      .replace(EDITED, '')
      .trim();
    if (!body) return [];
    const [a, b, c] = date;
    const [y, m, d] = order === 'YMD' ? [a, b, c] : order === 'DMY' ? [c, b, a] : [c, a, b];
    const at = `${y < 100 ? 2000 + y : y}-${pad(m)}-${pad(d)}T${pad(hour)}:${pad(minute)}`;
    return Number.isNaN(Date.parse(`${at}:00Z`)) ? [] : [{ at, text: body }];
  });
  const kept = messages.slice(-IMPORT_LIMITS.messages);
  return { messages: kept, more: messages.length - kept.length };
}
