/**
 * Suggestion lists: what a value is, however it's written (11 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The lists behind every typed field (skills, places, job titles, schools…)
 * keep one entry per value per list. Two spellings are the same entry when
 * they differ only in letter case, accents, spacing, commas or the kind of
 * dash or quote ("Pune, Maharashtra" = "pune maharashtra"). Anything more
 * ("ReactJS" and "React") is another spelling an admin merges, or one of the
 * starter aliases (data/skill-aliases.ts).
 *
 * People's values become entries only when they look like a value: never an
 * email address, a phone number, a link, numbers on their own or a sentence.
 */

/** The lists, by key: the categories the suggest endpoint serves. */
export const SUGGESTION_LISTS = {
  skill: { label: 'Skills', short: true },
  job_title: { label: 'Job titles', short: false },
  role_category: { label: 'Roles & designations', short: false },
  location: { label: 'Places', short: false },
  company: { label: 'Companies & organisations', short: false },
  industry: { label: 'Industries', short: false },
  sub_industry: { label: 'Sub-industries', short: false },
  department: { label: 'Departments', short: false },
  institution: { label: 'Colleges & universities', short: false },
  school: { label: 'Schools', short: false },
  degree: { label: 'Degrees', short: false },
  field_of_study: { label: 'Branches & specialisations', short: false },
  certification: { label: 'Certifications', short: false },
  test_score: { label: 'Tests & exams', short: false },
  language: { label: 'Languages', short: true },
  benefit: { label: 'Benefits & perks', short: false },
  core_value: { label: 'Core values', short: false },
  erg: { label: 'Employee resource groups', short: false },
  investor: { label: 'Investors', short: false },
  product_service: { label: 'Products & services', short: false },
  professional_org: { label: 'Professional bodies', short: false },
  publisher: { label: 'Publishers', short: false },
  volunteer_cause: { label: 'Volunteer causes', short: false },
  hobby: { label: 'Hobbies', short: true },
  interest: { label: 'Interests', short: true },
  nationality: { label: 'Nationalities', short: true },
  country: { label: 'Countries', short: true },
  indian_state: { label: 'Indian states', short: true },
  visa_status: { label: 'Visa & work permits', short: false },
  revenue_range: { label: 'Revenue ranges', short: true },
} as const satisfies Record<string, { label: string; short: boolean }>;

export type SuggestionList = keyof typeof SUGGESTION_LISTS;

export const SUGGESTION_LIST_KEYS = Object.keys(SUGGESTION_LISTS) as SuggestionList[];

export function isSuggestionList(value: unknown): value is SuggestionList {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(SUGGESTION_LISTS, value);
}

/** The longest value a list takes: short words, or names that run long. */
export const maxLengthOf = (list: string) =>
  isSuggestionList(list) && SUGGESTION_LISTS[list].short ? 60 : 120;

/** More words than this is a sentence, not a value. */
const MAX_WORDS = 15;

const DASHES = /[‐-―−]/g;
const SINGLE_QUOTES = /[‘’‚‛′]/g;
const DOUBLE_QUOTES = /[“”„‟″]/g;

/**
 * A value as it's kept and offered: trimmed, one space between words, the
 * typographic dashes and quotes as plain ones. Letter case is left as typed.
 */
export function cleanSuggestionText(text: string): string {
  return text
    .normalize('NFKC')
    .replace(DASHES, '-')
    .replace(SINGLE_QUOTES, "'")
    .replace(DOUBLE_QUOTES, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The same value however it's written: lower case, no accents, commas and
 * runs of spaces as one space. Unique per list (SuggestionEntry.key).
 */
export function suggestionKeyOf(text: string): string {
  return cleanSuggestionText(text)
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[\s,]+/g, ' ')
    .trim();
}

const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]{2,}/;
// A link someone pasted: a scheme, "www.", or a domain with a path after it.
// A bare "Booking.com" or "ASP.NET" is a name, not a link.
const LINK = /[a-z][a-z0-9+.-]*:\/\/|\bwww\.|[a-z0-9-]+\.[a-z]{2,}\/\S/i;
/** Runs of digits with spaces, dots, dashes or brackets between them */
const DIGIT_RUN = /\+?\d[\d\s().-]*\d/g;
/** A phone number has at least this many digits (an Indian mobile has 10) */
const PHONE_DIGITS = 10;

/** A control character (a tab, a new line, a NUL…) */
const hasControl = (value: string) =>
  [...value].some((ch) => {
    const code = ch.charCodeAt(0);
    return code < 32 || code === 127;
  });

/**
 * Why a value someone typed can't become an entry, or null when it can: an
 * email address, a phone number, a link, numbers or symbols on their own, a
 * sentence, or too short or too long for its list. Entries already in a list
 * are matched whatever they look like; this only keeps new ones out.
 */
export function junkReason(text: string, list: string): string | null {
  const value = cleanSuggestionText(text);
  if (value.length < 2) return 'too short';
  if (value.length > maxLengthOf(list)) return 'too long';
  if (hasControl(value)) return 'has control characters';
  if (EMAIL.test(value)) return 'an email address';
  if (LINK.test(value)) return 'a link';
  for (const run of value.match(DIGIT_RUN) ?? []) {
    if (run.replace(/\D/g, '').length >= PHONE_DIGITS) return 'a phone number';
  }
  if (!/\p{L}/u.test(value)) return 'numbers or symbols only';
  if (value.split(' ').length > MAX_WORDS) return 'a sentence, not a value';
  return null;
}
