import { prisma } from '../config/prisma';
import { redis } from '../config/redis';
import logger from '../config/logger';
import { holdsStageFeature } from '../config/stage-features';
import { FAMILY_AREA, familiesOf } from '../matching/vocabulary';
import { careerStage } from './career-stage';
import { searchService } from './search.service';
import { bandClauses, bandFor, stageSearchContext } from './stage-insights.service';
import { fresherFriendlyClause } from './stage-job-filters';
import { getStageSettings } from './stage-settings.service';

/**
 * Pay for a candidate's role and level, with its basis
 * ═══════════════════════════════════════════════════════════════════════
 *
 * docs/candidate-career-stage/STAGE-FEATURES.md F5 and H4 (27 Nov 2026).
 *  - Free: the middle half of what open jobs at their stage pay in their role
 *    ("₹4–6 LPA, from 140 jobs across India"): entry-level jobs for a
 *    fresher, jobs at their level for the experienced. The group widens (role,
 *    level and city; then role and level; then the role's area and level)
 *    until 20 jobs back it; with fewer, nothing is shown.
 *  - Premium (Pay insights): the same in their city and across India, by
 *    company size, and where their current pay (or expected, for a fresher)
 *    sits.
 *
 * Pay is the job's own salary made yearly, else what its description says
 * (services/job-pay.ts), in rupees; internships are left out. From the search
 * index, kept a day. No AI.
 */

const DAY_SECONDS = 86_400;
const KEY = 'stage:pay:v1';
/** Fewer jobs than this back no figure */
export const MIN_PAY_JOBS = 20;

export type PayScope = 'ROLE_LEVEL_CITY' | 'ROLE_LEVEL' | 'AREA_LEVEL';

export interface PayRange {
  jobs: number;
  /** Rupees a year: the 25th percentile, the median, the 75th */
  low: number;
  median: number;
  high: number;
  /** Of `jobs`, those whose pay was read from their description */
  fromDescription: number;
}

export type PayPosition = 'BELOW' | 'LOWER_MIDDLE' | 'UPPER_MIDDLE' | 'ABOVE';

export interface PayInsights {
  /** Pay insights switched on (Settings); off, nothing else is filled */
  enabled: boolean;
  stage: 'FRESHER' | 'EXPERIENCED';
  /** "entry-level", "mid-level"… */
  level: string;
  role: string | null;
  city: string | null;
  benchmark: (PayRange & { scope: PayScope; area: string | null }) | null;
  /** Null: not on the plan (nothing of it is computed) */
  premium: {
    byPlace: Array<PayRange & { place: string }>;
    bySize: Array<PayRange & { size: string }>;
    position: { pay: number; basis: 'CURRENT' | 'EXPECTED'; where: PayPosition } | null;
  } | null;
}

const LEVEL_LABEL: Record<string, string> = {
  JUNIOR: 'junior',
  MID: 'mid-level',
  SENIOR: 'senior',
  LEAD: 'lead',
};

function keyOf(...parts: Array<string | number | null | undefined>): string {
  return [
    KEY,
    ...parts.map((p) =>
      String(p ?? '-')
        .toLowerCase()
        .trim()
        .slice(0, 80)
    ),
  ].join('|');
}

async function cached<T>(key: string, compute: () => Promise<T>): Promise<T> {
  try {
    const held = await redis.get(key);
    if (held) return JSON.parse(held) as T;
  } catch {
    // computed below
  }
  const value = await compute();
  const hours = (await getStageSettings()).cacheHours;
  await redis
    .set(key, JSON.stringify(value), 'EX', Math.max(1, hours) * 3600 || DAY_SECONDS)
    .catch(() => undefined);
  return value;
}

const roleClause = (role: string) => ({ match: { title: { query: role, operator: 'and' } } });

type Pay = Awaited<ReturnType<typeof searchService.stagePay>>;

function rangeOf(p: Pay, min = MIN_PAY_JOBS): PayRange | null {
  if (p.jobs < min || p.p25 === null || p.p50 === null || p.p75 === null) return null;
  return {
    jobs: p.jobs,
    low: p.p25,
    median: p.p50,
    high: p.p75,
    fromDescription: p.fromDescription,
  };
}

/** Where a pay sits against a range. */
export function positionOf(
  pay: number,
  range: Pick<PayRange, 'low' | 'median' | 'high'>
): PayPosition {
  if (pay < range.low) return 'BELOW';
  if (pay < range.median) return 'LOWER_MIDDLE';
  if (pay <= range.high) return 'UPPER_MIDDLE';
  return 'ABOVE';
}

function money(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(String(value));
  return Number.isFinite(n) && n > 0 ? n : null;
}

export async function payInsights(userId: string): Promise<PayInsights | null> {
  const [profile, ctx] = await Promise.all([
    prisma.candidateProfile.findUnique({
      where: { userId },
      select: {
        experienceLevel: true,
        experienceYears: true,
        totalExperienceMonths: true,
        workStatus: true,
        hasCareerBreak: true,
        experience: true,
        education: true,
        currSalary: true,
        expectedSalaryMin: true,
        expectedSalaryMax: true,
        salaryCurrency: true,
      },
    }),
    stageSearchContext(userId),
  ]);
  if (!profile || !ctx) return null;
  const view = careerStage(profile);
  const settings = await getStageSettings();
  if (!settings.enabled.payInsights) {
    return {
      enabled: false,
      stage: view.stage,
      level: '',
      role: null,
      city: null,
      benchmark: null,
      premium: null,
    };
  }
  const minJobs = settings.payMinJobs;
  const fresher = view.stage === 'FRESHER';
  const band = fresher ? null : bandFor(ctx.years);
  const level = fresher
    ? {
        label: 'entry-level',
        filter: [fresherFriendlyClause()] as unknown[],
        mustNot: [] as unknown[],
      }
    : { label: LEVEL_LABEL[band!.label], ...bandClauses(band!) };
  const role = ctx.role;
  const city = ctx.city;
  const area = role
    ? (familiesOf(role)
        .map((f) => FAMILY_AREA[f])
        .find((a) => a && a !== 'OTHER') ?? null)
    : null;

  const pay = (scope: string, filter: unknown[], bySize = false) =>
    cached(keyOf(scope, level.label, role, city, area, bySize ? 'size' : ''), () =>
      searchService.stagePay({
        label: `Pay insights (${scope})`,
        filter: [...level.filter, ...filter],
        mustNot: level.mustNot,
        bySize,
      })
    );

  const tries: Array<{ scope: PayScope; filter: unknown[] }> = [];
  if (role && city) {
    tries.push({
      scope: 'ROLE_LEVEL_CITY',
      filter: [roleClause(role), { term: { placeCities: city } }],
    });
  }
  if (role) tries.push({ scope: 'ROLE_LEVEL', filter: [roleClause(role)] });
  if (area) tries.push({ scope: 'AREA_LEVEL', filter: [{ term: { functionalArea: area } }] });

  let benchmark: PayInsights['benchmark'] = null;
  const found = new Map<PayScope, PayRange | null>();
  try {
    for (const t of tries) {
      const range = rangeOf(await pay(t.scope, t.filter), minJobs);
      found.set(t.scope, range);
      if (range) {
        benchmark = { ...range, scope: t.scope, area: t.scope === 'AREA_LEVEL' ? area : null };
        break;
      }
    }
  } catch (err) {
    logger.warn('Pay insights: the benchmark failed', { error: (err as Error).message });
  }

  let premium: PayInsights['premium'] = null;
  if (await holdsStageFeature(userId, 'payInsights')) {
    premium = { byPlace: [], bySize: [], position: null };
    try {
      if (role) {
        // In their city and across India, each where 20 jobs back it
        if (city) {
          const inCity =
            found.get('ROLE_LEVEL_CITY') ??
            rangeOf(
              await pay('ROLE_LEVEL_CITY', [roleClause(role), { term: { placeCities: city } }]),
              minJobs
            );
          if (inCity) premium.byPlace.push({ ...inCity, place: city });
        }
        const india = await pay('ROLE_LEVEL', [roleClause(role)], true);
        const indiaRange = rangeOf(india, minJobs);
        if (indiaRange) premium.byPlace.push({ ...indiaRange, place: 'India' });
        premium.bySize = india.bySize
          .map((b) =>
            b.jobs >= minJobs && b.p25 !== null && b.p50 !== null && b.p75 !== null
              ? {
                  size: b.size,
                  jobs: b.jobs,
                  low: b.p25,
                  median: b.p50,
                  high: b.p75,
                  fromDescription: 0,
                }
              : null
          )
          .filter((b): b is NonNullable<typeof b> => b !== null);
      }
      // Where their pay sits: current pay for the experienced, else expected
      const inr = (profile.salaryCurrency ?? 'INR').toUpperCase() === 'INR';
      const current = !fresher && inr ? money(profile.currSalary) : null;
      const expected = inr
        ? (() => {
            const min = money(profile.expectedSalaryMin);
            const max = money(profile.expectedSalaryMax);
            return min !== null && max !== null ? (min + max) / 2 : (min ?? max);
          })()
        : null;
      const mine = current ?? expected;
      if (benchmark && mine !== null) {
        premium.position = {
          pay: Math.round(mine),
          basis: current !== null ? 'CURRENT' : 'EXPECTED',
          where: positionOf(mine, benchmark),
        };
      }
    } catch (err) {
      logger.warn('Pay insights: the Premium figures failed', { error: (err as Error).message });
    }
  }

  return {
    enabled: true,
    stage: view.stage,
    level: level.label,
    role,
    city,
    benchmark,
    premium,
  };
}
