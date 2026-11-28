import { prisma } from '../config/prisma';
import { redis } from '../config/redis';
import logger from '../config/logger';
import { loadCandidate } from '../matching/engine';
import { skillKey } from '../matching/vocabulary';
import { branchesIn, degreesIn } from '../ingest/pipeline/requirements';
import { careerStage, type CareerStageDetail } from './career-stage';
import { searchService } from './search.service';
import { getStageSettings, type StageFeatureSwitch } from './stage-settings.service';
import { blocksCompany } from '../utils/blocked-companies';
import {
  AMBIGUOUS_SKILL_NAMES,
  atLevelClauses,
  fresherFriendlyClause,
  noticeBucket,
  noticeWithinClause,
  openToClauses,
  returnerClause,
  walkInUpcomingClauses,
  type Eligibility,
} from './stage-job-filters';

/**
 * What jobs at a candidate's career stage ask for, and who hires for it
 * ═══════════════════════════════════════════════════════════════════════
 *
 * docs/candidate-career-stage/STAGE-FEATURES.md (27 Nov 2026), free for every
 * candidate:
 *  - F2 / E3: the skills open jobs at their stage ask for, in their role
 *    (entry-level jobs for a fresher, jobs at their level for the experienced),
 *    and which of the top ones they list;
 *  - F3: the companies with the most fresher jobs in their city;
 *  - F1, E1, E5: how many jobs each stage list holds (the links open the
 *    same lists through the job search's filters, services/stage-job-filters.ts);
 *  - E2, E4: whether to offer "hide your profile from your employer" and
 *    "serving notice? say so".
 *
 * From open jobs in the search index, one aggregation per role, stage band
 * and city, kept a day in Redis. No AI, no new scheduled job.
 */

const DAY_SECONDS = 86_400;
const KEY = 'stage:agg:v2';
/** Fewer jobs than this: the role is dropped and the card says so */
const MIN_JOBS = 10;

export type SkillsScope = 'ENTRY' | 'LEVEL';

export interface StageBand {
  label: 'JUNIOR' | 'MID' | 'SENIOR' | 'LEAD';
  min: number;
  max: number | null;
}

export interface StageInsights {
  stage: 'FRESHER' | 'EXPERIENCED';
  detail: CareerStageDetail;
  /** Years of experience */
  years: number;
  /** The role the cards are about (the one they want, else the one they do) */
  role: string | null;
  city: string | null;
  skills: {
    scope: SkillsScope;
    band: StageBand | null;
    /** False: too few jobs in their role, so all roles at their stage */
    roleMatched: boolean;
    jobs: number;
    top: Array<{ name: string; share: number; have: boolean }>;
    /** Of the five most asked */
    haveOfTop5: number;
  } | null;
  companies: {
    roleMatched: boolean;
    list: Array<{
      id: string;
      name: string;
      slug: string | null;
      logo: string | null;
      openings: number;
      following: boolean;
    }>;
  } | null;
  counts: {
    fresherFriendly: number | null;
    atLevel: number | null;
    returners: number | null;
    /** H2: jobs that take their notice period (null: no notice period on the profile) */
    noticeMine: number | null;
    /** H3: jobs open to their degree, field or batch (null: none on the profile) */
    openToMe: number | null;
  };
  /** H1: walk-in drives not yet over near them (null: no place on the profile) */
  walkIns: {
    /** Measured from their point; else in their city */
    near: { latitude: number; longitude: number; km: number } | null;
    city: string | null;
    list: Array<{
      id: string;
      slug: string | null;
      title: string;
      companyName: string | null;
      location: string;
      startDate: string | null;
      endDate: string | null;
      time: string | null;
      venue: string | null;
      distanceKm: number | null;
    }>;
  } | null;
  /** The features switched on (Settings), so the page shows only those */
  enabled: Record<StageFeatureSwitch, boolean>;
  prompts: {
    /** Their current employer, when not hidden from it yet (E2) */
    hideFromEmployer: string | null;
    /** Employed and not marked serving notice (E4) */
    servingNotice: boolean;
    /** Marked serving notice without a last working day */
    lastWorkingDayMissing: boolean;
    /** Back after a break (E5) */
    careerBreak: boolean;
  };
}

function keyOf(...parts: Array<string | number | null | undefined>): string {
  return [
    KEY,
    ...parts.map((p) =>
      String(p ?? '-')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 80)
    ),
  ].join('|');
}

async function cachedFor<T>(key: string, seconds: number, compute: () => Promise<T>): Promise<T> {
  try {
    const held = await redis.get(key);
    if (held) return JSON.parse(held) as T;
  } catch {
    // computed below
  }
  const value = await compute();
  await redis.set(key, JSON.stringify(value), 'EX', seconds).catch(() => undefined);
  return value;
}

/** Kept as long as Settings say (a day by default) */
async function cached<T>(key: string, compute: () => Promise<T>): Promise<T> {
  const hours = (await getStageSettings()).cacheHours;
  return cachedFor(key, Math.max(1, hours) * 3600 || DAY_SECONDS, compute);
}

/** The band of years an experienced candidate's skills card compares them with (E3). */
export function bandFor(years: number): StageBand {
  if (years < 3) return { label: 'JUNIOR', min: 1, max: 3 };
  if (years < 6) return { label: 'MID', min: 3, max: 6 };
  if (years < 10) return { label: 'SENIOR', min: 6, max: 10 };
  return { label: 'LEAD', min: 10, max: null };
}

/** Jobs at a band: known experience overlapping it; senior bands leave out "0+" jobs. */
export function bandClauses(band: StageBand): { filter: unknown[]; mustNot: unknown[] } {
  const filter: unknown[] = [
    {
      bool: {
        should: [
          { bool: { must_not: [{ exists: { field: 'experienceMax' } }] } },
          { range: { experienceMax: { gte: band.min } } },
        ],
        minimum_should_match: 1,
      },
    },
  ];
  if (band.max !== null) filter.push({ range: { experienceMin: { lte: band.max } } });
  if (band.label === 'SENIOR') filter.push({ range: { experienceMin: { gte: 4 } } });
  if (band.label === 'LEAD') filter.push({ range: { experienceMin: { gte: 7 } } });
  return { filter, mustNot: [{ term: { experienceKnown: false } }] };
}

const roleClause = (role: string) => ({ match: { title: { query: role, operator: 'and' } } });

/** The skills card's numbers for one scope and role, kept a day. */
async function skillsAggregate(
  scope: SkillsScope,
  band: StageBand | null,
  role: string | null
): Promise<{ roleMatched: boolean; jobs: number; skills: Array<{ key: string; count: number }> }> {
  return cached(keyOf('skills', scope, band?.label, role), async () => {
    const base =
      scope === 'ENTRY'
        ? { filter: [fresherFriendlyClause()], mustNot: [] as unknown[] }
        : bandClauses(band ?? bandFor(4));
    if (role) {
      const withRole = await searchService.stageAggregates({
        label: 'Stage skills (role)',
        filter: [...base.filter, roleClause(role)],
        mustNot: base.mustNot,
        skills: 12,
        excludeSkills: [...AMBIGUOUS_SKILL_NAMES],
      });
      if (withRole.total >= MIN_JOBS) {
        return { roleMatched: true, jobs: withRole.total, skills: withRole.skills };
      }
    }
    const all = await searchService.stageAggregates({
      label: 'Stage skills',
      filter: base.filter,
      mustNot: base.mustNot,
      skills: 12,
      excludeSkills: [...AMBIGUOUS_SKILL_NAMES],
    });
    return { roleMatched: false, jobs: all.total, skills: all.skills };
  });
}

/** Companies with the most fresher jobs in a city (F3), kept a day. */
async function fresherCompanies(
  city: string,
  role: string | null
): Promise<{
  roleMatched: boolean;
  list: Array<{ id: string; count: number; name: string; logo: string | null }>;
}> {
  return cached(keyOf('companies', city, role), async () => {
    const base = [fresherFriendlyClause(), { term: { placeCities: city } }];
    if (role) {
      const withRole = await searchService.stageAggregates({
        label: 'Companies hiring freshers (role)',
        filter: [...base, roleClause(role)],
        companies: 8,
      });
      if (withRole.companies.length >= 3) return { roleMatched: true, list: withRole.companies };
    }
    const all = await searchService.stageAggregates({
      label: 'Companies hiring freshers',
      filter: base,
      companies: 8,
    });
    return { roleMatched: false, list: all.companies };
  });
}

/** How many jobs a stage list holds, kept a day. */
async function listCount(
  name: string,
  parts: Array<string | number | null>,
  filter: unknown[],
  mustNot: unknown[] = []
): Promise<number> {
  return cached(keyOf('count', name, ...parts), async () => {
    const r = await searchService.stageAggregates({
      label: `Stage list: ${name}`,
      filter,
      mustNot,
    });
    return r.total;
  });
}

const PROFILE_EXTRA = {
  userId: true,
  experienceLevel: true,
  experienceYears: true,
  totalExperienceMonths: true,
  workStatus: true,
  hasCareerBreak: true,
  experience: true,
  education: true,
  currentCompany: true,
  blockedCompanies: true,
  servingNoticePeriod: true,
  lastWorkingDay: true,
  noticePeriod: true,
  highestDegree: true,
  highestEducationLevel: true,
  // Where they are and what they want (the "near me" and "my role" alert filters)
  latitude: true,
  longitude: true,
  city: true,
  currentLocation: true,
  preferredRoleCategories: true,
  currentRole: true,
  headline: true,
} as const;

/** Walk-in drives not yet over near a place, soonest-ending first among equals; kept an hour. */
async function walkInsNear(
  near: { latitude: number; longitude: number } | null,
  city: string | null
): Promise<NonNullable<StageInsights['walkIns']>> {
  const km = (await getStageSettings()).walkInKm;
  const nearKm = near ? { lat: near.latitude, lon: near.longitude, km } : null;
  const key = nearKm
    ? keyOf('walkins', nearKm.lat.toFixed(2), nearKm.lon.toFixed(2))
    : keyOf('walkins', city);
  const ids = await cachedFor(key, 3600, () =>
    searchService.stageJobIds({
      label: 'Walk-ins near you',
      filter: [
        ...walkInUpcomingClauses(),
        ...(nearKm || !city ? [] : [{ term: { placeCities: city } }]),
      ],
      near: nearKm,
      size: 5,
    })
  );
  if (!ids.length) {
    return { near: nearKm ? { ...near!, km } : null, city, list: [] };
  }
  const rows = await prisma.jobPost.findMany({
    where: { id: { in: ids.map((i) => i.id) }, status: 'OPEN' },
    select: {
      id: true,
      slug: true,
      title: true,
      location: true,
      isConfidential: true,
      walkInStartDate: true,
      walkInEndDate: true,
      walkInTime: true,
      walkInVenue: true,
      company: { select: { companyName: true } },
    },
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return {
    near: nearKm ? { ...near!, km } : null,
    city,
    list: ids
      .filter((i) => byId.has(i.id))
      .map((i) => {
        const r = byId.get(i.id)!;
        return {
          id: r.id,
          slug: r.slug,
          title: r.title,
          companyName: r.isConfidential ? null : (r.company?.companyName ?? null),
          location: r.location,
          startDate: r.walkInStartDate?.toISOString() ?? null,
          endDate: r.walkInEndDate?.toISOString() ?? null,
          time: r.walkInTime,
          venue: r.walkInVenue,
          distanceKm: i.distanceKm,
        };
      }),
  };
}

export async function stageInsights(userId: string): Promise<StageInsights | null> {
  const [loaded, profile, ctx] = await Promise.all([
    loadCandidate(userId),
    prisma.candidateProfile.findUnique({ where: { userId }, select: PROFILE_EXTRA }),
    stageSearchContext(userId),
  ]);
  if (!loaded || !profile || !ctx) return null;
  const { features } = loaded;
  const view = careerStage(profile);
  const fresher = view.stage === 'FRESHER';
  const years = features.years;
  const role = features.roles.find((r) => r.desired)?.text ?? features.roles[0]?.text ?? null;
  const city = features.currentPlace?.city ?? features.preferredPlaces[0]?.city ?? null;
  const band = fresher ? null : bandFor(years);

  const safe = async <T>(label: string, run: () => Promise<T>): Promise<T | null> => {
    try {
      return await run();
    } catch (err) {
      logger.warn(`Stage insights: ${label} failed`, { error: (err as Error).message });
      return null;
    }
  };

  const settings = await getStageSettings();
  const on = settings.enabled;
  const eligibility = ctx.eligibility;
  const hasEligibility = Boolean(
    eligibility.batch || eligibility.degrees?.length || eligibility.branches?.length
  );
  const eligibilityKey = [
    eligibility.batch ?? '-',
    [...(eligibility.degrees ?? [])].sort().join('+'),
    [...(eligibility.branches ?? [])].sort().join('+'),
  ].join('/');

  const [
    skills,
    companies,
    fresherCount,
    levelCount,
    returnerCount,
    noticeCount,
    openToCount,
    walkIns,
  ] = await Promise.all([
    on.skillsCard
      ? safe('skills', () => skillsAggregate(fresher ? 'ENTRY' : 'LEVEL', band, role))
      : Promise.resolve(null),
    on.fresherCompanies && fresher && city
      ? safe('companies', () => fresherCompanies(city, role))
      : Promise.resolve(null),
    on.stageLists && fresher
      ? safe('fresher count', () => listCount('fresher', [], [fresherFriendlyClause()]))
      : Promise.resolve(null),
    on.stageLists && !fresher
      ? safe('level count', () => {
          const level = atLevelClauses(years);
          return listCount('level', [Math.round(years)], level.filter, level.mustNot);
        })
      : Promise.resolve(null),
    on.stageLists && view.detail === 'RETURNING'
      ? safe('returner count', () => listCount('returners', [], [returnerClause()]))
      : Promise.resolve(null),
    on.stageLists && ctx.notice
      ? safe('notice count', () => {
          const clause = noticeWithinClause(ctx.notice!);
          return clause ? listCount('notice', [ctx.notice], [clause]) : Promise.resolve(0);
        })
      : Promise.resolve(null),
    on.stageLists && hasEligibility
      ? safe('open-to count', () =>
          listCount('open-to', [eligibilityKey], openToClauses(eligibility))
        )
      : Promise.resolve(null),
    on.walkIns && (ctx.near || ctx.city)
      ? safe('walk-ins', () => walkInsNear(ctx.near, ctx.city))
      : Promise.resolve(null),
  ]);

  const held = new Set(features.skills.map((s) => s.key));
  const top = (skills?.skills ?? []).slice(0, 8).map((s) => ({
    name: s.key,
    share: skills && skills.jobs ? Math.round((s.count / skills.jobs) * 100) : 0,
    have: held.has(skillKey(s.key)),
  }));

  // Companies on the site that show their profile, with whether they're followed
  let companyList: NonNullable<StageInsights['companies']>['list'] = [];
  if (companies?.list.length) {
    const ids = companies.list.map((c) => c.id);
    const [rows, follows] = await Promise.all([
      prisma.companyProfile.findMany({
        where: { id: { in: ids }, publicSearchable: true },
        select: { id: true, companyName: true, slug: true, logo: true },
      }),
      prisma.companyFollow.findMany({
        where: { userId, companyId: { in: ids } },
        select: { companyId: true },
      }),
    ]);
    const byId = new Map(rows.map((r) => [r.id, r]));
    const followed = new Set(follows.map((f) => f.companyId));
    companyList = companies.list
      .filter((c) => byId.has(c.id))
      .map((c) => {
        const row = byId.get(c.id)!;
        return {
          id: c.id,
          name: row.companyName,
          slug: row.slug,
          logo: row.logo ?? c.logo,
          openings: c.count,
          following: followed.has(c.id),
        };
      });
  }

  const employed = !fresher && profile.workStatus === 'EMPLOYED';
  const current = profile.currentCompany?.trim() || null;
  const hidden = current ? blocksCompany(profile.blockedCompanies ?? [], current) : false;

  return {
    stage: view.stage,
    detail: view.detail,
    years,
    role,
    city,
    skills: skills
      ? {
          scope: fresher ? 'ENTRY' : 'LEVEL',
          band,
          roleMatched: skills.roleMatched,
          jobs: skills.jobs,
          top,
          haveOfTop5: top.slice(0, 5).filter((s) => s.have).length,
        }
      : null,
    companies: companies ? { roleMatched: companies.roleMatched, list: companyList } : null,
    counts: {
      fresherFriendly: fresherCount,
      atLevel: levelCount,
      returners: returnerCount,
      noticeMine: noticeCount,
      openToMe: openToCount,
    },
    walkIns,
    enabled: on,
    prompts: {
      hideFromEmployer: employed && current && !hidden ? current : null,
      servingNotice: employed && !profile.servingNoticePeriod,
      lastWorkingDayMissing: employed && profile.servingNoticePeriod && !profile.lastWorkingDay,
      careerBreak: view.detail === 'RETURNING',
    },
  };
}

/**
 * What the job search's "mine" filters mean for a candidate: their years
 * (at my level), their notice in the jobs' terms (accepts my notice), and
 * their batch, degrees and fields of study (open to me).
 */
export async function stageSearchContext(userId: string): Promise<{
  years: number;
  notice: ReturnType<typeof noticeBucket>;
  eligibility: Eligibility;
  /** Their point, for walk-ins near them */
  near: { latitude: number; longitude: number } | null;
  city: string | null;
  /** The role they want, else the one they do */
  role: string | null;
} | null> {
  const profile = await prisma.candidateProfile.findUnique({
    where: { userId },
    select: PROFILE_EXTRA,
  });
  if (!profile) return null;
  const view = careerStage(profile);
  const years =
    profile.experienceYears > 0
      ? profile.experienceYears
      : profile.totalExperienceMonths
        ? profile.totalExperienceMonths / 12
        : 0;
  const text = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);
  return {
    years,
    notice: noticeBucket(profile),
    eligibility: eligibilityOf(profile, view.graduationYear),
    near:
      typeof profile.latitude === 'number' && typeof profile.longitude === 'number'
        ? { latitude: profile.latitude, longitude: profile.longitude }
        : null,
    city: text(profile.city) ?? text(profile.currentLocation?.split(',')[0]),
    role:
      text(profile.preferredRoleCategories?.[0]) ??
      text(profile.currentRole) ??
      text(profile.headline),
  };
}

const UG_LEVELS = new Set(['BACHELORS', 'MASTERS', 'PHD', 'POST_DOCTORAL']);
/** Degrees that aren't a graduate's: a diploma */
const NOT_A_DEGREE = new Set(['DIPLOMA_ENGINEERING', 'ANY_GRADUATE', 'ANY_POSTGRADUATE']);
const PG_LEVELS = new Set(['MASTERS', 'PHD', 'POST_DOCTORAL']);
const PG_DEGREES = new Set([
  'MCA',
  'MSC',
  'MCOM',
  'MA',
  'MBA_PGDM',
  'MTECH_ME',
  'MS',
  'LLM',
  'MD',
  'PHD',
]);

/** A candidate's batch, degrees and fields of study, in the jobs' terms (H3). */
export function eligibilityOf(
  profile: {
    education?: unknown;
    highestDegree?: string | null;
    highestEducationLevel?: string | null;
  },
  graduationYear: number | null
): Eligibility {
  const degrees = new Set<string>();
  const branches = new Set<string>();
  const entries = Array.isArray(profile.education) ? profile.education : [];
  for (const raw of entries) {
    if (!raw || typeof raw !== 'object') continue;
    const e = raw as Record<string, unknown>;
    for (const d of degreesIn(typeof e.degree === 'string' ? e.degree : null)) degrees.add(d);
    for (const field of [e.field, e.fieldOfStudy, e.specialization]) {
      for (const b of branchesIn(typeof field === 'string' ? field : null)) branches.add(b);
    }
  }
  if (profile.highestDegree) degrees.add(profile.highestDegree);
  const level = profile.highestEducationLevel ?? '';
  const hasUg = UG_LEVELS.has(level) || [...degrees].some((d) => !NOT_A_DEGREE.has(d));
  const hasPg = PG_LEVELS.has(level) || [...degrees].some((d) => PG_DEGREES.has(d));
  if (hasUg) degrees.add('ANY_GRADUATE');
  if (hasPg) degrees.add('ANY_POSTGRADUATE');
  return {
    batch: graduationYear,
    degrees: [...degrees],
    branches: [...branches],
  };
}

const NOTICE_VALUES = new Set<string>([
  'IMMEDIATE',
  'FIFTEEN_DAYS',
  'ONE_MONTH',
  'TWO_MONTHS',
  'THREE_MONTHS',
  'NEGOTIABLE',
]);

/**
 * The job search's career-stage filters from its query: fresher-friendly, at
 * a level, welcomes a career break, walk-ins not yet over, accepts a notice
 * period, open to a batch/degree/field. The "mine" forms (atMyLevel,
 * noticeMine, openToMe) read the signed-in candidate's own profile.
 */
export async function stageSearchFilters(
  q: Record<string, unknown>,
  candidateUserId?: string
): Promise<{
  fresherFriendly?: boolean;
  atLevel?: number;
  returners?: boolean;
  walkInUpcoming?: boolean;
  noticeWithin?: NonNullable<ReturnType<typeof noticeBucket>>;
  openTo?: Eligibility;
  latitude?: number;
  longitude?: number;
  radiusKm?: number;
  location?: string;
  keyword?: string;
}> {
  const out: Awaited<ReturnType<typeof stageSearchFilters>> = {};
  if (q.fresherFriendly === 'true') out.fresherFriendly = true;
  if (q.returners === 'true') out.returners = true;
  if (q.walkInUpcoming === 'true') out.walkInUpcoming = true;
  if (typeof q.atLevel === 'string' && /^\d{1,2}$/.test(q.atLevel)) out.atLevel = Number(q.atLevel);
  if (typeof q.noticeWithin === 'string' && NOTICE_VALUES.has(q.noticeWithin)) {
    out.noticeWithin = q.noticeWithin as NonNullable<ReturnType<typeof noticeBucket>>;
  }
  const mine =
    q.atMyLevel === 'true' ||
    q.noticeMine === 'true' ||
    q.openToMe === 'true' ||
    q.nearMine === 'true' ||
    q.roleMine === 'true';
  if (mine && candidateUserId) {
    const ctx = await stageSearchContext(candidateUserId);
    if (ctx) {
      if (q.atMyLevel === 'true') out.atLevel = ctx.years;
      if (q.noticeMine === 'true' && ctx.notice) out.noticeWithin = ctx.notice;
      if (q.openToMe === 'true') out.openTo = ctx.eligibility;
      // A stage alert's place and role, read when it runs (services/stage-alerts.service.ts)
      if (q.nearMine === 'true') {
        if (ctx.near) {
          out.latitude = ctx.near.latitude;
          out.longitude = ctx.near.longitude;
          out.radiusKm = (await getStageSettings()).walkInKm;
        } else if (ctx.city) {
          out.location = ctx.city;
        }
      }
      if (q.roleMine === 'true' && ctx.role && !q.keyword) out.keyword = ctx.role;
    }
  }
  return out;
}

/** How far "near you" reaches for walk-in drives by default (Settings: walkInKm) */
export const NEAR_KM = 30;
