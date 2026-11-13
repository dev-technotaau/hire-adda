/**
 * Company names as people type them (12 Nov 2026): one company however its
 * legal form, spacing, punctuation, accents or case are written.
 *   "NIVEA India Pvt. Ltd." = "Nivea India Private Limited" = "nivea india"
 *   "JP Morgan" = "J.P. Morgan" = "JPMorgan"
 *   "Euronext N.V." = "Euronext", "AT&T" = "AT and T"
 * A name's core leaves out the words that describe a business rather than
 * name it: "Principal Global Services" → "Principal", "ZB Global Services
 * India" → "ZB", "ARJ Associate" → "ARJ".
 *
 * Used by the job search to tell when the words typed name a company
 * (services/company-names.ts): its jobs come first, and a company with none
 * open says so.
 */

/** Legal forms, written after a name: "Pvt. Ltd.", "(P) Limited", "Inc.", "N.V."… */
const LEGAL_WORDS = new Set([
  'private',
  'pvt',
  'limited',
  'ltd',
  'p',
  'pte',
  'pty',
  'sdn',
  'bhd',
  'co',
  'company',
  'inc',
  'incorporated',
  'llc',
  'llp',
  'lp',
  'plc',
  'corp',
  'corporation',
  'gmbh',
  'ag',
  'sa',
  'nv',
  'bv',
  'spa',
  'srl',
  'sarl',
  'sas',
  'ab',
  'oy',
  'oyj',
  'asa',
  'kk',
  'opc',
  'ltda',
  'ulc',
  // "… and Company", "… & Co."
  'and',
]);

/**
 * Words that describe a business rather than name it, when they end a name:
 * where it is, what it does in general, what kind of firm. Not words that can
 * be the name itself ("Bank", "Digital", "Motors"): "Yes Bank" stays itself.
 */
const DESCRIPTIVE_WORDS = new Set([
  'india',
  'global',
  'worldwide',
  'international',
  'services',
  'service',
  'solutions',
  'solution',
  'technologies',
  'technology',
  'tech',
  'infotech',
  'software',
  'systems',
  'labs',
  'lab',
  'group',
  'holdings',
  'enterprises',
  'enterprise',
  'industries',
  'consulting',
  'consultancy',
  'consultants',
  'ventures',
  'associates',
  'associate',
  'partners',
]);

/** A web address's ending, as some names carry it ("Amazon.com", "Booking.com") */
const DOMAIN_ENDING = /\.(?:com|in|io|ai|co|net|org|app)\b/giu;

/** The name's words: no accents, case, dots, legal form, "the" or "and". */
function nameWords(name: string): string[] {
  const words = name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(DOMAIN_ENDING, '')
    // "J.P." is "JP", "N.V." is "NV", "McDonald's" is "McDonalds"
    .replace(/[.'’]/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  // "and" or "&" between words: "Johnson & Johnson" = "Johnson and Johnson"
  const kept = words.filter((word, i) => i === 0 || word !== 'and');
  if (kept.length > 1 && kept[0] === 'the') kept.shift();
  while (kept.length > 1 && LEGAL_WORDS.has(kept[kept.length - 1])) kept.pop();
  return kept;
}

/**
 * The core: the words left once the describing ones that end the name are
 * gone, with any legal form among them ("Mercari, Inc. (India)" → "Mercari").
 */
function coreWords(words: string[]): string[] {
  const core = [...words];
  while (core.length > 1) {
    const last = core[core.length - 1];
    if (!DESCRIPTIVE_WORDS.has(last) && !LEGAL_WORDS.has(last)) break;
    core.pop();
  }
  return core;
}

export interface CompanyNameKeys {
  /** The whole name, run together: "niveaindia", "jpmorganchase" */
  full: string;
  /** Its core, run together: "nivea", "principal" (the same as `full` when nothing describes) */
  core: string;
}

/** A name's keys, or null for a name of no letters or digits. */
export function companyNameKeys(name: string): CompanyNameKeys | null {
  if (typeof name !== 'string') return null;
  const words = nameWords(name.slice(0, 200));
  if (words.length === 0) return null;
  return { full: words.join(''), core: coreWords(words).join('') };
}

/**
 * Whether the words typed name the company: the whole name or its core,
 * however written ("Nivea", "NIVEA India Private Limited", "Principal Global",
 * "ARJ Associates" for "ARJ ASSOCIATE").
 */
export function namesCompany(typed: CompanyNameKeys, company: CompanyNameKeys): boolean {
  return (
    typed.full === company.full ||
    typed.full === company.core ||
    // Both shortened to the same core: "Principal Global" for "Principal Global Services"
    (typed.core !== typed.full && typed.core === company.core)
  );
}

/** Two or more words typed, run together, and the words left beside them. */
export interface JoinedNameForm {
  /** "jpmorgan" */
  form: string;
  /** The other words typed ("analyst" in "jp morgan analyst") */
  rest: string[];
}

/**
 * The words typed, run together in pairs and as a whole, for names written
 * without their spaces: "jp morgan" → "jpmorgan" (and "j p morgan" →
 * "jpmorgan"). Joins of 4 characters or more, from 2 to 4 words of letters
 * and digits; nothing for anything else.
 */
export function joinedNameForms(words: string[]): JoinedNameForm[] {
  if (words.length < 2 || words.length > 4) return [];
  if (!words.every((w) => /^[\p{L}\p{N}]+$/u.test(w))) return [];
  const parts = words.map((w) => w.toLowerCase());
  const forms = new Map<string, JoinedNameForm>();
  const add = (form: string, rest: string[]) => {
    if (form.length >= 4 && !forms.has(form)) forms.set(form, { form, rest });
  };
  for (let i = 0; i < parts.length - 1; i++) {
    add(parts[i] + parts[i + 1], [...parts.slice(0, i), ...parts.slice(i + 2)]);
  }
  if (parts.length > 2) add(parts.join(''), []);
  return [...forms.values()];
}
