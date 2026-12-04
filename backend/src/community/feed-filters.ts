import {
  CommunityPostType,
  EducationLevel,
  JobType,
  Prisma,
  ShiftType,
  WorkMode,
} from '@prisma/client';
import { z } from 'zod';
import { decodeEntities } from '../ingest/pipeline/text';
import { cutText } from '../utils/savable';
import { addDays, dateColumn, indiaDay, startOfIndiaDay } from './india-time';
import { askedPlaceName, placeNamesAsked } from './places';
import { COMMUNITY_SORTS, type CommunitySettings, type CommunitySort } from './settings';
import { hashtagKey, searchable, searchWords } from './text';
import { openAt, VISIBLE } from './visible';

/**
 * The feed's search and filters (docs/community-feed/PLAN.md 5.8).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A filter that isn't one (an old link, a typo) is left out instead of
 * refused, so a shared link always opens. Contact details are never searched.
 *
 * Every filter is one SQL condition, used by the list and by the other
 * filters' counts. The ones about a role must all match the same role:
 * "Sales Executive" in "Pune" isn't a post with sales in Delhi and a driver
 * in Pune.
 */

const MAX_VALUES = 12;

/** Left out of most requests */
const raw = z.unknown().optional();

// Read back as typed (content.ts): a label can have a < or an & in it
const clean = (value: unknown, max: number): string =>
  typeof value === 'string' ? cutText(decodeEntities(value).trim(), max) : '';

/** A filter that can have several values: `?place=Pune&place=Indore` */
const list = (max = 120) =>
  raw.transform((value): string[] => {
    const values = (Array.isArray(value) ? value : [value])
      .map((v) => clean(v, max))
      .filter(Boolean);
    return [...new Set(values)].slice(0, MAX_VALUES);
  });

const oneOf = <T extends string>(allowed: readonly T[]) =>
  list().transform((values) =>
    values.filter((v): v is T => (allowed as readonly string[]).includes(v))
  );

const choice = <T extends string>(allowed: readonly T[]) =>
  raw.transform((value): T | '' =>
    (allowed as readonly unknown[]).includes(value) ? (value as T) : ''
  );

const flag = raw.transform((value) => value === '1' || value === 'true');

const wholeNumber = (min: number, max: number, fallback: number) =>
  raw.transform((value) => {
    const n = typeof value === 'string' && /^\d{1,9}$/.test(value) ? Number(value) : fallback;
    return Math.min(max, Math.max(min, n));
  });

/** Someone's years of experience, and "FRESHER" */
export const EXPERIENCE_YEARS = [1, 2, 3, 5, 8, 10, 15] as const;
const EXPERIENCE = ['FRESHER', ...EXPERIENCE_YEARS.map(String)];

/** The least pay, in rupees a year */
export const PAY_STEPS = [
  120_000, 180_000, 240_000, 300_000, 500_000, 1_000_000, 1_500_000, 2_000_000,
] as const;

const CONTACT_WAYS = ['call', 'whatsapp', 'email', 'apply'] as const;
type ContactWay = (typeof CONTACT_WAYS)[number];

export const PAGE_SIZES = [10, 20, 50] as const;

export const feedQuery = z.object({
  q: raw.transform((value) => clean(value, 200)),
  type: choice(Object.values(CommunityPostType)),
  // As the place search reads them (services/places): "Bangalore" and
  // "Bengaluru, Karnataka" are one, "Pune District" the district
  place: list().transform((values) => [...new Set(values.map(askedPlaceName).filter(Boolean))]),
  role: list().transform((values) => values.map((v) => searchable(v)).filter(Boolean)),
  industry: list(),
  experience: oneOf(EXPERIENCE),
  pay: wholeNumber(0, 100_000_000, 0),
  jobType: oneOf(Object.values(JobType)),
  workMode: oneOf(Object.values(WorkMode)),
  shift: oneOf(Object.values(ShiftType)),
  education: oneOf(Object.values(EducationLevel)),
  walkIn: choice(['any', 'week', 'today']),
  label: list(60),
  tag: list(60).transform((values) =>
    values.map((v) => hashtagKey(v)).filter((v): v is string => v !== null)
  ),
  publisher: list(100),
  contact: oneOf(CONTACT_WAYS),
  media: flag,
  posted: choice(['today', '3', '7', '30']),
  /** Closed posts as well as open ones */
  closed: flag,
  sort: choice(COMMUNITY_SORTS),
  page: wholeNumber(1, 100_000, 1),
  size: raw.transform((value) => PAGE_SIZES.find((n) => String(n) === value) ?? null),
  /** With Newest sorting: the pages as they were then, so new posts don't move them */
  asOf: raw.transform((value) => {
    const at = typeof value === 'string' ? new Date(value) : null;
    return at && !Number.isNaN(at.getTime()) ? at : null;
  }),
});

export type FeedQuery = z.infer<typeof feedQuery>;

export const FILTER_KEYS = [
  'type',
  'place',
  'role',
  'industry',
  'experience',
  'pay',
  'jobType',
  'workMode',
  'shift',
  'education',
  'walkIn',
  'label',
  'tag',
  'publisher',
  'contact',
  'media',
  'posted',
  'closed',
] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];

const isSet = (value: unknown): boolean =>
  Array.isArray(value) ? value.length > 0 : Boolean(value);

/** Nothing is searched for or filtered: the feed as it opens */
export const isUnfiltered = (f: FeedQuery): boolean =>
  !searchable(f.q) && FILTER_KEYS.every((key) => !isSet(f[key]));

/** The same request always has the same name, whatever order its values came in. */
export function nameOf(f: FeedQuery, keys: ReadonlyArray<keyof FeedQuery>): string {
  return JSON.stringify(
    keys.map((key) => {
      const value = f[key];
      return Array.isArray(value) ? [...value].sort() : value;
    })
  );
}

/** A sort that Settings still allows (Most useful needs Useful, say), or the usual one. */
export function sortFor(f: FeedQuery, settings: CommunitySettings): CommunitySort {
  const allowed = (sort: CommunitySort) =>
    (sort !== 'useful' || settings.reactions.useful) &&
    (sort !== 'shared' || settings.reactions.share);
  if (f.sort && allowed(f.sort)) return f.sort;
  return allowed(settings.feed.sort) ? settings.feed.sort : 'newest';
}

// ── SQL ───────────────────────────────────────────────────────────────

export const ORDER: Record<CommunitySort, Prisma.Sql> = {
  newest: Prisma.sql`p."feedAt" DESC, p."id" DESC`,
  trending: Prisma.sql`p."trendScore" DESC, p."feedAt" DESC, p."id" DESC`,
  useful: Prisma.sql`p."usefulCount" DESC, p."feedAt" DESC, p."id" DESC`,
  shared: Prisma.sql`p."shareCount" DESC, p."feedAt" DESC, p."id" DESC`,
  viewed: Prisma.sql`p."viewCount" DESC, p."feedAt" DESC, p."id" DESC`,
  closing: Prisma.sql`p."endsAt" ASC NULLS LAST, p."feedAt" DESC, p."id" DESC`,
};

export const allOf = (parts: Prisma.Sql[]): Prisma.Sql => Prisma.join(parts, ' AND ');
const any = (parts: Prisma.Sql[]): Prisma.Sql => Prisma.sql`(${Prisma.join(parts, ' OR ')})`;

/** Someone with so many years of experience, or a fresher, can apply for a role. */
export function experienceFits(value: string): Prisma.Sql {
  if (value === 'FRESHER') return Prisma.sql`r."freshers"`;
  const years = Number(value);
  return Prisma.sql`((r."experienceMin" IS NOT NULL OR r."experienceMax" IS NOT NULL)
    AND COALESCE(r."experienceMin", 0) <= ${years}::float8
    AND COALESCE(r."experienceMax", 99) >= ${years}::float8)`;
}

export const payFits = (least: number): Prisma.Sql => Prisma.sql`r."payYearMax" >= ${least}::int`;

/** A walk-in that isn't over, or one on any of some days. One without dates is in neither. */
export function walkInFits(when: 'any' | 'week' | 'today', now: Date): Prisma.Sql {
  const day = indiaDay(now);
  const today = dateColumn(day);
  if (when === 'any') {
    return Prisma.sql`(q."walkIn" AND (q."walkInTo" IS NULL OR q."walkInTo" >= ${today}::date))`;
  }
  const last = dateColumn(when === 'week' ? addDays(day, 6) : day);
  return Prisma.sql`(q."walkIn" AND q."walkInTo" >= ${today}::date
    AND (q."walkInFrom" IS NULL OR q."walkInFrom" <= ${last}::date))`;
}

/** Posted today, or in the last so many days (today's included), in India */
export function postedSince(posted: 'today' | '3' | '7' | '30', now: Date): Date {
  const days = posted === 'today' ? 1 : Number(posted);
  return startOfIndiaDay(addDays(indiaDay(now), 1 - days));
}

const CONTACT_COLUMN: Record<ContactWay, Prisma.Sql> = {
  call: Prisma.sql`p."hasCall"`,
  whatsapp: Prisma.sql`p."hasWhatsapp"`,
  email: Prisma.sql`p."hasEmail"`,
  apply: Prisma.sql`p."hasApplyLink"`,
};

/** What a search must match: a post number, or every word of it. */
function searchFits(q: string): Prisma.Sql | null {
  const number = /^\s*(?:cf\s*-?|#)\s*(\d{1,9})\s*$/i.exec(q);
  if (number) return Prisma.sql`p."number" = ${Number(number[1])}::int`;
  const words = searchWords(q)
    // Hashtags are saved without the #
    .map((word) => word.replace(/^#+/, ''))
    .filter(Boolean);
  if (words.length === 0) return null;
  const matched = allOf(
    words.map((word) => {
      const pattern = `%${word.replace(/[\\%_]/g, '\\$&')}%`;
      return Prisma.sql`p."searchText" LIKE ${pattern}`;
    })
  );
  // A bare number can be a post's
  return /^\s*\d{1,9}\s*$/.test(q)
    ? any([Prisma.sql`p."number" = ${Number(q.trim())}::int`, Prisma.sql`(${matched})`])
    : matched;
}

/** The conditions of a request: one for each filter that's set */
export interface Conditions {
  /** Whether a filter is set */
  has: (key: FilterKey) => boolean;
  /** Everything a post must match, leaving one filter out */
  posts: (except?: FilterKey) => Prisma.Sql;
  /** Everything one of its roles must match, leaving one filter out; empty: nothing */
  roles: (except?: FilterKey) => Prisma.Sql[];
}

const ROLE_FILTERS = [
  'role',
  'experience',
  'pay',
  'jobType',
  'workMode',
  'shift',
  'education',
] as const satisfies readonly FilterKey[];

/**
 * The SQL for a request. It's about a post `p`, its requirement `q` (a left
 * join) and, for a role's own filters, a role `r`.
 */
export function conditionsOf(f: FeedQuery, now: Date): Conditions {
  const onPost: Partial<Record<FilterKey, Prisma.Sql>> = {};
  const onRole: Partial<Record<FilterKey, Prisma.Sql>> = {};
  const matches = (column: Prisma.Sql, values: string[]) =>
    Prisma.sql`${column}::text = ANY(${values}::text[])`;
  /** Any spelling: "urgent" and "Urgent" are one label */
  const lower = (values: string[]) => values.map((v) => v.toLowerCase());

  if (f.type) onPost.type = Prisma.sql`p."type"::text = ${f.type}`;
  if (f.industry.length > 0) {
    onPost.industry = Prisma.sql`lower(q."industry") = ANY(${lower(f.industry)}::text[])`;
  }
  if (f.walkIn) onPost.walkIn = walkInFits(f.walkIn, now);
  if (f.label.length > 0) {
    onPost.label = Prisma.sql`EXISTS (SELECT 1 FROM unnest(p."labels") AS l
      WHERE lower(l) = ANY(${lower(f.label)}::text[]))`;
  }
  if (f.tag.length > 0) onPost.tag = Prisma.sql`p."hashtags" && ${f.tag}::text[]`;
  if (f.publisher.length > 0) {
    onPost.publisher = Prisma.sql`COALESCE(p."publisherName", 'default') = ANY(${f.publisher}::text[])`;
  }
  if (f.contact.length > 0) {
    // Closed posts never give their contacts out
    onPost.contact = Prisma.sql`(${openAt(now)} AND ${any(f.contact.map((c) => CONTACT_COLUMN[c]))})`;
  }
  if (f.media) onPost.media = Prisma.sql`p."hasMedia"`;
  if (f.posted) onPost.posted = Prisma.sql`p."feedAt" >= ${postedSince(f.posted, now)}`;

  if (f.role.length > 0) onRole.role = matches(Prisma.sql`r."titleKey"`, f.role);
  if (f.experience.length > 0) onRole.experience = any(f.experience.map(experienceFits));
  if (f.pay > 0) onRole.pay = payFits(f.pay);
  if (f.jobType.length > 0) onRole.jobType = matches(Prisma.sql`r."jobType"`, f.jobType);
  if (f.workMode.length > 0) onRole.workMode = matches(Prisma.sql`r."workMode"`, f.workMode);
  if (f.shift.length > 0) onRole.shift = matches(Prisma.sql`r."shift"`, f.shift);
  if (f.education.length > 0) onRole.education = matches(Prisma.sql`r."education"`, f.education);

  const search = searchFits(f.q);

  // Every name a post's places may hold for the places asked for: a state's
  // towns, a district's, a region's cities (services/places); none for India
  const placeNames = f.place.length > 0 ? placeNamesAsked(f.place) : null;
  const ofRoles = (except?: FilterKey): Prisma.Sql[] => {
    const parts = ROLE_FILTERS.flatMap((key) => {
      const condition = key === except ? undefined : onRole[key];
      return condition ? [condition] : [];
    });
    // The place is a role's own when anything else about the role is asked for
    if (parts.length > 0 && placeNames && except !== 'place') {
      parts.push(Prisma.sql`r."places" && ${placeNames}::text[]`);
    }
    return parts;
  };

  return {
    has: (key) => isSet(f[key]),
    roles: ofRoles,
    posts: (except) => {
      const parts = [VISIBLE];
      if (!f.closed && except !== 'closed') parts.push(openAt(now));
      if (search) parts.push(search);
      for (const [key, condition] of Object.entries(onPost)) {
        if (key !== except) parts.push(condition);
      }
      const roles = ofRoles(except);
      if (roles.length > 0) {
        parts.push(Prisma.sql`EXISTS (SELECT 1 FROM "CommunityRequirementRole" r
          WHERE r."postId" = p."id" AND ${allOf(roles)})`);
      } else if (placeNames && except !== 'place') {
        parts.push(Prisma.sql`p."places" && ${placeNames}::text[]`);
      }
      return allOf(parts);
    },
  };
}
