import catalog from '../data/benefits-catalog.json';

/**
 * What an employer offers (28 Nov 2026; docs/benefits-and-job-fields/PLAN.md):
 * a fixed catalogue of 15 groups and 141 items, for the company as a whole
 * (CompanyProfile.benefitItems) and for one job (JobPost.benefitItems), and
 * the candidate's own list of what matters to them
 * (CandidateProfile.preferredBenefits).
 *
 * The catalogue lives in data/benefits-catalog.json. The frontend keeps the
 * same file (frontend/src/lib/benefits-catalog.json) beside its icons, and
 * both sides' tests check the two are equal.
 */

export interface BenefitGroup {
  key: string;
  label: string;
}

export interface BenefitDef {
  key: string;
  group: string;
  label: string;
  /** Other ways people write it: to fold old chips in and read imported jobs */
  aliases: string[];
}

/**
 * One item as stored: a catalogue item `{ key, note? }`, or the employer's
 * own `{ key: 'custom', label, group, note? }`.
 */
export interface BenefitItem {
  key: string;
  label?: string;
  group?: string;
  note?: string;
}

export const CUSTOM_BENEFIT = 'custom';

export const BENEFIT_LIMITS = {
  /** Items on one company or job */
  items: 60,
  /** An employer's own item's name */
  label: 60,
  /** The note on any item ("₹5 lakh cover") */
  note: 80,
  /** The benefits a candidate marks as mattering to them */
  preferred: 10,
} as const;

export const BENEFIT_GROUPS: readonly BenefitGroup[] = catalog.groups;
export const BENEFITS: readonly BenefitDef[] = catalog.items;

const BY_KEY = new Map(BENEFITS.map((b) => [b.key, b]));
const GROUP_KEYS = new Set(BENEFIT_GROUPS.map((g) => g.key));
const CATALOG_ORDER = new Map(BENEFITS.map((b, i) => [b.key, i]));
const PRIORITY = new Map(catalog.priority.map((key, i) => [key, i]));

/**
 * Work from home, hybrid and work from anywhere: a job's Work Mode says those,
 * so no job lists them, and a company's don't show on its jobs.
 */
export const JOB_EXCLUDED_BENEFITS: ReadonlySet<string> = new Set(catalog.jobExcluded);

/** The job search's Benefits filter: what candidates look for first */
export const JOB_FILTER_BENEFITS: readonly string[] = catalog.jobFilter;

export function benefitDef(key: string): BenefitDef | undefined {
  return BY_KEY.get(key);
}

export function isBenefitKey(key: unknown): key is string {
  return typeof key === 'string' && BY_KEY.has(key);
}

export function isBenefitGroup(group: unknown): group is string {
  return typeof group === 'string' && GROUP_KEYS.has(group);
}

/** An item a job may list (and a candidate may ask for): not a work mode */
export function isJobBenefitKey(key: unknown): key is string {
  return isBenefitKey(key) && !JOB_EXCLUDED_BENEFITS.has(key);
}

/**
 * A spelling as items are matched: accents, case, apostrophes and punctuation
 * set aside, "&" read as "and" ("Snacks & Beverages" = "snacks and beverages").
 */
export function benefitText(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9+]+/g, ' ')
    .trim();
}

/** Every spelling of every item, to its key */
const SPELLINGS = new Map<string, string>();
for (const b of BENEFITS) {
  for (const spelling of [b.label, ...b.aliases]) SPELLINGS.set(benefitText(spelling), b.key);
}

/** Suggestions from the old chip list that are nobody's item: their group */
const CUSTOM_ONLY = new Map(catalog.customOnly.map((c) => [benefitText(c.label), c.group]));

/** The catalogue item a typed name is, if any ("Cab Facility" → cab_pickup_drop) */
export function matchBenefitKey(text: string): string | null {
  if (typeof text !== 'string') return null;
  return SPELLINGS.get(benefitText(text)) ?? null;
}

/**
 * The group an employer's own item most likely belongs in, for an old entry
 * that matched no item: a word in it ("Patent Bonus" → Pay & bonus), else
 * Culture & inclusion. The employer sees it in the picker and can move it.
 */
export function guessBenefitGroup(text: string): string {
  const spelled = benefitText(text);
  const known = CUSTOM_ONLY.get(spelled);
  if (known) return known;
  const words = new Set(spelled.split(' '));
  for (const [group, hints] of Object.entries(catalog.groupHints)) {
    if (hints.some((hint) => words.has(hint))) return group;
  }
  return catalog.fallbackGroup;
}

/** The group a perks-by-category heading names ("Health & Wellness" → health) */
function groupForCategory(category: string): string | null {
  const spelled = benefitText(category);
  if (!spelled) return null;
  for (const g of BENEFIT_GROUPS) if (benefitText(g.label) === spelled) return g.key;
  const guessed = guessBenefitGroup(category);
  return guessed === catalog.fallbackGroup && !spelled.split(' ').includes('culture')
    ? null
    : guessed;
}

const clip = (text: string, max: number) => text.replace(/\s+/g, ' ').trim().slice(0, max);

/** A stored item's identity: its key, or for the employer's own, its name in its group */
export function benefitIdentity(item: BenefitItem): string {
  return item.key === CUSTOM_BENEFIT
    ? `custom:${item.group ?? ''}:${benefitText(item.label ?? '')}`
    : item.key;
}

/**
 * A list as it's stored: catalogue items as `{ key, note? }`, the employer's
 * own as `{ key: 'custom', label, group, note? }`, names and notes trimmed and
 * cut to their limits, unknown keys and repeats dropped, at most 60. For a job
 * the work-mode items go (its Work Mode says those). An own item whose name is
 * a catalogue item's becomes that item.
 */
export function cleanBenefitItems(input: unknown, opts: { forJob?: boolean } = {}): BenefitItem[] {
  if (!Array.isArray(input)) return [];
  const out: BenefitItem[] = [];
  const seen = new Set<string>();
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue;
    const { key, label, group, note } = raw as Record<string, unknown>;
    const noteText = typeof note === 'string' ? clip(note, BENEFIT_LIMITS.note) : '';
    let item: BenefitItem | null = null;
    if (key === CUSTOM_BENEFIT) {
      const name = typeof label === 'string' ? clip(label, BENEFIT_LIMITS.label) : '';
      if (!name || !isBenefitGroup(group)) continue;
      const matched = matchBenefitKey(name);
      item = matched ? { key: matched } : { key: CUSTOM_BENEFIT, label: name, group };
    } else if (isBenefitKey(key)) {
      item = { key };
    }
    if (!item) continue;
    if (opts.forJob && JOB_EXCLUDED_BENEFITS.has(item.key)) continue;
    const id = benefitIdentity(item);
    if (seen.has(id)) continue;
    seen.add(id);
    if (noteText) item.note = noteText;
    out.push(item);
    if (out.length >= BENEFIT_LIMITS.items) break;
  }
  return out;
}

/**
 * What an employer typed before the catalogue, as items: each chip ("Benefits
 * & Perks", a job's perks) and each perk by category matched to an item by its
 * spelling, else kept as the employer's own item in the likeliest group (a
 * category's heading decides it when it names one), so nothing typed is lost.
 */
export function foldLegacyBenefits(
  chips: unknown,
  structured: unknown,
  opts: { forJob?: boolean } = {}
): BenefitItem[] {
  const raw: BenefitItem[] = [];
  const add = (name: unknown, group: string | null) => {
    if (typeof name !== 'string' || !name.trim()) return;
    const key = matchBenefitKey(name);
    raw.push(
      key
        ? { key }
        : {
            key: CUSTOM_BENEFIT,
            label: clip(name, BENEFIT_LIMITS.label),
            group: group ?? guessBenefitGroup(name),
          }
    );
  };
  if (Array.isArray(chips)) for (const chip of chips) add(chip, null);
  if (Array.isArray(structured)) {
    for (const entry of structured) {
      if (!entry || typeof entry !== 'object') continue;
      const { category, perks } = entry as { category?: unknown; perks?: unknown };
      const group = typeof category === 'string' ? groupForCategory(category) : null;
      if (Array.isArray(perks)) for (const perk of perks) add(perk, group);
    }
  }
  return cleanBenefitItems(raw, opts);
}

/**
 * A company's items as candidates see them: its list once it has one (an
 * empty list included: the employer cleared it), else what it typed before
 * the catalogue, folded in.
 */
export function companyBenefitItems(company: {
  benefitItems?: unknown;
  benefits?: unknown;
  structuredPerks?: unknown;
}): BenefitItem[] {
  if (Array.isArray(company.benefitItems)) return cleanBenefitItems(company.benefitItems);
  return foldLegacyBenefits(company.benefits, company.structuredPerks);
}

/**
 * A job's own items: its list once it has one, else its old perks folded in,
 * with the forms' two old tick boxes (accommodation, relocation assistance)
 * as their items.
 */
export function jobOwnBenefitItems(job: {
  benefitItems?: unknown;
  jobPerks?: unknown;
  accommodationProvided?: boolean | null;
  relocationAssistance?: boolean | null;
}): BenefitItem[] {
  if (Array.isArray(job.benefitItems)) return cleanBenefitItems(job.benefitItems, { forJob: true });
  const items = foldLegacyBenefits(job.jobPerks, null, { forJob: true });
  if (job.accommodationProvided) items.push({ key: 'accommodation' });
  if (job.relocationAssistance) items.push({ key: 'relocation_assistance' });
  return cleanBenefitItems(items, { forJob: true });
}

/**
 * Whether a job shows its company's items ("Also at {Company}"): never a
 * confidential job (they'd name the company) or an agency's job for a client
 * (they'd be the agency's, not the client's).
 */
export function jobShowsCompanyBenefits(job: {
  isConfidential?: boolean | null;
  clientCompanyName?: string | null;
}): boolean {
  return !job.isConfidential && !job.clientCompanyName?.trim();
}

/** The company's items a job shows: none when it mustn't, and never a work mode */
export function jobCompanyBenefitItems(
  job: { isConfidential?: boolean | null; clientCompanyName?: string | null },
  company: { benefitItems?: unknown; benefits?: unknown; structuredPerks?: unknown } | null
): BenefitItem[] {
  if (!company || !jobShowsCompanyBenefits(job)) return [];
  return companyBenefitItems(company).filter((item) => !JOB_EXCLUDED_BENEFITS.has(item.key));
}

/** The catalogue keys in a list (an employer's own items have none) */
export function benefitKeysOf(items: readonly BenefitItem[]): string[] {
  return [...new Set(items.map((i) => i.key).filter((key) => key !== CUSTOM_BENEFIT))];
}

/** The group an item is in: the catalogue's, or the one the employer chose */
export function benefitGroupOf(item: BenefitItem): string | undefined {
  if (item.key === CUSTOM_BENEFIT) return item.group;
  return BY_KEY.get(item.key)?.group;
}

/** An item's name: its catalogue name, or the employer's own */
export function benefitName(item: BenefitItem): string {
  if (item.key === CUSTOM_BENEFIT) return item.label ?? '';
  return BY_KEY.get(item.key)?.label ?? item.label ?? '';
}

/** The names of a list, in order: the job's `jobPerks` for API and webhook users */
export function benefitNames(items: readonly BenefitItem[]): string[] {
  return items.map(benefitName).filter(Boolean);
}

/**
 * Keys by what candidates look for first (health insurance, PF and ESI, cab,
 * meals, accommodation…), then the catalogue's order: job cards show the
 * first 3, the company page's overview the first 8.
 */
export function byBenefitPriority(keys: readonly string[]): string[] {
  const rank = (key: string) => PRIORITY.get(key) ?? 1000 + (CATALOG_ORDER.get(key) ?? 1000);
  return [...keys].sort((a, b) => rank(a) - rank(b));
}

/** A candidate's list as stored: known job items only, no repeats, at most 10 */
export function cleanPreferredBenefits(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const out: string[] = [];
  for (const key of input) {
    if (isJobBenefitKey(key) && !out.includes(key)) out.push(key);
    if (out.length >= BENEFIT_LIMITS.preferred) break;
  }
  return out;
}

// ── Reading imported jobs (D7) ───────────────────────────────────────────

/** Every spelling as a whole-word pattern, the longest first, for running text */
let SPELLING_PATTERN: RegExp | null = null;
function spellingPattern(): RegExp {
  if (SPELLING_PATTERN) return SPELLING_PATTERN;
  const spellings = [...SPELLINGS.keys()].sort((a, b) => b.length - a.length);
  const escaped = spellings.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  SPELLING_PATTERN = new RegExp(`(?:^|\\s)(${escaped.join('|')})(?=\\s|$)`, 'g');
  return SPELLING_PATTERN;
}

/**
 * The catalogue items a text names, in order, each once: for a "Benefits",
 * "Perks" or "What we offer" part of an imported job's description only,
 * never the rest of it (an insurance sales job says "insurance" everywhere).
 * A longer spelling wins over a shorter one inside it ("term life insurance",
 * not "life insurance"). Never a work mode.
 */
export function findBenefitKeysInText(text: string): string[] {
  if (typeof text !== 'string' || !text.trim()) return [];
  const spelled = benefitText(text);
  const found: string[] = [];
  const pattern = spellingPattern();
  pattern.lastIndex = 0;
  for (const match of spelled.matchAll(pattern)) {
    const key = SPELLINGS.get(match[1]);
    if (key && !JOB_EXCLUDED_BENEFITS.has(key) && !found.includes(key)) found.push(key);
  }
  return found;
}
