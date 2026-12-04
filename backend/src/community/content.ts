import { z } from 'zod';
import {
  CommunityPayPeriod,
  CommunityPollResults,
  CommunityPostType,
  CommunityPublisherKind,
  DrivingLicenseType,
  EducationLevel,
  GenderPreference,
  JobType,
  ShiftType,
  SpecificDegree,
  WorkMode,
} from '@prisma/client';
import { decodeEntities } from '../ingest/pipeline/text';
import { cleanBenefitItems, type BenefitItem } from '../services/benefits-catalog';
import { cutText, savable } from '../utils/savable';
import { POST_BACKGROUND_KEYS } from './palette';
import { plainLetters, plainText } from './plain-text';

/**
 * What a community post holds (docs/community-feed/PLAN.md 6.2, 6.3).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * One shape for every place a post is kept: the post itself
 * (`CommunityPost.content`), a live post's unsaved edits (`pending`), its
 * earlier versions and Bulk Post's rows. This schema is lenient, so a
 * half-written draft always saves: it only limits sizes and cleans values.
 * What a post needs before it can be published is in check.ts.
 *
 * Rich text (`RICH_TEXT_FIELDS`) reaches this already cleaned by the route
 * (middleware/rich-text.ts, kind 'post'); everything else is plain text.
 */

export const CONTENT_LIMITS = {
  headline: 160,
  /** Characters of cleaned HTML in the post's text (its visible text is limited in Settings) */
  bodyHtml: 60_000,
  /** Each of a role's rich text fields, and "how to apply" */
  roleHtml: 12_000,
  labels: 5,
  label: 30,
  hashtags: 15,
  place: 120,
  places: 20,
  /** Photos and videos in the slider: at most this, whatever Settings says */
  media: 20,
  files: 5,
  alt: 300,
  caption: 300,
  url: 2_000,
  linkTitle: 200,
  linkDescription: 400,
  buttonText: 30,
  pollQuestion: 200,
  pollOptions: 10,
  pollOption: 80,
  contacts: 5,
  publisher: 60,
  publisherLine: 80,
  source: 80,
  notes: 2_000,
  roles: 20,
  roleTitle: 120,
  chips: 30,
  chip: 80,
  shortText: 200,
  about: 600,
  /** Every field together, as JSON: well under the request limit (config/body-limits.ts) */
  total: 600_000,
} as const;

/*
 * The global cleaner (middleware/xss-sanitize.ts) strips tags and then writes
 * what's left as HTML, so a typed "<3 years" arrives as "&lt;3 years". Plain
 * fields are read back as text, in plain letters: wherever they're shown,
 * they're escaped there.
 */
const typed = (value: string): string => plainLetters(decodeEntities(value));

/** A text that's sent on its own (a label, a reason, a batch's name), read back the same way */
export const typedText = z.string().transform((v) => typed(v).trim());

const line = (max: number, read = typed) =>
  z
    .string()
    .transform((v) => cutText(read(v).replace(/\s+/g, ' ').trim(), max))
    .catch('')
    .default('');

/** A number or email. Copied ones often have invisible characters in them. */
const reachedBy = (max: number) => line(max, (v) => plainText(decodeEntities(v)));

/** A list of objects with their texts read back (the benefits' names and notes) */
const readBack = (list: unknown): unknown =>
  Array.isArray(list)
    ? list.map((item) =>
        item && typeof item === 'object'
          ? Object.fromEntries(
              Object.entries(item).map(([k, v]) => [k, typeof v === 'string' ? typed(v) : v])
            )
          : item
      )
    : list;

/** Text that keeps its line breaks */
const lines = (max: number) =>
  z
    .string()
    .transform((v) =>
      cutText(
        typed(v)
          .replace(/\r\n?/g, '\n')
          .replace(/[^\S\n]+/g, ' ')
          .replace(/\n{3,}/g, '\n\n')
          .trim(),
        max
      )
    )
    .catch('')
    .default('');

const html = (max: number) =>
  z
    .string()
    .max(max, 'This text is too long')
    .transform((v) => savable(v).trim())
    .default('');

const url = z
  .string()
  .transform((v) => cutText(decodeEntities(v).trim(), CONTENT_LIMITS.url))
  .catch('')
  .default('');

const chips = (max: number = CONTENT_LIMITS.chips, len: number = CONTENT_LIMITS.chip) =>
  z
    .array(z.string())
    .catch([])
    .default([])
    .transform((list) => {
      const seen = new Set<string>();
      const out: string[] = [];
      for (const raw of list) {
        const value = cutText(typed(raw).replace(/\s+/g, ' ').trim(), len);
        const key = value.toLowerCase();
        if (!value || seen.has(key)) continue;
        seen.add(key);
        out.push(value);
        if (out.length >= max) break;
      }
      return out;
    });

const whole = (min: number, max: number) =>
  z.number().int().min(min).max(max).nullable().catch(null).default(null);

const years = z.number().min(0).max(60).nullable().catch(null).default(null);

/** A day in India, yyyy-MM-dd */
export const isDay = (v: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};
const day = z
  .string()
  .nullable()
  .catch(null)
  .default(null)
  .transform((v) => (v && isDay(v) ? v : null));

/** A moment, kept as ISO text */
const moment = z
  .string()
  .nullable()
  .catch(null)
  .default(null)
  .transform((v) => {
    if (!v) return null;
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  });

const clock = z
  .string()
  .catch('')
  .default('')
  .transform((v) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : ''));

const pick = <T extends Record<string, string>>(values: T) =>
  z.nativeEnum(values).nullable().catch(null).default(null);

const yes = z.boolean().catch(false).default(false);

// ── The post's parts ──────────────────────────────────────────────────

/** A photo, GIF or video in the slider */
const mediaItem = z.object({
  id: z.string().uuid(),
  alt: line(CONTENT_LIMITS.alt),
  caption: line(CONTENT_LIMITS.caption),
  /** A video's cover picture (a CommunityMedia of kind PICTURE) */
  coverId: z.string().uuid().nullable().catch(null).default(null),
});

/** An audio clip or a file */
const fileItem = z.object({
  id: z.string().uuid(),
  title: line(CONTENT_LIMITS.shortText),
});

const pollOption = z.object({
  /** Kept through edits, so votes stay with their option */
  key: z
    .string()
    .regex(/^[A-Za-z0-9_-]{4,40}$/)
    .catch(''),
  text: line(CONTENT_LIMITS.pollOption),
});

const poll = z.object({
  question: line(CONTENT_LIMITS.pollQuestion),
  options: z
    .array(pollOption)
    .max(CONTENT_LIMITS.pollOptions)
    .default([])
    .transform((list) => {
      const used = new Set<string>();
      return list.map((o, i) => {
        let key = o.key || `option-${i + 1}`;
        while (used.has(key)) key = `${key}-${i + 1}`;
        used.add(key);
        return { ...o, key };
      });
    }),
  multiple: yes,
  results: z.nativeEnum(CommunityPollResults).catch('AFTER_VOTE').default('AFTER_VOTE'),
  closesAt: moment,
});

/** A link's preview card; the picture is a CommunityMedia of kind PICTURE */
const link = z.object({
  url,
  title: line(CONTENT_LIMITS.linkTitle),
  description: line(CONTENT_LIMITS.linkDescription),
  site: line(100),
  pictureId: z.string().uuid().nullable().catch(null).default(null),
});

const contact = z.object({
  name: line(80),
  title: line(80),
  phone: reachedBy(25),
  whatsapp: reachedBy(25),
  email: reachedBy(160),
  bestTime: line(80),
});

const publisher = z.object({
  name: line(CONTENT_LIMITS.publisher),
  line: line(CONTENT_LIMITS.publisherLine),
  kind: z.nativeEnum(CommunityPublisherKind).catch('PERSON').default('PERSON'),
});

const role = z.object({
  title: line(CONTENT_LIMITS.roleTitle),
  openings: whole(1, 100_000),
  department: line(CONTENT_LIMITS.chip),
  jobType: pick(JobType),
  workMode: pick(WorkMode),
  shift: pick(ShiftType),
  places: chips(CONTENT_LIMITS.places, CONTENT_LIMITS.place),
  experienceMin: years,
  experienceMax: years,
  freshers: yes,
  education: pick(EducationLevel),
  degrees: z
    .array(z.nativeEnum(SpecificDegree).nullable().catch(null))
    .catch([])
    .default([])
    .transform((list) => [...new Set(list.filter((d): d is SpecificDegree => d !== null))]),
  subjects: chips(),
  batches: z
    .array(z.number().int().min(1990).max(2100).nullable().catch(null))
    .catch([])
    .default([])
    .transform((list) =>
      [...new Set(list.filter((y): y is number => y !== null))].sort((a, b) => a - b).slice(0, 15)
    ),
  skills: chips(),
  goodSkills: chips(),
  languages: chips(15),
  certificates: chips(15),
  licence: pick(DrivingLicenseType),
  joining: line(CONTENT_LIMITS.shortText),
  ageMin: whole(14, 80),
  ageMax: whole(14, 80),
  gender: pick(GenderPreference),
  payMin: whole(0, 1_000_000_000),
  payMax: whole(0, 1_000_000_000),
  currency: z
    .string()
    .catch('INR')
    .default('INR')
    .transform((v) => (/^[A-Z]{3}$/.test(v) ? v : 'INR')),
  payPeriod: pick(CommunityPayPeriod),
  payHidden: yes,
  payNegotiable: yes,
  incentives: line(CONTENT_LIMITS.shortText),
  responsibilities: html(CONTENT_LIMITS.roleHtml),
  requirements: html(CONTENT_LIMITS.roleHtml),
  benefits: html(CONTENT_LIMITS.roleHtml),
  benefitItems: z
    .unknown()
    // Without this, Zod refuses a role that doesn't have the key at all
    .optional()
    .transform((v): BenefitItem[] => cleanBenefitItems(readBack(v), { forJob: true })),
  travel: yes,
  accommodation: yes,
  bond: line(CONTENT_LIMITS.shortText),
});

const walkIn = z.object({
  on: yes,
  from: day,
  to: day,
  timeFrom: clock,
  timeTo: clock,
  venue: lines(400),
  mapUrl: url,
  documents: lines(600),
});

const requirement = z.object({
  companyName: line(CONTENT_LIMITS.roleTitle),
  companyHidden: yes,
  industry: line(CONTENT_LIMITS.chip),
  about: lines(CONTENT_LIMITS.about),
  website: url,
  agencyName: line(CONTENT_LIMITS.roleTitle),
  roles: z
    .array(role)
    .max(CONTENT_LIMITS.roles, 'A requirement can have up to 20 roles')
    .default([]),
  walkIn: walkIn.prefault({}),
  interviewRounds: line(CONTENT_LIMITS.shortText),
  interviewMode: line(CONTENT_LIMITS.shortText),
  applyUrl: url,
  applyText: line(CONTENT_LIMITS.buttonText),
  applyBy: day,
  applyNote: html(CONTENT_LIMITS.roleHtml),
  reference: line(CONTENT_LIMITS.chip),
});

export const contentSchema = z
  .object({
    type: z.nativeEnum(CommunityPostType),
    /** Empty: written from the post (derive.ts) */
    headline: line(CONTENT_LIMITS.headline),
    /** A social post's text, or a requirement's introduction */
    body: html(CONTENT_LIMITS.bodyHtml),
    background: z.enum(POST_BACKGROUND_KEYS).nullable().catch(null).default(null),
    /** Null: the default publisher (Settings) */
    publisher: publisher.nullable().catch(null).default(null),
    labels: chips(CONTENT_LIMITS.labels, CONTENT_LIMITS.label),
    /** Hashtags added besides the ones in the text */
    hashtags: chips(CONTENT_LIMITS.hashtags, 40),
    place: line(CONTENT_LIMITS.place),
    media: z.array(mediaItem).max(CONTENT_LIMITS.media).default([]),
    files: z.array(fileItem).max(CONTENT_LIMITS.files, 'A post can have up to 5 files').default([]),
    poll: poll.nullable().default(null),
    /** A YouTube or Vimeo link */
    video: url,
    link: link.nullable().default(null),
    button: z
      .object({ text: line(CONTENT_LIMITS.buttonText), url })
      .nullable()
      .default(null),
    contacts: z
      .array(contact)
      .max(CONTENT_LIMITS.contacts, 'A post can have up to 5 contacts')
      .default([]),
    /** "The recruiter has made these details public, or agreed to us showing them" */
    contactConsent: yes,
    /** Its last day, in India; null: none, or the usual time open for a requirement */
    endsOn: day,
    /** Pin it to the top when it's published */
    pin: yes,
    /** Staff only: where it came from, and private notes */
    source: line(CONTENT_LIMITS.source),
    notes: lines(CONTENT_LIMITS.notes),
    requirement: requirement.nullable().default(null),
  })
  .transform((c) => ({
    ...c,
    media: uniqueById(c.media),
    files: uniqueById(c.files),
    contacts: c.contacts.filter((x) => x.name || x.phone || x.whatsapp || x.email),
    button: c.button && (c.button.text || c.button.url) ? c.button : null,
    link: c.link?.url ? c.link : null,
    publisher: c.publisher?.name ? c.publisher : null,
    // A requirement always has its part; a social post never does
    requirement: c.type === 'REQUIREMENT' ? (c.requirement ?? requirement.parse({})) : null,
    background: c.type === 'REQUIREMENT' ? null : c.background,
  }))
  .refine((c) => JSON.stringify(c).length <= CONTENT_LIMITS.total, {
    message: 'This post is too long to save. Shorten some of its text.',
  });

export type CommunityContent = z.infer<typeof contentSchema>;
export type CommunityRequirementContent = NonNullable<CommunityContent['requirement']>;
export type CommunityRoleContent = CommunityRequirementContent['roles'][number];
export type CommunityContactContent = CommunityContent['contacts'][number];
export type CommunityPollContent = NonNullable<CommunityContent['poll']>;

function uniqueById<T extends { id: string }>(list: T[]): T[] {
  const seen = new Set<string>();
  return list.filter((item) => !seen.has(item.id) && seen.add(item.id));
}

/**
 * The editor's fields, inside `content` in a request body
 * (middleware/rich-text.ts; `[]` is every item of a list).
 */
export const RICH_TEXT_FIELDS = [
  'body',
  'requirement.applyNote',
  'requirement.roles[].responsibilities',
  'requirement.roles[].requirements',
  'requirement.roles[].benefits',
] as const;

/** Every rich text in a post, for the checks, search and masking. */
export function richTexts(c: CommunityContent): string[] {
  return [
    c.body,
    ...(c.requirement
      ? [
          c.requirement.applyNote,
          ...c.requirement.roles.flatMap((r) => [r.responsibilities, r.requirements, r.benefits]),
        ]
      : []),
  ].filter(Boolean);
}

/**
 * A stored post as today's shape: fields added since it was saved get their
 * defaults. A stored value that can't be read is an error, never an empty post.
 */
export function readContent(stored: unknown): CommunityContent {
  return contentSchema.parse(stored);
}

/** The media a post uses: its slider, covers, files and link picture. */
export function mediaIdsOf(c: CommunityContent | null | undefined): string[] {
  if (!c) return [];
  const ids = [
    ...c.media.flatMap((m) => [m.id, m.coverId]),
    ...c.files.map((f) => f.id),
    c.link?.pictureId ?? null,
  ];
  return [...new Set(ids.filter((id): id is string => Boolean(id)))];
}

/** An empty post of a type. */
export function emptyContent(type: CommunityPostType): CommunityContent {
  return contentSchema.parse({ type });
}
