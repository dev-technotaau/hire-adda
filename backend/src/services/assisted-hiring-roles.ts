/**
 * Assisted Hiring's roles (27 Nov 2026; docs/assisted-hiring-quotes/PLAN.md)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A request hires for one or more roles, each with its vacancies, a level
 * and a CTC band, and the offer that sold it promised a number of profiles
 * per role. This file holds what the quote, the offer, the request and both
 * sides' pages share:
 * - the levels, CTC bands, work modes, employment types and timelines;
 * - the profiles an offer suggests for a role (3 per vacancy, at least 5,
 *   at most 60: settings) and a role's cap (twice what it promised: the
 *   employer's one ask for more);
 * - reading a quote's requirements and an offer's roles, which are JSON;
 * - the one role a request from before roles gets (`ensureRoles`), so every
 *   request reads the same way.
 */
import { z } from 'zod';
import { AssistedHiringLevel, Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { BadRequestError } from '../exceptions';
import type { AssistedHiringSettings } from './assisted-hiring-settings.service';

// =====================================================================
// The vocabulary
// =====================================================================

export const LEVELS = [
  AssistedHiringLevel.ENTRY,
  AssistedHiringLevel.MID,
  AssistedHiringLevel.SENIOR,
  AssistedHiringLevel.EXECUTIVE,
  AssistedHiringLevel.SPECIALIZED,
] as const;

export const LEVEL_LABEL: Record<AssistedHiringLevel, string> = {
  ENTRY: 'Entry level',
  MID: 'Mid level',
  SENIOR: 'Senior',
  EXECUTIVE: 'Executive',
  SPECIALIZED: 'Specialized',
};

/**
 * CTC bands, in lakh a year. Each suggests a level (Specialized is chosen by
 * the employer: a niche skill at any salary).
 */
export const CTC_BANDS = [
  { key: '0-3', label: 'Up to ₹3 lakh', min: 0, max: 3, level: AssistedHiringLevel.ENTRY },
  { key: '3-5', label: '₹3–5 lakh', min: 3, max: 5, level: AssistedHiringLevel.ENTRY },
  { key: '5-10', label: '₹5–10 lakh', min: 5, max: 10, level: AssistedHiringLevel.MID },
  { key: '10-15', label: '₹10–15 lakh', min: 10, max: 15, level: AssistedHiringLevel.MID },
  { key: '15-30', label: '₹15–30 lakh', min: 15, max: 30, level: AssistedHiringLevel.SENIOR },
  { key: '30-50', label: '₹30–50 lakh', min: 30, max: 50, level: AssistedHiringLevel.EXECUTIVE },
  { key: '50-70', label: '₹50–70 lakh', min: 50, max: 70, level: AssistedHiringLevel.EXECUTIVE },
  {
    key: '70+',
    label: '₹70 lakh and above',
    min: 70,
    max: null,
    level: AssistedHiringLevel.EXECUTIVE,
  },
] as const;

export type CtcBandKey = (typeof CTC_BANDS)[number]['key'];
export const CTC_BAND_KEYS = CTC_BANDS.map((b) => b.key) as [CtcBandKey, ...CtcBandKey[]];

export const ctcBandLabel = (key: string | null | undefined): string | null =>
  CTC_BANDS.find((b) => b.key === key)?.label ?? null;

/** The level a CTC band suggests */
export const levelForBand = (key: string | null | undefined): AssistedHiringLevel | null =>
  CTC_BANDS.find((b) => b.key === key)?.level ?? null;

export const WORK_MODES = ['ONSITE', 'HYBRID', 'REMOTE'] as const;
export const WORK_MODE_LABEL: Record<(typeof WORK_MODES)[number], string> = {
  ONSITE: 'On-site',
  HYBRID: 'Hybrid',
  REMOTE: 'Remote',
};

export const EMPLOYMENT_TYPES = [
  'FULL_TIME',
  'PART_TIME',
  'CONTRACT',
  'INTERNSHIP',
  'FREELANCE',
  'TEMPORARY',
] as const;
export const EMPLOYMENT_TYPE_LABEL: Record<(typeof EMPLOYMENT_TYPES)[number], string> = {
  FULL_TIME: 'Full time',
  PART_TIME: 'Part time',
  CONTRACT: 'Contract',
  INTERNSHIP: 'Internship',
  FREELANCE: 'Freelance',
  TEMPORARY: 'Temporary',
};

export const HIRING_TIMELINES = [
  'IMMEDIATE',
  'WITHIN_2_WEEKS',
  'WITHIN_A_MONTH',
  'WITHIN_3_MONTHS',
  'FLEXIBLE',
] as const;
export type HiringTimeline = (typeof HIRING_TIMELINES)[number];
export const HIRING_TIMELINE_LABEL: Record<HiringTimeline, string> = {
  IMMEDIATE: 'Immediately',
  WITHIN_2_WEEKS: 'Within 2 weeks',
  WITHIN_A_MONTH: 'Within a month',
  WITHIN_3_MONTHS: 'Within 3 months',
  FLEXIBLE: 'Flexible',
};

/**
 * What the team did with a candidate before putting them forward (27 Nov
 * 2026): ticked on the shortlist, shown to the employer with the profile, in
 * the export and the webhook.
 */
export const SCREENING_STEPS = [
  'PHONE_SCREENED',
  'INTEREST_CONFIRMED',
  'CTC_CONFIRMED',
  'NOTICE_CONFIRMED',
  'LOCATION_CONFIRMED',
  'SKILLS_CHECKED',
  'CV_CHECKED',
  'INTERVIEW_AVAILABLE',
] as const;
export type ScreeningStep = (typeof SCREENING_STEPS)[number];
export const SCREENING_STEP_LABEL: Record<ScreeningStep, string> = {
  PHONE_SCREENED: 'Phone screened',
  INTEREST_CONFIRMED: 'Interested in the role',
  CTC_CONFIRMED: 'Salary expectation confirmed',
  NOTICE_CONFIRMED: 'Notice period confirmed',
  LOCATION_CONFIRMED: 'Location confirmed',
  SKILLS_CHECKED: 'Key skills checked',
  CV_CHECKED: 'CV details checked',
  INTERVIEW_AVAILABLE: 'Available for interviews',
};

/** The screening steps as words, in order ([] for anything unknown) */
export const screeningLabels = (steps: readonly string[] | null | undefined): string[] =>
  SCREENING_STEPS.filter((s) => steps?.includes(s)).map((s) => SCREENING_STEP_LABEL[s]);

/** Most roles one quote, offer or request holds */
export const MAX_ROLES = 25;
/** Most vacancies one role has */
export const MAX_VACANCIES = 500;
/** Most profiles staff may promise for one role (whatever the settings say) */
export const MAX_COMMITTED_PROFILES = 200;

// =====================================================================
// Profiles per role
// =====================================================================

/**
 * The profiles an offer suggests for a role: `profilesPerVacancy` for each
 * vacancy, never fewer than `minProfilesPerRole` nor more than
 * `maxProfilesPerRole` (3, 5 and 60 by default: one vacancy 5, two 6, five
 * 15, ten 30). Staff can set any number on the offer.
 */
export function suggestedProfiles(
  vacancies: number,
  delivery: Pick<
    AssistedHiringSettings['delivery'],
    'profilesPerVacancy' | 'minProfilesPerRole' | 'maxProfilesPerRole'
  >
): number {
  const v = Math.max(1, Math.floor(Number.isFinite(vacancies) ? vacancies : 1));
  return Math.min(
    delivery.maxProfilesPerRole,
    Math.max(delivery.minProfilesPerRole, delivery.profilesPerVacancy * v)
  );
}

/** The most profiles a role may hold, delivered or not: twice what it promised */
export const roleCap = (profilesCommitted: number): number =>
  Math.max(1, Math.floor(profilesCommitted)) * 2;

// =====================================================================
// The quote form's requirements (QuoteRequest.requirements)
// =====================================================================

const text = (max: number) => z.string().trim().min(1).max(max);
const words = (max: number, each: number) =>
  z
    .array(z.string().trim().max(each))
    .max(max)
    .transform((list) => [...new Set(list.filter(Boolean))]);

/** One role on the employer's quote form */
export const quoteRoleSchema = z
  .object({
    title: z.string().trim().min(2, 'Name the role').max(160),
    vacancies: z.number().int().min(1).max(MAX_VACANCIES),
    level: z.enum(LEVELS),
    ctcBand: z.enum(CTC_BAND_KEYS),
    // Kept to fit the form's body limit (27 Nov 2026: 25 full roles were ~130 KB)
    locations: words(10, 100).default([]),
    workMode: z.enum(WORK_MODES).optional(),
    employmentType: z.enum(EMPLOYMENT_TYPES).optional(),
    experienceMin: z.number().int().min(0).max(50).optional(),
    experienceMax: z.number().int().min(0).max(60).optional(),
    skills: words(30, 60).default([]),
    notes: z.string().trim().max(1000).optional(),
  })
  .refine(
    (r) =>
      r.experienceMin === undefined ||
      r.experienceMax === undefined ||
      r.experienceMin <= r.experienceMax,
    { message: 'The most experience must be at least the least', path: ['experienceMax'] }
  );

export type QuoteRole = z.infer<typeof quoteRoleSchema>;

/**
 * Everything an Assisted Hiring quote asks besides the contact details. No
 * WhatsApp opt-in: WhatsApp goes only to an account's verified number, never
 * to a number typed on a form.
 */
export const assistedHiringRequirementsSchema = z.object({
  roles: z.array(quoteRoleSchema).min(1, 'Add at least one role').max(MAX_ROLES),
  hiringTimeline: z.enum(HIRING_TIMELINES),
  industry: text(120).optional(),
  companyWebsite: text(300).optional(),
  companyCity: text(120).optional(),
});

export type AssistedHiringRequirements = z.infer<typeof assistedHiringRequirementsSchema>;

/** "Mid level · ₹5–10 lakh · Bengaluru, Pune · Hybrid" (emails and lists) */
export function roleDetail(role: {
  level?: AssistedHiringLevel | null;
  ctcBand?: string | null;
  locations?: string[] | null;
  workMode?: string | null;
}): string {
  return [
    role.level ? LEVEL_LABEL[role.level] : null,
    ctcBandLabel(role.ctcBand),
    role.locations?.length ? role.locations.slice(0, 3).join(', ') : null,
    role.workMode && role.workMode in WORK_MODE_LABEL
      ? WORK_MODE_LABEL[role.workMode as keyof typeof WORK_MODE_LABEL]
      : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * The quote's `hiringNeed` for an Assisted Hiring quote: its roles in a line
 * each ("Sales Executive: 3 vacancies (Mid level · ₹5–10 lakh)"), for the
 * quotes list and anything that reads only the text.
 */
export function requirementsSummary(requirements: AssistedHiringRequirements): string {
  const lines = requirements.roles.map((r) => {
    const detail = roleDetail(r);
    return `${r.title}: ${plural(r.vacancies, 'vacancy', 'vacancies')}${detail ? ` (${detail})` : ''}`;
  });
  lines.push(`Hiring: ${HIRING_TIMELINE_LABEL[requirements.hiringTimeline]}`);
  const out = lines.join('\n');
  return out.length > 2000 ? `${out.slice(0, 1999)}…` : out;
}

/** A quote's stored requirements, read back (null when it has none or they don't parse) */
export function readRequirements(value: unknown): AssistedHiringRequirements | null {
  const obj = value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  if (!obj) return null;
  const parsed = assistedHiringRequirementsSchema.safeParse(obj);
  return parsed.success ? parsed.data : null;
}

export const totalVacancies = (roles: Array<{ vacancies: number }>): number =>
  roles.reduce((sum, r) => sum + Math.max(0, Math.floor(r.vacancies)), 0);

// =====================================================================
// An offer's roles (CustomPlanOffer.hiringRoles)
// =====================================================================

/** One role an offer sells, with the profiles it promises */
export const offerRoleSchema = z.object({
  title: z.string().trim().min(2, 'Name the role').max(160),
  vacancies: z.number().int().min(1).max(MAX_VACANCIES),
  level: z.enum(LEVELS).nullable().optional(),
  ctcBand: z.enum(CTC_BAND_KEYS).nullable().optional(),
  profilesCommitted: z.number().int().min(1).max(MAX_COMMITTED_PROFILES),
});

export type OfferRole = z.infer<typeof offerRoleSchema>;

export const offerRolesSchema = z
  .array(offerRoleSchema)
  .min(1, 'Add at least one role')
  .max(MAX_ROLES);

/** An offer's stored roles, read back ([] when it has none or they don't parse) */
export function readOfferRoles(value: unknown): OfferRole[] {
  const parsed = offerRolesSchema.safeParse(value);
  return parsed.success ? parsed.data : [];
}

/** The roles an offer starts from: the quote's, each with its suggested profiles */
export function offerRolesFromQuote(
  requirements: AssistedHiringRequirements | null,
  delivery: Parameters<typeof suggestedProfiles>[1]
): OfferRole[] {
  return (requirements?.roles ?? []).map((r) => ({
    title: r.title,
    vacancies: r.vacancies,
    level: r.level,
    ctcBand: r.ctcBand,
    profilesCommitted: suggestedProfiles(r.vacancies, delivery),
  }));
}

export const totalProfiles = (roles: Array<{ profilesCommitted: number }>): number =>
  roles.reduce((sum, r) => sum + Math.max(0, Math.floor(r.profilesCommitted)), 0);

// =====================================================================
// Words for notifications and the older single-role fields
// =====================================================================

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "Sales Executive (3 vacancies)", or "3 roles: Sales Executive, Accountant and 1 more" */
export function rolesPhrase(roles: Array<{ title: string; vacancies: number }>): string {
  if (roles.length === 0) return 'your roles';
  if (roles.length === 1) {
    const r = roles[0];
    return r.vacancies > 1
      ? `${r.title} (${plural(r.vacancies, 'vacancy', 'vacancies')})`
      : r.title;
  }
  const names = roles.map((r) => r.title);
  const shown =
    names.length > 3
      ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`
      : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `${roles.length} roles: ${shown}`;
}

/**
 * The request's own `roleTitle` (older pages, the queue's search, emails and
 * the approved WhatsApp templates, which say "for your {{role}} role"): the
 * one role's title, or the first with how many more ("Sales Executive (+2
 * more)").
 */
export function requestRoleTitle(roles: Array<{ title: string }>): string {
  if (roles.length === 0) return '';
  const first = roles[0].title.trim();
  const out = roles.length === 1 ? first : `${first} (+${roles.length - 1} more)`;
  return out.length > 160 ? `${out.slice(0, 159)}…` : out;
}

// =====================================================================
// A role's brief
// =====================================================================

/** What the employer (or the team) writes about a role */
export interface RoleBriefInput {
  title?: string | null;
  requirementText?: string | null;
  mustHaveSkills?: string[];
  niceToHaveSkills?: string[];
  education?: string | null;
  experienceMin?: number | null;
  experienceMax?: number | null;
  locations?: string[];
  workMode?: (typeof WORK_MODES)[number] | null;
  employmentType?: (typeof EMPLOYMENT_TYPES)[number] | null;
  noticePeriod?: string | null;
  /** Lakh a year */
  ctcMin?: number | null;
  ctcMax?: number | null;
  joinBy?: Date | null;
  notes?: string | null;
}

/** What only the team sets on a role (what was sold): with the brief, on the team's side */
export interface RoleTermsInput {
  vacancies?: number;
  level?: AssistedHiringLevel | null;
  ctcBand?: CtcBandKey | null;
  profilesCommitted?: number;
}

const BRIEF_KEYS = [
  'title',
  'requirementText',
  'mustHaveSkills',
  'niceToHaveSkills',
  'education',
  'experienceMin',
  'experienceMax',
  'locations',
  'workMode',
  'employmentType',
  'noticePeriod',
  'ctcMin',
  'ctcMax',
  'joinBy',
  'notes',
] as const;

const TERMS_KEYS = ['vacancies', 'level', 'ctcBand', 'profilesCommitted'] as const;

/** How a stored value compares (decimals and dates as plain values) */
const comparable = (v: unknown): unknown =>
  v instanceof Date
    ? v.toISOString()
    : v instanceof Prisma.Decimal
      ? Number(v)
      : v === undefined
        ? null
        : v;

/**
 * The fields of a role update that changed, as values to store. Text that
 * is empty clears the field; a title can't be cleared.
 */
export function roleChanges(
  role: Record<string, unknown>,
  input: RoleBriefInput & RoleTermsInput,
  opts: { terms: boolean }
): { data: Prisma.AssistedHiringRoleUpdateInput; changed: string[] } {
  const data: Record<string, unknown> = {};
  const changed: string[] = [];
  const keys: readonly string[] = opts.terms ? [...BRIEF_KEYS, ...TERMS_KEYS] : BRIEF_KEYS;
  for (const key of keys) {
    const raw = (input as Record<string, unknown>)[key];
    if (raw === undefined) continue;
    let next: unknown = typeof raw === 'string' ? raw.trim() || null : raw;
    if (key === 'title' && !next) continue;
    if (Array.isArray(next)) next = [...new Set(next.map((s) => String(s).trim()).filter(Boolean))];
    if (JSON.stringify(comparable(next)) === JSON.stringify(comparable(role[key]))) continue;
    data[key] = next;
    changed.push(key);
  }
  // With what it already holds (27 Nov 2026: a body with only the least
  // experience could leave it above the most)
  const after = (key: string): number | null => {
    const v = key in data ? data[key] : role[key];
    const n = comparable(v);
    return typeof n === 'number' ? n : null;
  };
  for (const [low, high, what] of [
    ['experienceMin', 'experienceMax', 'experience'],
    ['ctcMin', 'ctcMax', 'salary'],
  ] as const) {
    const a = after(low);
    const b = after(high);
    if (a !== null && b !== null && a > b) {
      throw new BadRequestError(`The lower ${what} figure is above the higher one.`);
    }
  }
  return { data: data as Prisma.AssistedHiringRoleUpdateInput, changed };
}

/** The title every request had before its brief (assisted-hiring.service PLACEHOLDER_ROLE) */
export const PLACEHOLDER_ROLE_TITLE = 'To be discussed on call';

/** A role's brief is in once it has a real title and a description */
export const roleBriefFilled = (role: { title: string; requirementText: string | null }) =>
  role.title.trim().length >= 2 &&
  role.title !== PLACEHOLDER_ROLE_TITLE &&
  Boolean(role.requirementText?.trim());

/**
 * A request bought on the old fixed plan (no offer behind it): its one role
 * holds what that plan allowed a request (Settings → Delivery → "most
 * profiles"); every other role holds twice what it promised.
 */
export const isLegacyRequest = (req: { offerId: string | null; source: string }) =>
  !req.offerId && req.source === 'ORDER';

/** The most profiles a role may hold, delivered or not */
export function roleCapFor(
  role: { profilesCommitted: number },
  legacy: boolean,
  delivery: Pick<AssistedHiringSettings['delivery'], 'maxProfiles'>
): number {
  return legacy
    ? Math.max(delivery.maxProfiles, role.profilesCommitted)
    : roleCap(role.profilesCommitted);
}

/**
 * A Hire Adda candidate's highest qualification from their profile's
 * education ("B.Tech in Computer Science, IIT Delhi, 2019"): the entry that
 * ended last, or is current.
 */
export function qualificationOf(education: unknown): string | null {
  if (!Array.isArray(education) || education.length === 0) return null;
  const year = (v: unknown) => {
    const d = typeof v === 'string' ? new Date(v) : null;
    return d && !Number.isNaN(d.getTime()) ? d.getFullYear() : null;
  };
  const entries = education
    .filter((e): e is Record<string, unknown> => Boolean(e) && typeof e === 'object')
    .map((e) => ({ e, end: year(e.endDate) ?? 9999 }))
    .sort((a, b) => b.end - a.end);
  const top = entries[0]?.e;
  if (!top) return null;
  const degree = typeof top.degree === 'string' ? top.degree.trim() : '';
  const field = typeof top.field === 'string' ? top.field.trim() : '';
  const school = typeof top.institution === 'string' ? top.institution.trim() : '';
  const ended = year(top.endDate);
  const what = [degree, field && degree ? `in ${field}` : field].filter(Boolean).join(' ');
  const out = [what, school, ended ? String(ended) : null].filter(Boolean).join(', ');
  return out ? out.slice(0, 300) : null;
}

// =====================================================================
// A role's progress
// =====================================================================

export interface RoleProgress {
  delivered: number;
  /** On the shortlist, not delivered yet */
  waiting: number;
  committed: number;
  cap: number;
  /** Its promised profiles are delivered and no ask for more is still open */
  fulfilled: boolean;
  /** An ask for more that no batch has answered yet */
  moreOpen: boolean;
}

export function roleProgress(
  role: {
    profilesCommitted: number;
    moreRequestedAt: Date | null;
    moreFulfilledAt: Date | null;
  },
  counts: { delivered: number; total: number }
): RoleProgress {
  const moreOpen = Boolean(role.moreRequestedAt && !role.moreFulfilledAt);
  return {
    delivered: counts.delivered,
    waiting: Math.max(0, counts.total - counts.delivered),
    committed: role.profilesCommitted,
    cap: roleCap(role.profilesCommitted),
    fulfilled: counts.delivered >= role.profilesCommitted && !moreOpen,
    moreOpen,
  };
}

// =====================================================================
// The one role of a request from before roles
// =====================================================================

/** The brief fields a request from before roles keeps on itself */
interface LegacyBrief {
  id: string;
  roleTitle: string;
  requirementText: string;
  preferredSkills: string[];
  preferredLocation: string | null;
  budgetRange: string | null;
  noticePeriod: string | null;
  requirementSubmittedAt: Date | null;
  moreRequestedAt: Date | null;
  moreRequestNote: string | null;
  deliveredAt: Date | null;
  jobPostId: string | null;
}

const LEGACY_PLACEHOLDER_REQUIREMENT = 'Awaiting requirement-discussion call.';

/**
 * Give a request without roles its one role, made from its brief (as the
 * migration did for every request then), and its profiles to it. A request
 * opened by an older release while this one rolls out gets it the first time
 * it is read. Safe to call any number of times: a request with a role is
 * left alone, and two calls at once make one role (row lock).
 */
export async function ensureRoles(requestId: string): Promise<void> {
  const has = await prisma.assistedHiringRole.count({ where: { requestId } });
  if (has > 0) return;
  await prisma.$transaction(async (tx) => {
    const [req] = await tx.$queryRaw<LegacyBrief[]>`
      SELECT "id", "roleTitle", "requirementText", "preferredSkills", "preferredLocation",
             "budgetRange", "noticePeriod", "requirementSubmittedAt", "moreRequestedAt",
             "moreRequestNote", "deliveredAt", "jobPostId"
      FROM "AssistedHiringRequest" WHERE "id" = ${requestId} FOR UPDATE`;
    if (!req) return;
    if ((await tx.assistedHiringRole.count({ where: { requestId } })) > 0) return;
    // A delivered one promised what it got (1 to 5), as the migration says
    const delivered = req.deliveredAt
      ? await tx.assistedHiringMatchedProfile.count({
          where: { requestId, deliveredAt: { not: null } },
        })
      : 0;
    const role = await tx.assistedHiringRole.create({
      data: {
        requestId,
        position: 0,
        title: req.roleTitle.slice(0, 160),
        vacancies: 1,
        profilesCommitted: req.deliveredAt ? Math.min(5, Math.max(1, delivered)) : 5,
        requirementText:
          req.requirementText === LEGACY_PLACEHOLDER_REQUIREMENT ? null : req.requirementText,
        mustHaveSkills: req.preferredSkills ?? [],
        locations: req.preferredLocation ? [req.preferredLocation] : [],
        noticePeriod: req.noticePeriod?.slice(0, 60) ?? null,
        notes: req.budgetRange ? `Budget: ${req.budgetRange}` : null,
        briefSubmittedAt: req.requirementSubmittedAt,
        moreRequestedAt: req.moreRequestedAt,
        moreRequestNote: req.moreRequestNote,
        moreFulfilledAt:
          req.moreRequestedAt && req.deliveredAt && req.deliveredAt > req.moreRequestedAt
            ? req.deliveredAt
            : null,
        jobPostId: req.jobPostId,
      },
      select: { id: true },
    });
    await tx.assistedHiringMatchedProfile.updateMany({
      where: { requestId, roleId: null },
      data: { roleId: role.id },
    });
  });
}

/** Rows for a request's roles from an offer's roles, each brief started from the quote's role */
export function roleRowsFromOffer(
  requestId: string,
  roles: OfferRole[],
  requirements: AssistedHiringRequirements | null
): Prisma.AssistedHiringRoleCreateManyInput[] {
  return roles.map((r, i) => {
    // The quote's role this one came from: by its place, while the titles agree
    const asked = requirements?.roles[i];
    const same = asked && asked.title.trim().toLowerCase() === r.title.trim().toLowerCase();
    return {
      requestId,
      position: i,
      title: r.title,
      vacancies: r.vacancies,
      level: r.level ?? (same ? asked.level : null),
      ctcBand: r.ctcBand ?? (same ? asked.ctcBand : null),
      profilesCommitted: r.profilesCommitted,
      ...(same
        ? {
            mustHaveSkills: asked.skills,
            locations: asked.locations,
            workMode: asked.workMode ?? null,
            employmentType: asked.employmentType ?? null,
            experienceMin: asked.experienceMin ?? null,
            experienceMax: asked.experienceMax ?? null,
            notes: asked.notes ?? null,
          }
        : {}),
    };
  });
}
