import { cutText } from '../../utils/savable';
import { tidyMessage } from '../chat-text';
import type { Issue } from '../check';
import { findContacts } from '../contact-text';
import {
  CONTENT_LIMITS,
  contentSchema,
  isDay,
  type CommunityContactContent,
  type CommunityContent,
  type CommunityRequirementContent,
} from '../content';
import {
  listItems,
  readAge,
  readEducation,
  readExperience,
  readGender,
  readJobType,
  readLicence,
  readOpenings,
  readPay,
  readPlaceList,
  readShift,
  readWalkIn,
  readWorkMode,
  type Reading,
  type RolePart,
} from '../message-fields';
import { MESSAGE_MAX } from '../smart-fill';
import { columnLetter, columnOf, ROLE_COLUMNS, type ColumnKey, type TableSetup } from './columns';
import {
  namesRole,
  pictureKey,
  readWhole,
  textHtml,
  tooLongToRead,
  type Cells,
  type Draft,
  type DraftContext,
} from './drafts';
import type { TableData } from './sources';

/**
 * A sheet's rows as posts (PLAN.md 6.7).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Each row is a social post or one role. Rows with the same group are one
 * requirement with several roles. Each cell goes in its own field. One that
 * doesn't fit, or can't be read, goes with the post's text under its
 * heading, and staff are told: nothing in a row is lost.
 */

type Contact = Partial<CommunityContactContent>;
type Requirement = Partial<Omit<CommunityRequirementContent, 'roles' | 'walkIn'>>;
type WalkIn = Partial<CommunityRequirementContent['walkIn']>;

const short = (text: string): string => {
  const line = text.replace(/\s+/g, ' ');
  return line.length > 60 ? `${cutText(line, 59).trimEnd()}…` : line;
};

// ── Reading one cell ──────────────────────────────────────────────────

const YES =
  /^(?:y|yes|true|1|haan?|available|provided|free|included|required|हाँ|हां)(?![\p{L}\p{M}])/iu;
const NO = /^(?:n|no|false|0|none|not\b.*|nahi|nahin|na|n\/a|नहीं)(?![\p{L}\p{M}])/iu;

const readYes = (text: string): boolean | null =>
  NO.test(text) ? false : YES.test(text) ? true : null;

/** The days a cell names: Excel's own dates ("2026-12-03"), or as people write them. */
export function daysIn(text: string, now: Date): string[] {
  const exact = [...text.matchAll(/(?<!\d)\d{4}-\d{2}-\d{2}(?!\d)/g)]
    .map(([day]) => day)
    .filter(isDay);
  if (exact.length > 0) return exact.slice(0, 2);
  const read = readWalkIn([`Walk-in interview date: ${text}`], now);
  return [read?.from, read?.to].filter((day): day is string => Boolean(day));
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** The start and end a cell names: "10:30", "10:00-16:00", "10 AM to 4 PM" */
export function timesIn(text: string, now: Date): [from: string, to: string] | null {
  const found = [
    ...text.matchAll(/(?<![\d:])(\d{1,2})(?:[:.](\d{2}))?(?::\d{2})?\s*([ap])?\.?(?:m\b\.?)?/gi),
  ]
    .map(([, hour, minute, half]) => ({
      hour: Number(hour),
      minute: Number(minute ?? 0),
      half: half?.toLowerCase(),
      exact: minute !== undefined || half !== undefined,
    }))
    .filter((t) => t.hour < 24 && t.minute < 60);
  // "10 to 4" could be anything, unless one of them says more
  if (found.length === 0 || found.length > 2 || !found.some((t) => t.exact)) return null;
  if (found.length === 2) {
    const read = readWalkIn([`Walk-in interview date: 1 Jan 2030, ${text}`], now);
    if (read?.timeFrom && read.timeTo) return [read.timeFrom, read.timeTo];
  }
  const clock = (t: (typeof found)[number]) =>
    t.half ? (t.hour % 12) + (t.half === 'p' ? 12 : 0) : t.hour;
  const [from, to] = found.map((t) => ({ hour: clock(t), minute: t.minute }));
  // "10:00-4:00" ends in the afternoon
  if (to && to.hour < from.hour && to.hour < 12) to.hour += 12;
  return [from, to].map((t) => (t ? `${pad(t.hour)}:${pad(t.minute)}` : '')) as [string, string];
}

/** The numbers in a cell, or what it says if none is whole: the checks then ask for it to be fixed */
function numbersIn(text: string): string[] {
  const whole = findContacts(text).flatMap((c) => (c.kind === 'PHONE' ? [c.text] : []));
  if (whole.length > 0) return whole;
  const [part] = text.split(/[,/;|\n]/).filter((piece) => /\d/.test(piece));
  return part && part.trim().length <= 25 ? [part.trim()] : [];
}

function emailsIn(text: string): string[] {
  const whole = findContacts(text).flatMap((c) => (c.kind === 'EMAIL' ? [c.text] : []));
  return whole.length > 0 ? whole : text.includes('@') && text.length <= 160 ? [text.trim()] : [];
}

/** "Same", in the WhatsApp column */
const SAME = /^(?:same|yes|y|as above|same (?:number|no|as)\b.*)\.?$/i;

/** What only a requirement has. Any of these makes a row one, unless it says otherwise. */
const JOB_COLUMNS: readonly ColumnKey[] = [
  'company',
  'title',
  'openings',
  'department',
  'pay',
  'payMin',
  'payMax',
  'experience',
  'experienceMin',
  'experienceMax',
  'education',
  'skills',
  'applyBy',
  'walkInDate',
];

/** Read below in their own ways, whatever the post is */
const FOR_ANY_POST: ReadonlySet<ColumnKey> = new Set<ColumnKey>([
  'type',
  'group',
  'message',
  'headline',
  'text',
  'pictures',
  'labels',
  'hashtags',
  'publisher',
  'publisherLine',
  'video',
  'buttonText',
  'buttonLink',
  'endsOn',
  'source',
  'notes',
  'places',
  'contactName',
  'contactTitle',
  'phone',
  'whatsapp',
  'email',
  'bestTime',
]);

// ── Reading one row ───────────────────────────────────────────────────

/** Reads one row's cells, and keeps what doesn't fit anywhere. */
class RowReader {
  readonly extra: string[] = [];
  readonly notes: string[] = [];
  readonly errors: Issue[] = [];

  constructor(
    private readonly cells: Cells,
    /** Each column's heading in the sheet */
    private readonly headings: Partial<Record<ColumnKey, string>>,
    private readonly ctx: DraftContext
  ) {}

  get(key: ColumnKey): string {
    return this.cells[key] ?? '';
  }

  private heading(key: ColumnKey): string {
    return this.headings[key] || columnOf(key).name;
  }

  /** Keep a cell with the post's text. `say` also tells staff to look at it. */
  keep(key: ColumnKey, say = true): void {
    const value = this.get(key);
    if (!value) return;
    const line = `${this.heading(key)}: ${value}`;
    if (this.extra.includes(line)) return;
    this.extra.push(line);
    if (say) {
      this.notes.push(
        `“${short(value)}” (${this.heading(key)}) couldn’t be read, so it’s in the text.`
      );
    }
  }

  /** A short text. One that's too long for its field stays whole in the post's text too. */
  text(key: ColumnKey, max: number): string {
    const value = this.get(key);
    if (value.length <= max) return value;
    this.extra.push(`${this.heading(key)}: ${value}`);
    this.notes.push(
      `${this.heading(key)} is longer than ${max} characters, so all of it is in the text.`
    );
    return value.slice(0, max);
  }

  html(key: ColumnKey): string {
    return textHtml(this.get(key), CONTENT_LIMITS.roleHtml);
  }

  private list(key: ColumnKey, most: number = CONTENT_LIMITS.chips): string[] {
    const items = listItems(this.get(key));
    if (items.length > most || items.some((item) => item.length > CONTENT_LIMITS.chip)) {
      this.keep(key, false);
    }
    return items;
  }

  private day(key: ColumnKey): string | null {
    const value = this.get(key);
    if (!value) return null;
    const [day] = daysIn(value, this.ctx.now);
    if (!day) this.keep(key);
    return day ?? null;
  }

  private yes(key: ColumnKey): boolean {
    const value = this.get(key);
    const answer = value ? readYes(value) : false;
    if (answer === null) this.keep(key);
    // "Provided, with food" says more than yes
    else if (answer && value.length > 12) this.keep(key, false);
    return answer ?? false;
  }

  // ── The role ──

  private read(key: ColumnKey, reader: (text: string) => Reading, text = this.get(key)): RolePart {
    if (!text) return {};
    const { part, whole } = reader(text);
    if (!whole) this.keep(key, Object.keys(part).length === 0);
    return part;
  }

  private pay(): RolePart {
    const per = this.get('payPeriod');
    const withPeriod = (text: string) =>
      per && !/\b(?:per|month|year|annum|lpa|day|hour|week|p\.?[am])\b/i.test(text)
        ? `${text} ${/^(?:per|a|an)\b/i.test(per) || /ly$/i.test(per) ? per : `per ${per}`}`
        : text;
    const stated = this.get('pay');
    if (stated) return this.read('pay', readPay, withPeriod(stated));
    const [min, max] = [this.get('payMin'), this.get('payMax')];
    if (!min && !max) return {};
    const text = min && max ? `${min} - ${max}` : min || `up to ${max}`;
    const { part, whole } = readPay(withPeriod(text));
    if (!whole || (part.payMin == null && part.payMax == null)) {
      this.keep('payMin', false);
      this.keep('payMax', false);
      this.keep('payPeriod', false);
      this.notes.push(`The pay (“${short(text)}”) couldn’t be read fully, so it’s in the text.`);
    }
    return part;
  }

  private experience(): RolePart {
    if (this.get('experience')) return this.read('experience', readExperience);
    const [min, max] = [this.get('experienceMin'), this.get('experienceMax')];
    if (!min && !max) return {};
    const text = min && max ? `${min} to ${max}` : min || `up to ${max}`;
    const { part, whole } = readExperience(/[a-z]/i.test(min + max) ? text : `${text} years`);
    if (!whole) {
      this.keep('experienceMin');
      this.keep('experienceMax');
    }
    return part;
  }

  role(): RolePart {
    const openings = readOpenings(this.get('openings'), 'bare');
    if (this.get('openings') && openings === null) this.keep('openings');
    const licence = readLicence(this.get('licence')).part;
    if (this.get('licence') && !licence.licence) this.keep('licence');
    return clean({
      title: this.text('title', CONTENT_LIMITS.roleTitle),
      openings,
      department: this.text('department', CONTENT_LIMITS.chip),
      ...this.read('places', readPlaceList),
      ...this.read('jobType', readJobType),
      ...this.read('shift', readShift),
      ...this.read('workMode', readWorkMode),
      ...this.read('education', readEducation),
      ...this.read('age', readAge),
      ...this.read('gender', readGender),
      ...this.experience(),
      ...this.pay(),
      ...licence,
      // Over any that came with the pay ("20k + incentives")
      ...clean({ incentives: this.text('incentives', CONTENT_LIMITS.shortText) }),
      joining: this.text('joining', CONTENT_LIMITS.shortText),
      bond: this.text('bond', CONTENT_LIMITS.shortText),
      skills: this.list('skills'),
      goodSkills: this.list('goodSkills'),
      languages: this.list('languages', 15),
      certificates: this.list('certificates', 15),
      accommodation: this.yes('accommodation'),
      travel: this.yes('travel'),
      responsibilities: this.html('responsibilities'),
      requirements: this.html('requirements'),
      benefits: this.html('benefits'),
    });
  }

  // ── The rest of a requirement ──

  requirement(): Requirement {
    return clean({
      companyName: this.text('company', CONTENT_LIMITS.roleTitle),
      companyHidden: this.yes('hideCompany'),
      industry: this.text('industry', CONTENT_LIMITS.chip),
      about: this.text('about', CONTENT_LIMITS.about),
      website: this.get('website'),
      agencyName: this.text('agency', CONTENT_LIMITS.roleTitle),
      reference: this.text('reference', CONTENT_LIMITS.chip),
      interviewMode: this.text('interviewMode', CONTENT_LIMITS.shortText),
      interviewRounds: this.text('interviewRounds', CONTENT_LIMITS.shortText),
      applyUrl: this.get('applyUrl'),
      applyBy: this.day('applyBy'),
      applyNote: this.html('applyNote'),
    });
  }

  walkIn(): WalkIn {
    const date = this.get('walkInDate');
    const days = date ? daysIn(date, this.ctx.now) : [];
    if (days.length === 0) {
      // Without a day it isn't a walk-in: an "Address" could be the office's
      this.keep('walkInDate');
      for (const key of ['walkInTime', 'venue', 'mapUrl', 'documents'] as const) {
        this.keep(key, false);
      }
      return {};
    }
    const time = this.get('walkInTime');
    const times = time ? timesIn(time, this.ctx.now) : timesIn(withoutDays(date), this.ctx.now);
    if (time && !times) this.keep('walkInTime');
    return clean({
      on: true,
      from: days[0],
      to: days[1] ?? null,
      timeFrom: times?.[0] ?? '',
      timeTo: times?.[1] ?? '',
      venue: this.text('venue', 400),
      mapUrl: this.get('mapUrl'),
      documents: this.text('documents', 600),
    });
  }

  // ── Any post ──

  contacts(): Contact[] {
    const phones = numbersIn(this.get('phone'));
    const same = SAME.test(this.get('whatsapp'));
    const whatsapps = same ? phones : numbersIn(this.get('whatsapp'));
    const emails = emailsIn(this.get('email'));
    if (this.get('phone') && phones.length === 0) this.keep('phone');
    if (this.get('whatsapp') && whatsapps.length === 0) this.keep('whatsapp');
    if (this.get('email') && emails.length === 0) this.keep('email');
    const first = {
      name: this.text('contactName', 80),
      title: this.text('contactTitle', 80),
      bestTime: this.text('bestTime', 80),
    };
    const count = Math.max(
      phones.length,
      whatsapps.length,
      emails.length,
      Object.values(first).some(Boolean) ? 1 : 0
    );
    return Array.from({ length: count }, (_, i) =>
      clean({
        ...(i === 0 ? first : {}),
        phone: phones[i] ?? '',
        whatsapp: whatsapps[i] ?? '',
        email: emails[i] ?? '',
      })
    );
  }

  publisher(): CommunityContent['publisher'] {
    const name = this.text('publisher', CONTENT_LIMITS.publisher);
    const known = name.toLowerCase();
    if (!name || known === this.ctx.publisher.toLowerCase()) return null;
    const saved = this.ctx.publishers.get(known);
    const line = this.text('publisherLine', CONTENT_LIMITS.publisherLine);
    return { name, kind: 'PERSON', ...saved, ...(line ? { line } : { line: saved?.line ?? '' }) };
  }

  /** The batch's pictures a row names */
  pictures(): string[] {
    const names = this.get('pictures')
      .split(/[,;|\n]/)
      .map((name) => name.trim())
      .filter(Boolean);
    return names.flatMap((name) => {
      const key = pictureKey(name);
      const id =
        this.ctx.pictures.get(key) ?? this.ctx.pictures.get(key.replace(/\.[a-z0-9]{2,5}$/, ''));
      if (id) return [id];
      this.errors.push({
        code: 'PICTURE_MISSING',
        field: 'media',
        message: `The picture “${short(name)}” isn’t in this batch. Go back and add it, or edit this post.`,
      });
      return [];
    });
  }

  labels(): string[] {
    const items = listItems(this.get('labels'));
    if (items.length > CONTENT_LIMITS.labels) {
      this.notes.push(`Only the first ${CONTENT_LIMITS.labels} labels were kept.`);
    }
    // As Settings writes them
    return items.map(
      (item) => this.ctx.labels.find((l) => l.toLowerCase() === item.toLowerCase()) ?? item
    );
  }

  post() {
    const button = {
      text: this.text('buttonText', CONTENT_LIMITS.buttonText),
      url: this.get('buttonLink'),
    };
    return {
      headline: this.text('headline', CONTENT_LIMITS.headline),
      publisher: this.publisher(),
      labels: this.labels(),
      hashtags: this.get('hashtags')
        .split(/[\s,;#]+/)
        .filter((tag) => /[\p{L}\p{N}]/u.test(tag)),
      media: this.pictures(),
      video: this.get('video'),
      button: button.text || button.url ? button : null,
      endsOn: this.day('endsOn'),
      source: this.text('source', CONTENT_LIMITS.source),
      notes: this.get('notes').slice(0, CONTENT_LIMITS.notes),
      contacts: this.contacts(),
    };
  }

  /** In a social post, what only a requirement has a field for */
  keepJobCells(): void {
    for (const key of Object.keys(this.cells) as ColumnKey[]) {
      if (!FOR_ANY_POST.has(key)) this.keep(key, false);
    }
  }
}

/** Only what has something in it, so it never replaces what does */
function clean<T extends object>(part: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(part).filter(
      ([, v]) =>
        v !== '' && v !== null && v !== undefined && v !== false && !(Array.isArray(v) && !v.length)
    )
  ) as Partial<T>;
}

/** "3 Dec, 10 am" without its date, so the day isn't read as a time */
const withoutDays = (text: string): string =>
  text
    .replace(/\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}/g, ' ')
    .replace(
      /\d{1,2}(?:st|nd|rd|th)?\s*(?:jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec)[a-z]*\.?(?:[\s,]*\d{4})?/gi,
      ' '
    );

// ── Rows as posts ─────────────────────────────────────────────────────

interface Row {
  number: number;
  cells: Cells;
  notes: string[];
}

const SOCIAL_TYPE = /^(?:social|post|news|update|tip|other|general|announcement)/i;
const JOB_TYPE = /^(?:req|job|hiring|opening|vacanc|walk)/i;

/** "Row 12", "Rows 12 to 14", "Rows 2, 5 and 9" */
export function rowsRef(numbers: readonly number[]): string {
  if (numbers.length === 1) return `Row ${numbers[0]}`;
  const last = numbers[numbers.length - 1];
  if (numbers.every((n, i) => n === numbers[0] + i)) return `Rows ${numbers[0]} to ${last}`;
  return `Rows ${numbers.slice(0, -1).join(', ')} and ${last}`;
}

const uniqueText = (items: string[]): string[] => {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = item.toLowerCase();
    return !seen.has(key) && Boolean(seen.add(key));
  });
};

/** One contact for each number or email, however many rows repeat it */
function uniqueContacts(contacts: Contact[]): Contact[] {
  const keys = (c: Contact) =>
    [c.phone, c.whatsapp, c.email]
      .filter((v): v is string => Boolean(v))
      .map((v) => (v.includes('@') ? v.toLowerCase() : v.replace(/\D/g, '').slice(-10)));
  const seen = new Set<string>();
  return contacts.filter((contact) => {
    const own = keys(contact);
    const isNew = own.length === 0 ? !seen.has(contact.name ?? '') : own.some((k) => !seen.has(k));
    [...own, ...(own.length === 0 ? [contact.name ?? ''] : [])].forEach((k) => seen.add(k));
    return isNew;
  });
}

/** Several rows' values for one thing: the first that has one, for each part of it */
const firstOf = <T extends object>(parts: readonly T[]): T =>
  Object.assign({}, ...[...parts].reverse());

/** Some rows as one post, or several when they have more roles than a post can */
function draftsOf(
  rows: readonly Row[],
  forced: 'REQUIREMENT' | 'SOCIAL' | null,
  headings: Partial<Record<ColumnKey, string>>,
  ctx: DraftContext
): Draft[] {
  const ref = rowsRef(rows.map((row) => row.number));
  const original = rows.map((row) => row.cells);
  const readers = rows.map((row) => new RowReader(row.cells, headings, ctx));
  const errors: Issue[] = [];
  const texts = rows.map((row) => row.cells.text ?? '').filter(Boolean);

  // A whole message fills in what the row's own columns don't
  const messages = rows.map((row) => tidyMessage(row.cells.message ?? '')).filter(Boolean);
  const tooLong = messages.find((m) => m.length > MESSAGE_MAX);
  if (tooLong) errors.push(tooLongToRead(tooLong.length));
  const read =
    forced === 'SOCIAL'
      ? []
      : messages.filter((m) => m.length <= MESSAGE_MAX).map((m) => readWhole(m, ctx));
  const hasJobCells = rows.some((row) => JOB_COLUMNS.some((key) => row.cells[key]));
  const type = forced ?? (hasJobCells || read.some(namesRole) ? 'REQUIREMENT' : 'SOCIAL');

  const posts = readers.map((reader) => reader.post());
  const post = firstOf(posts.map((p) => clean(p)));
  const job = type === 'REQUIREMENT';
  const whole = job ? read : [];
  const unread = job ? messages.filter((m) => m.length > MESSAGE_MAX) : messages;

  const shared = job ? firstOf(readers.map((reader) => reader.requirement())) : {};
  const walkIn = job ? firstOf(readers.map((reader) => reader.walkIn())) : {};
  const own = job ? readers.map((reader) => reader.role()) : [];
  if (!job) readers.forEach((reader) => reader.keepJobCells());

  const fromMessages = whole.flatMap((content) => content.requirement?.roles ?? []);
  const stated = own.filter((part) => Object.keys(part).length > 0);
  /** The rows those are from */
  const roleRows = original.filter((_, i) => Object.keys(own[i] ?? {}).length > 0);
  // A message's one role takes the row's values. With several, they fill what it left empty.
  const roles: RolePart[] =
    fromMessages.length === 0
      ? stated
      : fromMessages.length === 1
        ? [{ ...clean(fromMessages[0]), ...firstOf(stated) }]
        : fromMessages.map((role) => {
            const { title: _, ...rest } = firstOf(stated);
            return { ...rest, ...clean(role) };
          });

  const extra = uniqueText(readers.flatMap((reader) => reader.extra));
  const notes = [
    ...new Set([...rows.flatMap((row) => row.notes), ...readers.flatMap((reader) => reader.notes)]),
  ];
  errors.push(...readers.flatMap((reader) => reader.errors));
  const contacts = uniqueContacts([
    ...posts.flatMap((p) => p.contacts),
    ...whole.flatMap((content) => content.contacts),
  ]);
  if (contacts.length > CONTENT_LIMITS.contacts) {
    notes.push(
      `It has ${contacts.length} contacts, and a post can have up to ${CONTENT_LIMITS.contacts}. Check the right ones were kept.`
    );
  }
  const body = [
    textHtml([...uniqueText(texts), ...unread.map((m) => m.slice(0, MESSAGE_MAX))].join('\n\n')),
    ...whole.map((content) => content.body),
    textHtml(extra.join('\n')),
  ].join('');

  const base = whole[0];
  const input = {
    type,
    headline: post.headline ?? base?.headline,
    body,
    publisher: post.publisher ?? null,
    labels: uniqueText([
      ...posts.flatMap((p) => p.labels),
      ...whole.flatMap((content) => content.labels),
    ]),
    hashtags: uniqueText(posts.flatMap((p) => p.hashtags)),
    place: job ? '' : (rows.find((row) => row.cells.places)?.cells.places ?? ''),
    media: [...new Set(posts.flatMap((p) => p.media))]
      .slice(0, CONTENT_LIMITS.media)
      .map((id) => ({ id })),
    video: post.video ?? '',
    button: post.button ?? null,
    endsOn: post.endsOn ?? null,
    source: post.source ?? '',
    notes: post.notes ?? '',
    contacts: contacts.slice(0, CONTENT_LIMITS.contacts),
  };
  const pages = job
    ? Array.from({ length: Math.max(1, Math.ceil(roles.length / CONTENT_LIMITS.roles)) }, (_, i) =>
        roles.slice(i * CONTENT_LIMITS.roles, (i + 1) * CONTENT_LIMITS.roles)
      )
    : [[]];
  const forWhole: Cells = Object.fromEntries(
    Object.entries(firstOf(original)).filter(([key]) => !ROLE_COLUMNS.has(key as ColumnKey))
  );
  /** What one of the posts was read from: its own roles' rows, and the rest of the details */
  const originalOf = (page: number): Cells[] =>
    pages.length === 1 || fromMessages.length > 0
      ? original
      : roleRows
          .slice(page * CONTENT_LIMITS.roles, (page + 1) * CONTENT_LIMITS.roles)
          .map((cells, i) => (i === 0 ? { ...forWhole, ...cells } : cells));
  return pages.map((some, i): Draft => {
    const parsed = contentSchema.safeParse({
      ...input,
      requirement: job
        ? {
            ...base?.requirement,
            ...shared,
            roles: some,
            walkIn: walkIn.on ? walkIn : (base?.requirement?.walkIn ?? {}),
          }
        : null,
    });
    const part = pages.length > 1 ? `${ref} (part ${i + 1} of ${pages.length})` : ref;
    const more =
      pages.length > 1
        ? [
            `It has ${roles.length} roles, and a post can have up to ${CONTENT_LIMITS.roles}, so it’s ${pages.length} posts.`,
          ]
        : [];
    if (parsed.success) {
      return {
        ref: part,
        content: parsed.data,
        errors,
        notes: [...more, ...notes],
        original: originalOf(i),
      };
    }
    return {
      ref: part,
      content: contentSchema.parse({ type, headline: input.headline }),
      errors: [
        ...errors,
        {
          code: 'TOO_LONG',
          field: 'body',
          message:
            'This is too long for one post. Shorten it in the file, then add the file again.',
        },
      ],
      notes,
      original: originalOf(i),
    };
  });
}

/** A sheet's headings, for each of its columns that's used */
export const headingsOf = ({ rows }: Pick<TableData, 'rows'>, setup: TableSetup): string[] =>
  setup.columns.map((_, i) => rows[setup.header]?.[i] || `Column ${columnLetter(i)}`);

/**
 * A sheet as posts, as staff matched its columns: a few at a time, so
 * reading a long one doesn't hold everything else up.
 */
export function* tableDrafts(
  table: TableData,
  setup: TableSetup,
  ctx: DraftContext
): Generator<Draft[]> {
  const { rows, numbers, problems } = table;
  const names = headingsOf(table, setup);
  const headings: Partial<Record<ColumnKey, string>> = {};
  setup.columns.forEach((key, i) => {
    if (key && setup.header >= 0) headings[key] ??= names[i];
  });
  const problemsIn = new Map<number, string[]>();
  for (const { row, message } of problems) {
    problemsIn.set(row, [...(problemsIn.get(row) ?? []), message]);
  }

  const groups: Array<{ key: string; forced: Draft['content']['type'] | null; rows: Row[] }> = [];
  const byKey = new Map<string, (typeof groups)[number]>();
  for (let i = setup.header + 1; i < rows.length; i += 1) {
    const cells: Cells = {};
    setup.columns.forEach((key, at) => {
      const value = rows[i][at];
      if (!key || !value) return;
      const before = cells[key];
      cells[key] = before ? `${before}${columnOf(key).joins ?? ' '}${value}` : value;
    });
    if (Object.keys(cells).length === 0) continue;

    const notes = [...(problemsIn.get(numbers[i]) ?? [])];
    const stated = cells.type ?? '';
    const said = JOB_TYPE.test(stated) ? 'REQUIREMENT' : SOCIAL_TYPE.test(stated) ? 'SOCIAL' : null;
    if (stated && !said) {
      notes.push(`“${short(stated)}” isn’t a type of post. Use Requirement or Social.`);
    }
    const forced = said ?? (setup.posts === 'AUTO' ? null : setup.posts);
    const row: Row = { number: numbers[i], cells, notes };
    const key = forced === 'SOCIAL' ? '' : (cells.group ?? '').toLowerCase();
    const group = key ? byKey.get(key) : undefined;
    if (group) {
      group.rows.push(row);
      group.forced ??= forced;
    } else {
      const added = { key, forced, rows: [row] };
      groups.push(added);
      if (key) byKey.set(key, added);
    }
  }
  for (const group of groups) yield draftsOf(group.rows, group.forced, headings, ctx);
}

/** How many posts a sheet would make: quicker than making them */
export function countRows(table: Pick<TableData, 'rows'>, setup: TableSetup): number {
  const groupAt = setup.columns.indexOf('group');
  const used = setup.columns.flatMap((key, i) => (key ? [i] : []));
  const seen = new Set<string>();
  return table.rows.slice(setup.header + 1).filter((row) => {
    if (!used.some((i) => row[i])) return false;
    const group =
      groupAt === -1 || setup.posts === 'SOCIAL' ? '' : (row[groupAt] ?? '').toLowerCase();
    return !group || (!seen.has(group) && Boolean(seen.add(group)));
  }).length;
}
