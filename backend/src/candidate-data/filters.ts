/**
 * Who is on the candidate data desk: the filters and the sort orders
 * ═══════════════════════════════════════════════════════════════════════
 *
 * One filter shape serves the search (GET, from the query string, where a
 * list arrives comma-separated) and the exports (POST, in the body, where it
 * arrives as an array). `candidateWhere` turns it into the Prisma query.
 *
 * Always: candidates only, and never anyone who asked for their account to be
 * deleted. By default only accounts that are active and not suspended
 * (`status: 'all'` takes everyone else too).
 */
import {
  EducationLevel,
  ExperienceLevel,
  JobType,
  NoticePeriod,
  OpenToWorkStatus,
  type Prisma,
  Role,
  WorkMode,
  WorkStatus,
} from '@prisma/client';
import { z } from 'zod';
import { placeNamesOf, placeStatesOf } from '../services/places/db';

/** The most candidates one search page shows. */
export const MAX_PAGE_SIZE = 100;
/** The most candidates ticked by hand that one export takes. */
export const MAX_SELECTED = 5000;

const DAY_MS = 24 * 60 * 60 * 1000;

/** '' and null from a form or a query string mean "not set". */
const unset = (v: unknown) => (v === '' || v === null ? undefined : v);

/** A list: an array, or a comma-separated string (query string). */
const listOf = <T extends z.ZodType>(item: T, max: number) =>
  z.preprocess(
    (v) =>
      typeof v === 'string'
        ? v
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : unset(v),
    z.array(item).max(max).optional()
  );

const words = (maxItems: number, maxLength: number) =>
  listOf(z.string().trim().min(1).max(maxLength), maxItems);

const enumList = <E extends Record<string, string>>(e: E) =>
  listOf(z.nativeEnum(e), Object.keys(e).length);

const flag = z.preprocess(
  (v) => (v === 'true' ? true : v === 'false' ? false : unset(v)),
  z.boolean().optional()
);

/** Text; blank (spaces only) means not set. */
const text = (max: number) =>
  z.preprocess(
    (v) => (typeof v === 'string' ? v.trim() || undefined : unset(v)),
    z.string().max(max).optional()
  );

const number = (min: number, max: number) =>
  z.preprocess(unset, z.coerce.number().min(min).max(max).optional());

const whole = (min: number, max: number) =>
  z.preprocess(unset, z.coerce.number().int().min(min).max(max).optional());

const instant = z.preprocess(
  unset,
  z
    .string()
    .max(40)
    .refine((v) => !Number.isNaN(Date.parse(v)), 'Not a date')
    .optional()
);

export const candidateFilterSchema = z.object({
  /** Name; with private details, also email or phone */
  q: text(120),
  /** Headline, role, company, summary, functional area or a skill */
  keywords: text(200),
  skills: words(40, 60),
  skillMatch: z.preprocess(unset, z.enum(['any', 'all']).optional()),
  /** City, state or current location (with alsoPreferred, preferred locations too) */
  locations: words(20, 80),
  alsoPreferred: flag,
  expMin: number(0, 60),
  expMax: number(0, 60),
  experienceLevels: enumList(ExperienceLevel),
  /** Freshers, experienced (any level) or not chosen yet (27 Nov 2026; services/career-stage.ts) */
  careerStage: z.preprocess(unset, z.enum(['FRESHER', 'EXPERIENCED', 'UNSET']).optional()),
  noticePeriods: enumList(NoticePeriod),
  workStatuses: enumList(WorkStatus),
  openToWork: enumList(OpenToWorkStatus),
  educationLevels: enumList(EducationLevel),
  jobTypes: enumList(JobType),
  workModes: enumList(WorkMode),
  industry: text(120),
  company: text(120),
  /** Expected salary (a year) a budget allows; candidates who haven't said are kept */
  salaryUpTo: number(0, 1_000_000_000),
  relocate: flag,
  servingNotice: flag,
  /** Anonymous to employers (STAGE-FEATURES EP4) */
  anonymous: flag,
  hasCv: flag,
  emailVerified: flag,
  mobileVerified: flag,
  minCompleteness: whole(0, 100),
  registeredFrom: instant,
  registeredTo: instant,
  activeWithinDays: whole(1, 3650),
  status: z.preprocess(unset, z.enum(['active', 'all']).optional()),
});

export type CandidateFilter = z.infer<typeof candidateFilterSchema>;

export const SORTS = {
  recent: 'Newest sign-ups',
  active: 'Recently active',
  updated: 'Recently updated profiles',
  experience: 'Most experience',
  complete: 'Most complete profiles',
  name: 'Name (A–Z)',
} as const;

export type CandidateSort = keyof typeof SORTS;

export const sortSchema = z.preprocess(
  unset,
  z.enum(Object.keys(SORTS) as [CandidateSort, ...CandidateSort[]]).optional()
);

/** Ties broken by id, so pages and batches never repeat or skip anyone. */
export function candidateOrder(
  sort: CandidateSort | undefined
): Prisma.CandidateProfileOrderByWithRelationInput[] {
  switch (sort) {
    case 'active':
      return [{ user: { lastActiveAt: { sort: 'desc', nulls: 'last' } } }, { id: 'asc' }];
    case 'updated':
      return [{ updatedAt: 'desc' }, { id: 'asc' }];
    case 'experience':
      return [{ experienceYears: 'desc' }, { id: 'asc' }];
    case 'complete':
      return [{ profileCompleteness: 'desc' }, { updatedAt: 'desc' }, { id: 'asc' }];
    case 'name':
      return [
        { user: { firstName: { sort: 'asc', nulls: 'last' } } },
        { user: { lastName: { sort: 'asc', nulls: 'last' } } },
        { id: 'asc' },
      ];
    case 'recent':
    default:
      return [{ user: { createdAt: 'desc' } }, { id: 'asc' }];
  }
}

/**
 * The ways a word is likely written in a list of tags (skills, preferred
 * places): a string[] column matches exactly, so "react" also looks for
 * "React" and "REACT".
 */
export function spellings(word: string): string[] {
  const w = word.trim();
  const lower = w.toLowerCase();
  const title = lower.replace(/\b\p{L}/gu, (c) => c.toUpperCase());
  const first = lower.charAt(0).toUpperCase() + lower.slice(1);
  return [...new Set([w, lower, w.toUpperCase(), title, first])];
}

const has = (q: string) => ({ contains: q, mode: 'insensitive' as const });

/** First or last name holds every word typed ("asha verma"). */
function nameMatches(q: string): Prisma.CandidateProfileWhereInput[] {
  const parts = q.split(/\s+/).filter(Boolean).slice(0, 4);
  const one = (w: string): Prisma.CandidateProfileWhereInput => ({
    OR: [{ user: { firstName: has(w) } }, { user: { lastName: has(w) } }],
  });
  return parts.length > 1 ? [{ AND: parts.map(one) }] : [one(q)];
}

/**
 * The Prisma query for a filter. `canPrivate`: the admin may see private
 * details, so `q` also finds a candidate by email or phone number (without
 * it, by name only: a search mustn't confirm whose number it is).
 */
export function candidateWhere(
  f: CandidateFilter,
  opts: { canPrivate: boolean; ids?: string[]; now?: Date }
): Prisma.CandidateProfileWhereInput {
  const now = opts.now ?? new Date();
  const user: Prisma.UserWhereInput = { role: Role.CANDIDATE, deletionRequestedAt: null };
  if ((f.status ?? 'active') === 'active') {
    user.isActive = true;
    user.isSuspended = false;
  }
  if (f.emailVerified !== undefined) user.isEmailVerified = f.emailVerified;
  if (f.mobileVerified !== undefined) user.isMobileVerified = f.mobileVerified;
  if (f.registeredFrom || f.registeredTo) {
    user.createdAt = {
      ...(f.registeredFrom ? { gte: new Date(f.registeredFrom) } : {}),
      ...(f.registeredTo ? { lte: new Date(f.registeredTo) } : {}),
    };
  }
  if (f.activeWithinDays) {
    user.lastActiveAt = { gte: new Date(now.getTime() - f.activeWithinDays * DAY_MS) };
  }

  const and: Prisma.CandidateProfileWhereInput[] = [{ user }];
  if (opts.ids) and.push({ userId: { in: opts.ids } });

  if (f.q) {
    const or = nameMatches(f.q);
    if (opts.canPrivate) {
      or.push({ user: { email: has(f.q) } }, { alternateEmail: has(f.q) });
      const digits = f.q.replace(/\D/g, '');
      if (digits.length >= 4) {
        or.push(
          { user: { mobileNumber: { contains: digits } } },
          { user: { whatsappNumber: { contains: digits } } },
          { phone: { contains: digits } },
          { alternatePhone: { contains: digits } }
        );
      }
    }
    and.push({ OR: or });
  }

  if (f.keywords) {
    and.push({
      OR: [
        { headline: has(f.keywords) },
        { currentRole: has(f.keywords) },
        { currentCompany: has(f.keywords) },
        { functionalArea: has(f.keywords) },
        { bio: has(f.keywords) },
        { skills: { hasSome: spellings(f.keywords) } },
      ],
    });
  }

  if (f.skills?.length) {
    const each = f.skills.map(
      (s): Prisma.CandidateProfileWhereInput => ({ skills: { hasSome: spellings(s) } })
    );
    and.push(f.skillMatch === 'all' ? { AND: each } : { OR: each });
  }

  // A place as typed, and any town within it (services/places): "Maharashtra"
  // finds Pune's people, "Gurgaon" Gurugram's. India narrows nothing.
  if (f.locations?.length && !f.locations.some((place) => placeNamesOf(place, 1) === null)) {
    and.push({
      OR: f.locations.flatMap((place): Prisma.CandidateProfileWhereInput[] => {
        const names = placeNamesOf(place, 300) ?? [];
        return [
          { city: has(place) },
          { state: has(place) },
          { currentLocation: has(place) },
          ...(names.length > 0 ? [{ city: { in: names, mode: 'insensitive' as const } }] : []),
          ...placeStatesOf(place).map((state) => ({
            state: { equals: state, mode: 'insensitive' as const },
          })),
          ...names.slice(0, 30).map((name) => ({ currentLocation: has(name) })),
          ...(f.alsoPreferred
            ? [{ preferredLocations: { hasSome: [...spellings(place), ...names.slice(0, 300)] } }]
            : []),
        ];
      }),
    });
  }

  if (f.expMin !== undefined || f.expMax !== undefined) {
    // Typed the wrong way round: still the range meant
    const [lo, hi] =
      f.expMin !== undefined && f.expMax !== undefined && f.expMin > f.expMax
        ? [f.expMax, f.expMin]
        : [f.expMin, f.expMax];
    and.push({
      experienceYears: {
        ...(lo !== undefined ? { gte: lo } : {}),
        ...(hi !== undefined ? { lte: hi } : {}),
      },
    });
  }

  if (f.experienceLevels?.length) and.push({ experienceLevel: { in: f.experienceLevels } });
  if (f.careerStage === 'FRESHER') and.push({ experienceLevel: 'FRESHER' });
  else if (f.careerStage === 'EXPERIENCED') {
    and.push({ experienceLevel: { not: null } }, { experienceLevel: { not: 'FRESHER' } });
  } else if (f.careerStage === 'UNSET') and.push({ experienceLevel: null });
  if (f.noticePeriods?.length) and.push({ noticePeriod: { in: f.noticePeriods } });
  if (f.workStatuses?.length) and.push({ workStatus: { in: f.workStatuses } });
  if (f.openToWork?.length) and.push({ openToWork: { in: f.openToWork } });
  if (f.educationLevels?.length) and.push({ highestEducationLevel: { in: f.educationLevels } });
  if (f.jobTypes?.length) and.push({ preferredJobType: { hasSome: f.jobTypes } });
  if (f.workModes?.length) and.push({ preferredWorkMode: { hasSome: f.workModes } });

  if (f.industry) {
    and.push({
      OR: [
        { currentIndustry: has(f.industry) },
        { preferredIndustries: { hasSome: spellings(f.industry) } },
      ],
    });
  }
  if (f.company) and.push({ currentCompany: has(f.company) });

  if (f.salaryUpTo !== undefined) {
    and.push({
      OR: [{ expectedSalaryMin: null }, { expectedSalaryMin: { lte: f.salaryUpTo } }],
    });
  }

  if (f.relocate !== undefined) and.push({ willingToRelocate: f.relocate });
  if (f.servingNotice !== undefined) and.push({ servingNoticePeriod: f.servingNotice });
  if (f.anonymous !== undefined) and.push({ anonymousToEmployers: f.anonymous });
  if (f.hasCv === true) {
    and.push({ OR: [{ resume: { not: null } }, { generatedResumeUrl: { not: null } }] });
  } else if (f.hasCv === false) {
    and.push({ resume: null, generatedResumeUrl: null });
  }
  if (f.minCompleteness) and.push({ profileCompleteness: { gte: f.minCompleteness } });

  return { AND: and };
}

/** The filters that were set, for the audit entry and the export's notes. */
export function filtersInUse(f: CandidateFilter): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(f).filter(
      ([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && v.length === 0)
    )
  );
}
