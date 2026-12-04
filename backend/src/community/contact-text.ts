import * as cheerio from 'cheerio';
import { asRead } from './plain-text';
import { textOf } from './text';

/**
 * Phone numbers and emails in a post's text (PLAN.md D2, D10).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * With one-tap contact, a post's contact details are sent only when someone
 * taps Show contact: never in the page, its code, search, previews or feeds.
 * That covers details typed in the text too. Public HTML has them replaced
 * by a chip (`HIDDEN_HTML`) that shows the details when tapped; plain text
 * has `HIDDEN_TEXT` instead.
 *
 * Detection is by pattern, so it errs towards hiding: a ten-digit reference
 * number can be hidden too. A pay range written "60000-90000" isn't. It
 * looks through fancy letters, digits in any script and invisible
 * characters (plain-text.ts).
 */

export type ContactKind = 'PHONE' | 'EMAIL';

export interface FoundContact {
  kind: ContactKind;
  /** As it's read: in plain letters and digits, with an email in one piece */
  text: string;
  /** Where it is in the text as typed (-1: it's a link) */
  index: number;
  end: number;
}

export const HIDDEN_TEXT = '[contact hidden]';
/** The chip the website draws; tapping it shows the contact details */
export const HIDDEN_HTML = '<span data-contact-hidden="">Show contact</span>';

/**
 * What people put between digits: up to two spaces or marks (with WhatsApp's
 * bold or italic marks round them), or a dash with spaces round it.
 */
const SEP = '(?:[*_~]{0,2}[\\s.()\\-]{0,2}[*_~]{0,2}|\\s{1,2}-\\s{1,2})';
/** Not part of a longer number or an amount of money */
const START = '(?<![\\d₹$€£]|[₹$€£]\\s|\\d[,.])';

/*
 * Every part has a limit (an email's own: 64 characters, then 63 for each
 * part after the @). Without them, a long run of text with no spaces takes
 * seconds to search, and this runs every time a post is shown.
 */
const EMAIL = /[a-z0-9._%+-]{1,64}@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63})+/gi;

const NAME = '(?<![a-z0-9._%+-])[a-z0-9._%+-]{1,64}';
const PART = '[a-z0-9-]{1,63}';
/** Free mail, so it's an email even when spaces split it up */
const MAIL = '(?:gmail|yahoo|ymail|hotmail|outlook|rediffmail|icloud)';
const ENDING = '(?:com|co\\.in|co|in|org|net|info|biz|io|edu|gov|jobs)(?![a-z0-9-])';
/** "[at]" or "(@)", and "[dot]" or "(.)" */
const AT = '\\s{0,3}[[({]\\s{0,3}(?:at|@)\\s{0,3}[\\])}]\\s{0,3}';
const DOT = '\\s{0,3}[[({]\\s{0,3}(?:dot|\\.)\\s{0,3}[\\])}]\\s{0,3}';

/** Emails with spaces in them. "Apply @ abc.com" and "Interview @ 10.30" aren't any. */
const SPLIT_EMAILS: readonly RegExp[] = [
  // "ravi @ gmail . com"
  `${NAME}\\s{0,2}@\\s{0,2}${MAIL}\\s{0,2}\\.\\s{0,2}${ENDING}`,
  // "hr@ abc.com"
  `${NAME}@\\s{1,2}(?:${PART}\\.){1,4}${ENDING}`,
  // "hr @abc.com", "ravi.kumar @ abc.com": anything else before the space could be a word
  `(?<![a-z0-9._%+-])(?:hrd?|[a-z][a-z0-9]{0,30}[._][a-z0-9._]{0,30}[a-z0-9])\\s{1,2}@\\s{0,2}(?:${PART}\\.){1,4}${ENDING}`,
  // "hr@abc . com", "hr@abc(.)com", "hr@abc dot com"
  `${NAME}@${PART}(?:\\s{1,2}\\.\\s{0,2}|\\.\\s{1,2}|${DOT}|\\s{1,2}dot\\s{1,2})${ENDING}`,
  // "ravi@gmail"
  `${NAME}@${MAIL}(?![a-z0-9-])`,
].map((pattern) => new RegExp(pattern, 'gi'));

const SPELT_EMAILS: readonly RegExp[] = [
  // "ravi [at] gmail [dot] com", "ravi(@)gmail.com"
  `${NAME}${AT}${PART}(?:(?:${DOT}|\\s{0,3}\\.\\s{0,3})${PART})+`,
  // "ravi at gmail dot com", "ravi at gmail.com"
  `${NAME}\\s{1,2}at\\s{1,2}(?:${PART}\\s{1,2}dot\\s{1,2}|${MAIL}\\.)${ENDING}`,
].map((pattern) => new RegExp(pattern, 'gi'));

const BRACKETED_AT = new RegExp(AT, 'i');
const ANY_DOT = new RegExp(`${DOT}|\\s+dot\\s+`, 'gi');

/** "hr [at] abc [dot] com" and "hr @ abc . com" as "hr@abc.com" */
function inOnePiece(email: string): string {
  const joined = email.replace(BRACKETED_AT, '@');
  return (joined.includes('@') ? joined : joined.replace(/\s+at\s+/i, '@'))
    .replace(ANY_DOT, '.')
    .replace(/\s+/g, '');
}

/**
 * Addresses that open a chat with someone, by their number or a short code.
 * A group's invite or a channel is a link, not a contact.
 */
const CHAT =
  '(?:www\\.)?(?:wa\\.me/(?:\\+?\\d|c/|message/|qr/)|wa\\.link/' +
  '|(?:api|web)\\.whatsapp\\.com/(?:message/|send/?\\?[^\\s<>"\')]*phone=)' +
  '|t\\.me/\\+\\d{8}|signal\\.me/#p/)';
const CHAT_LINK = new RegExp(`(?<![\\w.-])(?:https?://)?${CHAT}[^\\s<>"')]*`, 'gi');

const PHONES: readonly RegExp[] = [
  // Indian mobiles: ten digits from 6 to 9, however they're spaced, after +91, 91 or 0
  new RegExp(
    `${START}(?:(?:\\+|00)?91${SEP}|0${SEP})?[6-9](?:${SEP}\\d){9}(?!\\d|[,.]\\d|\\s?%)`,
    'g'
  ),
  // International: + or 00, then a country code
  new RegExp(`${START}(?:\\+|00)${SEP}[1-9](?:${SEP}\\d){7,13}(?!\\d)`, 'g'),
  // Landlines: an STD code that starts with 0, then the number
  new RegExp(`${START}\\(?0\\d{2,4}\\)?[\\s\\-]{1,3}\\d{3,4}${SEP}\\d{3,4}(?!\\d)`, 'g'),
  // Toll-free
  new RegExp(`${START}1800${SEP}\\d{3}${SEP}\\d{3,4}(?!\\d)`, 'g'),
];

/** "60000-90000": two round amounts are pay, not a number. */
function looksLikePay(text: string): boolean {
  const parts = text.split(/\D+/).filter(Boolean);
  return parts.length === 2 && parts.every((p) => p.length >= 4 && Number(p) % 100 === 0);
}

/** Every one in a text exactly as it's given, none overlapping. */
function search(text: string): FoundContact[] {
  const found: FoundContact[] = [];
  const add = (
    kind: ContactKind,
    patterns: readonly RegExp[],
    skip?: (match: string) => boolean
  ) => {
    for (const pattern of patterns) {
      for (const { 0: match, index } of text.matchAll(pattern)) {
        const end = index + match.length;
        if (skip?.(match) || found.some((f) => index < f.end && end > f.index)) continue;
        found.push({ kind, text: kind === 'EMAIL' ? inOnePiece(match) : match, index, end });
      }
    }
  };
  add('PHONE', [CHAT_LINK]);
  if (text.includes('@')) add('EMAIL', [EMAIL, ...SPLIT_EMAILS]);
  if (/(?:^|[^a-z])at(?![a-z])|[[({]\s{0,3}@/i.test(text)) add('EMAIL', SPELT_EMAILS);
  add('PHONE', PHONES, looksLikePay);
  return found;
}

/** Every phone number and email in a plain text, in order, none overlapping. */
export function findContacts(text: string): FoundContact[] {
  if (!text) return [];
  const read = asRead(text);
  const found = search(read.text).map((f) => ({ ...f, ...read.place(f.index, f.end) }));
  // As typed too: a circled number right after one reads as more of its digits
  if (read.text !== text) found.push(...search(text));
  found.sort((a, b) => a.index - b.index || b.end - a.end);
  const out: FoundContact[] = [];
  for (const f of found) {
    const last = out[out.length - 1];
    if (last && f.index < last.end) last.end = Math.max(last.end, f.end);
    else out.push(f);
  }
  return out;
}

export const hasContact = (text: string): boolean => findContacts(text).length > 0;

/** A plain text with its contact details hidden. */
export function maskText(text: string): string {
  let out = '';
  let at = 0;
  for (const f of findContacts(text)) {
    out += text.slice(at, f.index) + HIDDEN_TEXT;
    at = f.end;
  }
  return out + text.slice(at);
}

/**
 * A short text (a label, a role, a place) without its contact details, as
 * filters name it: "Telecaller (98765 43210)" is "Telecaller". Filters are in
 * the page before anyone taps Show contact.
 */
export function withoutContact(text: string): string {
  const masked = maskText(text);
  if (masked === text) return text;
  return masked
    .split(HIDDEN_TEXT)
    .join(' ')
    .replace(/[([{]\s*[)\]}]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,:;|/.&+-]+|[\s,:;|/.&+@([{-]+$/g, '');
}

const CONTACT_HREF = new RegExp(`^(?:mailto:|tel:|sms:|whatsapp:|(?:https?:)?//${CHAT})`, 'i');

/**
 * Whether a link is itself a contact detail: it opens a chat, a call or an
 * email to someone (typed with or without its https://).
 */
export const isContactLink = (raw: string): boolean => {
  const url = raw.trim();
  return CONTACT_HREF.test(url) || CONTACT_HREF.test(`https://${url}`);
};

/** Whether it opens a WhatsApp chat. */
export const isWhatsAppLink = (raw: string): boolean =>
  isContactLink(raw) && /wa\.(?:me|link)\/|whatsapp\.com\/|^whatsapp:/i.test(raw);

/** Elements whose text is one piece: a number split by formatting is still one */
const BLOCKS = 'p, li, h2, h3, h4, blockquote, pre';

const escapeText = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** A text as HTML, its contact details as chips. */
function chipped(text: string): string {
  let out = '';
  let at = 0;
  for (const f of findContacts(text)) {
    out += escapeText(text.slice(at, f.index)) + HIDDEN_HTML;
    at = f.end;
  }
  return out + escapeText(text.slice(at));
}

type Nodes = ReturnType<cheerio.CheerioAPI>;

/**
 * Cleaned HTML with its contact details replaced by chips: in links, in the
 * text, and where formatting splits one (a number with its middle in bold).
 * A block where formatting would still give one away loses its formatting.
 * So does the whole text, if one would still be readable across its blocks.
 */
export function maskHtml(html: string): string {
  if (!html || contactsInHtml(html).length === 0) return html;
  const $ = cheerio.load(html, null, false);

  $('a').each((_i, el) => {
    const a = $(el);
    if (CONTACT_HREF.test(a.attr('href') ?? '') || hasContact(a.text())) {
      a.replaceWith(HIDDEN_HTML);
    }
  });

  const maskTextIn = (parent: Nodes) => {
    parent.contents().each((_i, node) => {
      if (node.type === 'text') {
        if (hasContact(node.data)) $(node).replaceWith(chipped(node.data));
      } else if (node.type === 'tag' && $(node).attr('data-contact-hidden') === undefined) {
        maskTextIn($(node));
      }
    });
  };
  maskTextIn($.root() as Nodes);

  // What formatting split: "98<b>765</b>43210"
  $(BLOCKS).each((_i, el) => {
    const block = $(el);
    if (block.find(BLOCKS).length > 0) return;
    const copy = block.clone();
    copy.find('[data-contact-hidden]').replaceWith(' … ');
    copy.find('br').replaceWith('\n');
    const text = copy.text();
    if (hasContact(text)) block.html(chipped(text).replace(/\n/g, '<br>'));
  });
  const masked = $.html();
  if (contactsInHtml(masked).length === 0) return masked;

  // Such as "98765" and "43210" in two paragraphs, or formatting outside any block
  const plain = textOf(masked.split(HIDDEN_HTML).join(HIDDEN_TEXT));
  const safe = chipped(plain).split(HIDDEN_TEXT).join(HIDDEN_HTML);
  return `<p>${safe.replace(/\n/g, '<br>')}</p>`;
}

/** The contact details in a piece of cleaned HTML, its links included. */
export function contactsInHtml(html: string): FoundContact[] {
  if (!html) return [];
  const links = [...html.matchAll(/href="([^"]*)"/gi)]
    .map((m) => m[1].replace(/&amp;/g, '&'))
    .filter((href) => CONTACT_HREF.test(href))
    .map(
      (href): FoundContact => ({
        kind: /^mailto:/i.test(href) ? 'EMAIL' : 'PHONE',
        text: href,
        index: -1,
        end: -1,
      })
    );
  return [...findContacts(textOf(html)), ...links];
}
