/**
 * PII scrubbing before anything is stored, indexed, logged or excerpted
 * (master §10.3, rule L14).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Indian mobile and landline numbers, email addresses, WhatsApp and Telegram
 * links, "Contact: {Name}" / "HR: {Name}" lines, Aadhaar-like 12-digit numbers
 * and PAN-like strings are replaced with a pointer to the apply link, and the
 * job is flagged PII_SCRUBBED. External jobs' contact fields always stay
 * empty: candidates apply through the source.
 */

export const PII_REPLACEMENT = '[contact details removed — use the apply link]';

interface PiiPattern {
  kind: string;
  re: RegExp;
}

const PATTERNS: PiiPattern[] = [
  // Messaging links first, so the number inside a wa.me link goes with it.
  {
    kind: 'MESSAGING_LINK',
    re: /\b(?:https?:\/\/)?(?:wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com|t\.me|telegram\.me)\/[^\s<>"')]*/gi,
  },
  { kind: 'EMAIL', re: /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi },
  // Mobiles: 10 digits from 6-9, optionally +91 / 91 / 0, spaced or dashed.
  {
    kind: 'PHONE',
    re: /(?<![\d₹$])(?:\+?91[\s.-]?|0)?[6-9]\d{2}[\s.-]?\d{3}[\s.-]?\d{4}(?![\d%])/g,
  },
  // Landlines with an STD code: 0 + 2–4 digits, then 6–8 digits.
  { kind: 'PHONE', re: /(?<![\d₹$])0\d{2,4}[\s-]\d{6,8}(?!\d)/g },
  // Aadhaar-like: 12 digits, grouped 4-4-4 or run together (never starting 0 or 1).
  { kind: 'AADHAAR', re: /(?<![\d₹$,.])\d{4}[\s-]\d{4}[\s-]\d{4}(?![\d,.])/g },
  { kind: 'AADHAAR', re: /(?<![\d₹$,.])[2-9]\d{11}(?![\d,.])/g },
  { kind: 'PAN', re: /\b[A-Z]{5}\d{4}[A-Z]\b/g },
];

/**
 * "Contact: Ravi Kumar", "HR contact - Mr. Shah", "Send your CV to: …",
 * "Call: 98…". The value must start like a name, a title or contact details,
 * so a department line such as "HR - Recruitment operations" is left alone.
 */
/** A case-insensitive pattern for a phrase, as character classes (the regex itself is case-sensitive). */
function ci(phrase: string): string {
  return phrase
    .split('')
    .map((ch) => (/[a-z]/i.test(ch) ? `[${ch.toLowerCase()}${ch.toUpperCase()}]` : ch))
    .join('');
}
const CONTACT_LINE = new RegExp(
  '(^|\\n|<br\\s*\\/?>|<p>|<li>)\\s*(?:<[^>]+>\\s*)*' +
    `(?:${ci('contact')}(?:\\s+${ci('person')})?|${ci('hr')}\\s+(?:${ci('contact')}|${ci('name')}|${ci('person')}|${ci('manager')})` +
    `|${ci('reach')}\\s+${ci('out')}\\s+${ci('to')}|${ci('send')}\\s+(?:${ci('your')}\\s+)?(?:${ci('cv')}|${ci('resume')}|${ci('profile')})s?\\s+${ci('to')}` +
    `|${ci('call')}|${ci('whats')}\\s?${ci('app')})` +
    `\\s*(?:${ci('us')}\\s+)?(?:${ci('on')}\\s+|${ci('at')}\\s+)?[:\\-–]\\s*` +
    // The value starts like a name, a title or contact details.
    '(?=(?:[Mm]r|[Mm]s|[Mm]rs|[Dd]r)\\.?\\s|[A-Z][a-z]|[+\\d]|[A-Za-z0-9._%+-]+@)[^\\n<]{2,120}',
  'g'
);

export interface ScrubResult {
  text: string;
  scrubbed: boolean;
  kinds: string[];
}

/** Scrub PII from text or HTML. */
export function scrubPii(input: string): ScrubResult {
  if (!input) return { text: input, scrubbed: false, kinds: [] };
  const kinds = new Set<string>();
  let text = input.replace(CONTACT_LINE, (_match, lead: string) => {
    kinds.add('CONTACT_LINE');
    return `${lead}${PII_REPLACEMENT}`;
  });
  for (const { kind, re } of PATTERNS) {
    text = text.replace(re, () => {
      kinds.add(kind);
      return PII_REPLACEMENT;
    });
  }
  // Runs of the replacement collapse into one.
  const escaped = PII_REPLACEMENT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  text = text.replace(new RegExp(`(${escaped})(?:[\\s,;/|]*${escaped})+`, 'g'), '$1');
  return { text, scrubbed: kinds.size > 0, kinds: [...kinds] };
}
