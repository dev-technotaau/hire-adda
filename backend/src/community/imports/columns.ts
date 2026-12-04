import { prisma } from '../../config/prisma';
import { FIELDS, labelKey, type MessageField } from '../message-labels';
import type { TableData } from './sources';

/**
 * What a sheet's columns can be (PLAN.md 6.7). One list is used to suggest
 * what each is, to read the rows (rows.ts) and to make the sample sheets
 * (samples.ts), so the samples are always read correctly.
 */

interface Column {
  name: string;
  /** Other headings people use for it, besides its name and smart fill's labels for the same thing */
  words?: string;
  /** Smart fill's labels for it (message-labels.ts) */
  fields?: readonly MessageField[];
  /** Several columns can be this one; what goes between their values */
  joins?: ', ' | '\n';
  /** In the sample sheets: a requirement's, and a social post's */
  sample?: string;
  social?: string;
}

const column = (c: Column): Column => c;

export const COLUMNS = {
  // ── Any post ──
  type: column({
    name: 'Type of post',
    words: 'type|post type|kind of post',
    sample: 'Requirement',
    social: 'Social',
  }),
  group: column({
    name: 'Group',
    words: 'post group|group id|group no|group number|same post',
    sample: 'A',
  }),
  message: column({
    name: 'Whole message',
    words:
      'message|whatsapp message|full message|requirement message|message text|job message|complete message',
  }),
  headline: column({
    name: 'Headline',
    words: 'heading|post title|post headline|subject',
    social: 'Five things to carry to every walk-in interview',
  }),
  text: column({
    name: 'Text',
    words:
      'post|post text|caption|content|introduction|intro|note|remark|remarks|comment|comments|other details|additional details|additional information|details|post content',
    joins: '\n',
    sample: 'We’re growing our field sales team.',
    social:
      'Take two printed copies of your resume, your ID, your certificates and a pen. Reach 20 minutes early.',
  }),
  pictures: column({
    name: 'Pictures',
    words:
      'picture|image|images|photo|photos|poster|picture name|picture file|image name|image file|photo name|photo file|file name',
    joins: ', ',
  }),
  labels: column({ name: 'Labels', words: 'label', joins: ', ', sample: 'Urgent' }),
  hashtags: column({
    name: 'Hashtags',
    words: 'hashtag|hash tag|hash tags|tag|tags',
    joins: ', ',
    sample: '#sales #noidajobs',
    social: '#interviewtips',
  }),
  publisher: column({
    name: 'Publisher',
    words: 'publisher name|published by|posted by|shared by',
  }),
  publisherLine: column({
    name: 'Line under the publisher',
    words: 'publisher title|publisher line',
  }),
  video: column({ name: 'Video link', words: 'video|youtube|youtube link|vimeo link' }),
  buttonText: column({ name: 'Button words', words: 'button|button text|button name' }),
  buttonLink: column({ name: 'Button link', words: 'button url' }),
  endsOn: column({
    name: 'End date',
    words:
      'end on|ends on|post end date|close date|expiry|expiry date|valid till|valid until|show until',
  }),
  source: column({
    name: 'Source (staff only)',
    words: 'source|source name|received from|came from|whatsapp group|group name',
  }),
  notes: column({
    name: 'Notes (staff only)',
    words: 'notes|private notes|private note|staff notes|internal notes',
    joins: '\n',
  }),

  // ── A requirement ──
  company: column({ name: 'Company', fields: ['company'], sample: 'ABC Foods' }),
  hideCompany: column({
    name: 'Hide the company’s name',
    words: 'hide company|hide company name|confidential|confidential company',
  }),
  industry: column({ name: 'Industry', fields: ['industry'], sample: 'Food and beverages' }),
  about: column({ name: 'About the company', fields: ['about'] }),
  website: column({ name: 'Company website', fields: ['website'] }),
  agency: column({ name: 'Agency', fields: ['agency'], words: 'agency name|consultant' }),
  reference: column({ name: 'Job ID', fields: ['reference'] }),

  // ── Each role ──
  title: column({
    name: 'Role',
    fields: ['title', 'wanted', 'profile'],
    words: 'role name|role title|vacancy name|job name',
    sample: 'Field Sales Executive',
  }),
  openings: column({ name: 'Openings', fields: ['openings'], sample: '5' }),
  department: column({ name: 'Department', fields: ['department'] }),
  places: column({
    name: 'Places',
    fields: ['place'],
    words: 'state|states|district|town',
    joins: ', ',
    sample: 'Noida, Uttar Pradesh',
    social: 'Noida',
  }),
  workMode: column({ name: 'Work mode', fields: ['workMode'], sample: 'On site' }),
  jobType: column({ name: 'Job type', fields: ['jobType'], sample: 'Full time' }),
  shift: column({ name: 'Shift', fields: ['shift'], sample: 'Day' }),
  pay: column({
    name: 'Pay',
    fields: ['pay'],
    words: 'salary or ctc|salary ctc|offered salary',
    sample: '20,000 to 25,000 a month',
  }),
  payMin: column({
    name: 'Lowest pay',
    words:
      'minimum salary|min salary|salary min|salary from|minimum pay|min pay|pay from|min ctc|minimum ctc|ctc min|from salary',
  }),
  payMax: column({
    name: 'Highest pay',
    words:
      'maximum salary|max salary|salary max|salary to|salary upto|maximum pay|max pay|pay to|max ctc|maximum ctc|ctc max|to salary',
  }),
  payPeriod: column({
    name: 'Pay is per',
    words: 'salary period|pay period|salary type|salary per|pay per|pay type',
  }),
  incentives: column({ name: 'Incentives', fields: ['incentives'], sample: 'Travel allowance' }),
  experience: column({ name: 'Experience', fields: ['experience'], sample: '1 to 3 years' }),
  experienceMin: column({
    name: 'Least experience',
    words:
      'minimum experience|min experience|experience min|experience from|min exp|minimum exp|exp min|exp from',
  }),
  experienceMax: column({
    name: 'Most experience',
    words:
      'maximum experience|max experience|experience max|experience to|max exp|maximum exp|exp max|exp to',
  }),
  education: column({ name: 'Education', fields: ['education'], sample: '12th pass' }),
  skills: column({
    name: 'Skills',
    fields: ['skills'],
    joins: ', ',
    sample: 'Sales, Hindi, Two-wheeler riding',
  }),
  goodSkills: column({ name: 'Good to have', fields: ['goodSkills'], joins: ', ' }),
  languages: column({ name: 'Languages', fields: ['languages'], joins: ', ' }),
  certificates: column({ name: 'Certificates', fields: ['certificates'], joins: ', ' }),
  licence: column({ name: 'Driving licence', fields: ['licence'] }),
  age: column({ name: 'Age', fields: ['age'] }),
  gender: column({ name: 'Gender', fields: ['gender'] }),
  joining: column({ name: 'Joining', fields: ['joining'] }),
  bond: column({ name: 'Bond', fields: ['bond'] }),
  accommodation: column({ name: 'Accommodation', fields: ['accommodation'] }),
  travel: column({ name: 'Travel', fields: ['travel'] }),
  responsibilities: column({
    name: 'Responsibilities',
    fields: ['responsibilities'],
    joins: '\n',
    sample: 'Visit shops and take orders',
  }),
  requirements: column({
    name: 'Requirements',
    fields: ['requirements', 'requirement'],
    joins: '\n',
  }),
  benefits: column({
    name: 'Benefits',
    fields: ['benefits'],
    joins: '\n',
    sample: 'PF and ESI',
  }),

  // ── A walk-in, and how to apply ──
  walkInDate: column({
    name: 'Walk-in date',
    fields: ['date', 'interview'],
    words: 'walk in dates|walk in on',
  }),
  walkInTime: column({ name: 'Walk-in time', fields: ['time'] }),
  venue: column({ name: 'Walk-in venue', fields: ['venue', 'address'] }),
  mapUrl: column({ name: 'Map link', fields: ['mapLink'] }),
  documents: column({ name: 'Documents to bring', fields: ['documents'] }),
  interviewMode: column({ name: 'Interview mode', fields: ['interviewMode'] }),
  interviewRounds: column({ name: 'Interview rounds', fields: ['interviewRounds'] }),
  applyUrl: column({
    name: 'Apply link',
    fields: ['link'],
    words: 'application url|apply url|url',
  }),
  applyBy: column({ name: 'Last date to apply', fields: ['applyBy'] }),
  applyNote: column({
    name: 'How to apply',
    words: 'application process|apply process|how can i apply',
  }),

  // ── Contacts ──
  contactName: column({
    name: 'Contact name',
    words:
      'contact person|contact person name|hr|hr name|recruiter|recruiter name|spoc|spoc name|name of contact person|name',
    sample: 'Ravi Kumar',
  }),
  contactTitle: column({
    name: 'Contact’s job title',
    words: 'contact title|contact designation|contact role',
    sample: 'HR Manager',
  }),
  phone: column({ name: 'Phone', fields: ['contact'], joins: ', ', sample: '98765 43210' }),
  whatsapp: column({
    name: 'WhatsApp',
    words: 'whatsapp no|whatsapp number|whats app|whatsapp contact|wa number',
    joins: ', ',
    sample: 'Same',
  }),
  email: column({
    name: 'Email',
    words:
      'email id|e mail|mail|mail id|email address|hr email|contact email|recruiter email|email at|cv on|resume on',
    joins: ', ',
    sample: 'hr@example.com',
  }),
  bestTime: column({ name: 'Best time to call', words: 'best time|calling time|call time' }),
} as const satisfies Record<string, Column>;

export type ColumnKey = keyof typeof COLUMNS;
export const COLUMN_KEYS = Object.keys(COLUMNS) as [ColumnKey, ...ColumnKey[]];
const isColumn = (key: unknown): key is ColumnKey =>
  typeof key === 'string' && Object.hasOwn(COLUMNS, key);

export const columnOf = (key: ColumnKey): Column => COLUMNS[key];

/** The columns in groups, as the page lists them, by the first one of each */
const GROUP_STARTS = {
  type: 'Any post',
  company: 'A requirement',
  title: 'Each role',
  walkInDate: 'A walk-in, and how to apply',
  contactName: 'Contacts',
} as const satisfies Partial<Record<ColumnKey, string>>;

const isStart = (key: ColumnKey): key is keyof typeof GROUP_STARTS =>
  Object.hasOwn(GROUP_STARTS, key);

export const COLUMN_GROUPS: ReadonlyArray<{ name: string; columns: ColumnKey[] }> = (() => {
  const groups: Array<{ name: string; columns: ColumnKey[] }> = [];
  for (const key of COLUMN_KEYS) {
    if (isStart(key)) groups.push({ name: GROUP_STARTS[key], columns: [] });
    groups[groups.length - 1].columns.push(key);
  }
  return groups;
})();

/** The columns that are for one role, not for the whole post */
export const ROLE_COLUMNS: ReadonlySet<ColumnKey> = new Set(
  COLUMN_GROUPS.find((group) => group.name === GROUP_STARTS.title)?.columns
);

/** Every heading that's known, and its column. A column's own words come before smart fill's. */
const KNOWN: ReadonlyMap<string, ColumnKey> = (() => {
  const known = new Map<string, ColumnKey>();
  const add = (text: string, key: ColumnKey) => {
    const label = labelKey(text);
    if (label && !known.has(label)) known.set(label, key);
  };
  COLUMN_KEYS.forEach((key) => add(columnOf(key).name, key));
  COLUMN_KEYS.forEach((key) =>
    columnOf(key)
      .words?.split('|')
      .forEach((word) => add(word, key))
  );
  const byField = new Map<MessageField, ColumnKey>(
    COLUMN_KEYS.flatMap((key) => (columnOf(key).fields ?? []).map((f) => [f, key] as const))
  );
  for (const [label, field] of FIELDS) {
    const key = byField.get(field);
    if (key) add(label, key);
  }
  return known;
})();

/** The column in the failed rows staff download, which says what went wrong */
export const PROBLEM_COLUMN = 'What went wrong';

/** Never part of a post */
const IGNORED: ReadonlySet<string> = new Set([
  's no',
  'sno',
  'sr no',
  'sr',
  'sl no',
  'serial no',
  'serial number',
  'no',
  'id',
  'row',
  'status',
  labelKey(PROBLEM_COLUMN),
]);

const usualColumn = (label: string): ColumnKey | null =>
  IGNORED.has(label) ? null : (KNOWN.get(label) ?? null);

/** "A", "B" … "AA", for a column without a heading */
export function columnLetter(index: number): string {
  let letters = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  }
  return letters;
}

// ── What staff chose before ───────────────────────────────────────────

export const COLUMN_MEMORY_KEY = 'community.bulkColumns';
const MOST_REMEMBERED = 300;
const LONGEST_LABEL = 60;

/** Headings that staff chose a column for, or left out (null) */
export type Remembered = ReadonlyMap<string, ColumnKey | null>;

export async function rememberedColumns(): Promise<Remembered> {
  const row = await prisma.systemConfig.findUnique({ where: { key: COLUMN_MEMORY_KEY } });
  if (!Array.isArray(row?.value)) return new Map();
  return new Map(
    row.value.flatMap((item): Array<[string, ColumnKey | null]> => {
      const [label, key] = Array.isArray(item) ? (item as unknown[]) : [];
      return typeof label === 'string' && (key === null || isColumn(key)) ? [[label, key]] : [];
    })
  );
}

/**
 * Remember what a sheet's headings were matched to, where that isn't what
 * would have been suggested anyway. The oldest are forgotten first. It only
 * ever holds headings, never what's in the rows.
 */
export async function rememberColumns(
  headings: readonly string[],
  columns: ReadonlyArray<ColumnKey | null>
): Promise<void> {
  const before = await rememberedColumns();
  const memory = new Map(before);
  headings.forEach((heading, i) => {
    const label = labelKey(heading);
    // A long one, or one with a number in it, isn't a heading
    if (!label || label.length > LONGEST_LABEL || /\d{4}/.test(label)) return;
    const chosen = columns[i] ?? null;
    if (memory.has(label) && memory.get(label) === chosen) return;
    memory.delete(label);
    if (chosen !== usualColumn(label)) memory.set(label, chosen);
  });
  const value = [...memory].slice(-MOST_REMEMBERED);
  if (JSON.stringify(value) === JSON.stringify([...before])) return;
  await prisma.systemConfig.upsert({
    where: { key: COLUMN_MEMORY_KEY },
    create: { key: COLUMN_MEMORY_KEY, value },
    update: { value },
  });
}

// ── Suggestions ───────────────────────────────────────────────────────

export interface TableSetup {
  /** Where the headings are in `rows`; -1: there are none */
  header: number;
  /** What each column is, from the left; null: left out */
  columns: Array<ColumnKey | null>;
  posts: 'AUTO' | 'REQUIREMENT' | 'SOCIAL';
}

/** Only a sheet about jobs has these */
const FOR_JOBS: readonly ColumnKey[] = [
  'company',
  'openings',
  'places',
  'pay',
  'payMin',
  'experience',
  'experienceMin',
  'education',
  'skills',
  'department',
  'industry',
];

/** What a row of headings would be matched to. Each column is used once, unless several can be it. */
export function matchHeadings(
  headings: readonly string[],
  remembered: Remembered = new Map()
): Array<ColumnKey | null> {
  const used = new Set<ColumnKey>();
  const matched = headings.map((heading) => {
    const label = labelKey(heading);
    const key = remembered.has(label) ? (remembered.get(label) ?? null) : usualColumn(label);
    if (!key || (used.has(key) && !columnOf(key).joins)) return null;
    used.add(key);
    return key;
  });
  // "Title" is a role in a sheet about jobs, and a headline in any other
  const title = headings.findIndex((heading) => labelKey(heading) === 'title');
  if (
    matched[title] === 'title' &&
    !remembered.has('title') &&
    !used.has('headline') &&
    !FOR_JOBS.some((key) => used.has(key))
  ) {
    matched[title] = 'headline';
  }
  return matched;
}

/** Some sheets have a title or a date above their headings: this many rows are looked through */
const HEADINGS_WITHIN = 10;

/** How a sheet would be read. Staff check this first. */
export function suggestColumns(
  { rows }: Pick<TableData, 'rows'>,
  remembered: Remembered = new Map()
): TableSetup {
  const width = Math.max(0, ...rows.map((row) => row.length));
  let best = { header: -1, columns: [] as Array<ColumnKey | null>, known: 0 };
  rows.slice(0, HEADINGS_WITHIN).forEach((row, header) => {
    const columns = matchHeadings(row, remembered);
    const known = columns.filter(Boolean).length;
    if (known > best.known) best = { header, columns, known };
  });

  const [first = []] = rows;
  const inFirst = first.filter(Boolean).length;
  // One word that's known could just be part of a post, unless it's alone at the top
  const sure = best.known > 1 || (best.known === 1 && best.header === 0 && inFirst === 1);
  if (!sure) {
    const likely =
      rows.length > 1 &&
      inFirst > 1 &&
      first.every((cell) => cell.length <= 40 && !/\d{3}|@|https?:/i.test(cell));
    best = likely
      ? { header: 0, columns: matchHeadings(first, remembered), known: 0 }
      : { header: -1, columns: [], known: 0 };
  }
  const columns = Array.from({ length: width }, (_, i) => best.columns[i] ?? null);
  // One column without a heading is usually a whole message in each row
  if (best.header === -1 && width === 1) columns[0] = 'message';
  return { header: best.header, columns, posts: 'AUTO' };
}
