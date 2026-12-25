/**
 * How a job compares (20 Nov 2026, the employer Premium plan): beside
 * similar live jobs at other companies (the same kind of work, in the same
 * city, or remote for a remote job), as bands, never counts and never whose:
 *
 * - pay: where its top pay sits among the pay similar jobs show;
 * - experience: how much it asks beside them;
 * - must-have skills: how many it asks beside them;
 * - applicant quality: its share of good matches (55%+) among its
 *   applicants, beside theirs (jobs here with enough scored applicants);
 * - interest: its applications per visit, beside theirs (jobs here with
 *   enough visits).
 *
 * A measure with fewer than BENCHMARK_MIN jobs to compare with, or a job
 * with too little of its own yet, says so instead. Kept a day per version of
 * the job.
 */
import { createHash } from 'crypto';
import { Prisma } from '@prisma/client';
import prisma from '../config/prisma';
import redis from '../config/redis';
import logger from '../config/logger';
import { searchAs } from '../config/elasticsearch';
import { isFeatureEnabled } from '../config/feature-flags';
import { ELASTIC_INDICES } from '../constants';
import {
  JOB_DOC_FIELDS,
  JOB_MATCH_SELECT,
  jobFeaturesFromDoc,
  jobFeaturesFromRow,
  type JobFeatures,
} from './features';
import { lpa, placeCloseness, titleSimilarity } from './score';
import { roleWords } from './vocabulary';

export type BenchmarkBand = 'TOP_10' | 'TOP_25' | 'TOP_50' | 'LOWER_HALF';

export type BenchmarkKey = 'pay' | 'experience' | 'skills' | 'quality' | 'interest';

export interface BenchmarkMeasure {
  key: BenchmarkKey;
  label: string;
  /** Where the job sits; null when it can't be said */
  band: BenchmarkBand | null;
  /** Too few to compare with, or too little of the job's own yet */
  tooFew: boolean;
  /** higher: a higher band is better for the job; demanding: a higher band asks more */
  reads: 'higher' | 'demanding';
  text: string;
  /** What similar jobs usually show, when it can be said */
  typical?: string;
  /** What to do about it */
  tip?: string;
}

export interface JobBenchmark {
  /** How many similar jobs were found, as a band */
  similar: 'FEW' | 'SOME' | 'MANY';
  /** Where they are ("Pune", "remote") */
  where: string;
  measures: BenchmarkMeasure[];
}

/** Fewer than this to compare with, and a measure gives no band. */
const BENCHMARK_MIN = 5;
/** A job's applicants are compared from this many scored ones. */
const APPLICANTS_MIN = 5;
/** A job's interest is compared from this many visits to its page. */
const VIEWS_MIN = 30;
/** How long a job's comparison is kept (seconds). */
const BENCHMARK_TTL = 24 * 60 * 60;
/** Similar jobs read at most. */
const SIMILAR_MAX = 200;

const hash = (value: unknown) =>
  createHash('sha1').update(JSON.stringify(value)).digest('hex').slice(0, 16);

/** Where `value` sits among `others` (the share below it), as a band; null with too few. */
function bandOf(value: number, others: number[]): BenchmarkBand | null {
  if (others.length < BENCHMARK_MIN) return null;
  const below = others.filter((o) => o < value).length / others.length;
  return below >= 0.9
    ? 'TOP_10'
    : below >= 0.75
      ? 'TOP_25'
      : below >= 0.5
        ? 'TOP_50'
        : 'LOWER_HALF';
}

function middleOf(values: number[]): { p25: number; p75: number } | null {
  if (values.length < BENCHMARK_MIN) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.round(q * (sorted.length - 1))];
  return { p25: at(0.25), p75: at(0.75) };
}

const topPay = (j: JobFeatures) => j.salaryMax ?? j.salaryMin;

/** The least experience similar jobs usually ask, in words. */
function experienceTypical({ p25, p75 }: { p25: number; p75: number }): string {
  const years = (n: number) => `${n} year${n === 1 ? '' : 's'}`;
  if (p75 <= 0) return 'Most similar jobs take freshers';
  if (p25 === p75) return `Most similar jobs ask at least ${years(p25)}`;
  return p25 <= 0
    ? `Most similar jobs ask from no experience to ${years(p75)}`
    : `Most similar jobs ask at least ${p25}–${years(p75)}`;
}

/** Similar live jobs at other companies, from the jobs index; null when it can't answer. */
async function similarFromIndex(
  job: JobFeatures,
  companyId: string
): Promise<JobFeatures[] | null> {
  if (!(await isFeatureEnabled('enableElasticsearch'))) return null;
  try {
    const core = roleWords(job.title).core;
    const should: Array<Record<string, unknown>> = [
      { match: { title: { query: job.title, operator: 'or', minimum_should_match: '60%' } } },
    ];
    if (core.length) should.push({ match: { title: { query: core.join(' '), operator: 'or' } } });
    const filter: Array<Record<string, unknown>> = [{ term: { status: 'OPEN' } }];
    const cities = job.places.map((p) => p.city).filter((c): c is string => !!c);
    if (job.remote) {
      filter.push({
        bool: { should: [{ term: { workMode: 'REMOTE' } }, { term: { isRemote: true } }] },
      });
    } else if (cities.length) {
      filter.push({ terms: { placeCities: cities } });
    }
    const result = await searchAs('Job comparison').search({
      index: ELASTIC_INDICES.JOBS,
      size: SIMILAR_MAX,
      query: {
        bool: {
          filter,
          should,
          minimum_should_match: 1,
          must_not: [{ ids: { values: [job.id] } }, { term: { companyId } }],
        },
      },
      _source: JOB_DOC_FIELDS,
      track_total_hits: false,
    });
    return (result.hits?.hits ?? [])
      .map((h: { _source?: Record<string, unknown> }) =>
        h._source ? jobFeaturesFromDoc(h._source) : null
      )
      .filter((j: JobFeatures | null): j is JobFeatures => !!j && !!j.id);
  } catch (err) {
    logger.warn('Job comparison: search failed, reading the database', {
      err: err instanceof Error ? err.message : err,
    });
    return null;
  }
}

/** The database's similar live jobs, when the index can't answer. */
async function similarFromDatabase(job: JobFeatures, companyId: string): Promise<JobFeatures[]> {
  const or: Prisma.JobPostWhereInput[] = roleWords(job.title)
    .core.slice(0, 3)
    .filter((w) => w.length >= 3)
    .map((w) => ({ title: { contains: w, mode: 'insensitive' as const } }));
  if (!or.length) return [];
  const rows = await prisma.jobPost.findMany({
    where: { status: 'OPEN', id: { not: job.id }, companyId: { not: companyId }, OR: or },
    select: JOB_MATCH_SELECT,
    orderBy: { createdAt: 'desc' },
    take: SIMILAR_MAX,
  });
  return rows.map(jobFeaturesFromRow);
}

/** Applicant quality and interest for native jobs: scored applicants, good ones, views, applications. */
async function nativeStats(
  jobIds: string[]
): Promise<Map<string, { scored: number; good: number; views: number; applications: number }>> {
  const out = new Map<
    string,
    { scored: number; good: number; views: number; applications: number }
  >();
  if (!jobIds.length) return out;
  const rows = await prisma.$queryRaw<
    Array<{ id: string; views: number; scored: number; good: number; applications: number }>
  >(Prisma.sql`
    SELECT j."id" AS "id",
           j."views"::int AS "views",
           (COUNT(a."id") FILTER (WHERE a."matchScore" IS NOT NULL))::int AS "scored",
           (COUNT(a."id") FILTER (WHERE a."matchScore" >= 55))::int AS "good",
           COUNT(a."id")::int AS "applications"
    FROM "JobPost" j
    LEFT JOIN "JobApplication" a ON a."jobId" = j."id" AND a."status" <> 'WITHDRAWN'
    WHERE j."id" IN (${Prisma.join(jobIds)}) AND j."origin" = 'NATIVE'
    GROUP BY j."id"`);
  for (const r of rows) {
    out.set(r.id, {
      scored: Number(r.scored) || 0,
      good: Number(r.good) || 0,
      views: Number(r.views) || 0,
      applications: Number(r.applications) || 0,
    });
  }
  return out;
}

const PAY_TEXT: Record<BenchmarkBand, string> = {
  TOP_10: 'Pays more than 9 in 10 similar jobs',
  TOP_25: 'Pays more than most similar jobs (the top quarter)',
  TOP_50: 'Pays above the middle of similar jobs',
  LOWER_HALF: 'Pays less than half of similar jobs',
};
const EXPERIENCE_TEXT: Record<BenchmarkBand, string> = {
  TOP_10: 'Asks more experience than 9 in 10 similar jobs',
  TOP_25: 'Asks more experience than most similar jobs',
  TOP_50: 'Asks a little more experience than the middle of similar jobs',
  LOWER_HALF: 'Asks less experience than half of similar jobs',
};
const SKILLS_TEXT: Record<BenchmarkBand, string> = {
  TOP_10: 'Asks more must-have skills than 9 in 10 similar jobs',
  TOP_25: 'Asks more must-have skills than most similar jobs',
  TOP_50: 'Asks a few more must-have skills than the middle of similar jobs',
  LOWER_HALF: 'Asks fewer must-have skills than half of similar jobs',
};
const QUALITY_TEXT: Record<BenchmarkBand, string> = {
  TOP_10: 'More of your applicants fit well than at 9 in 10 similar jobs',
  TOP_25: 'More of your applicants fit well than at most similar jobs',
  TOP_50: 'Your applicants fit a little better than at the middle of similar jobs',
  LOWER_HALF: 'Fewer of your applicants fit well than at half of similar jobs',
};
const INTEREST_TEXT: Record<BenchmarkBand, string> = {
  TOP_10: 'More people apply after seeing it than at 9 in 10 similar jobs',
  TOP_25: 'More people apply after seeing it than at most similar jobs',
  TOP_50: 'People apply after seeing it a little more than at the middle of similar jobs',
  LOWER_HALF: 'Fewer people apply after seeing it than at half of similar jobs',
};

function measure(
  key: BenchmarkKey,
  label: string,
  reads: BenchmarkMeasure['reads'],
  band: BenchmarkBand | null,
  texts: Record<BenchmarkBand, string>,
  extra: { typical?: string; tip?: string; tooFewText?: string } = {}
): BenchmarkMeasure {
  if (!band) {
    return {
      key,
      label,
      band: null,
      tooFew: true,
      reads,
      text: extra.tooFewText ?? 'Too few similar jobs to compare with yet',
    };
  }
  return { key, label, band, tooFew: false, reads, text: texts[band], ...extra };
}

/**
 * Similar live jobs at other companies: the same kind of work (titles alike),
 * in a place close to the job's (any, for a remote job or one anywhere).
 */
async function similarLiveJobs(job: JobFeatures, companyId: string): Promise<JobFeatures[]> {
  const pool =
    (await similarFromIndex(job, companyId)) ?? (await similarFromDatabase(job, companyId));
  const mine = roleWords(job.title);
  return pool.filter((other) => {
    if (titleSimilarity(mine, roleWords(other.title)) < 0.55) return false;
    if (job.remote || job.anyPlace || !job.places.length) return true;
    return other.places.some((p) => job.places.some((q) => placeCloseness(p, q) >= 0.7));
  });
}

/** The top of the pay each job shows (a year, in rupees); hidden pay never counts. */
function shownPayOf(jobs: JobFeatures[]): number[] {
  return jobs
    .filter((o) => o.salaryShown)
    .map(topPay)
    .filter((p): p is number => p !== null && p > 0);
}

/**
 * The pay similar live jobs at other companies show (the middle half of the
 * top of each), for the job coach's market (20 Nov 2026): null with fewer
 * than BENCHMARK_MIN showing pay. A job being written reads the same.
 */
export async function similarJobsPay(
  job: JobFeatures,
  companyId: string
): Promise<{ p25: number; p75: number } | null> {
  return middleOf(shownPayOf(await similarLiveJobs(job, companyId)));
}

/**
 * How a job (a row of the employer's own) compares with similar live jobs
 * elsewhere; kept a day per version of the job.
 */
export async function jobBenchmark(jobId: string): Promise<JobBenchmark | null> {
  const row = await prisma.jobPost.findUnique({
    where: { id: jobId },
    select: { ...JOB_MATCH_SELECT, updatedAt: true },
  });
  if (!row) return null;
  const key = `match:benchmark:v1:${row.id}:${hash({ at: row.updatedAt.getTime() })}`;
  try {
    const cached = await redis.get(key);
    if (cached) return JSON.parse(cached) as JobBenchmark;
  } catch {
    // Made below
  }
  const job = jobFeaturesFromRow(row);
  const similar = await similarLiveJobs(job, row.companyId);

  const measures: BenchmarkMeasure[] = [];

  // Pay: the top of what each shows
  const top = topPay(job);
  const shownPay = shownPayOf(similar);
  const payRange = middleOf(shownPay);
  const payTypical = payRange
    ? `Similar jobs show ${lpa(payRange.p25)} – ${lpa(payRange.p75)}`
    : undefined;
  if (top === null) {
    measures.push({
      key: 'pay',
      label: 'Pay',
      band: null,
      // Not too few to compare: nothing to compare
      tooFew: false,
      reads: 'higher',
      text: 'No pay given, so it can’t be compared',
      typical: payTypical,
      tip: 'Add the pay: it’s what people compare first.',
    });
  } else {
    const band = bandOf(top, shownPay);
    measures.push(
      measure('pay', 'Pay', 'higher', band, PAY_TEXT, {
        typical: payTypical,
        tip:
          band === 'LOWER_HALF' && payRange
            ? `Paying up to ${lpa(payRange.p75)} would put it with the better-paying similar jobs.`
            : undefined,
      })
    );
  }

  // Experience asked
  const asked = similar.map((o) => o.expMin).filter((m): m is number => m !== null);
  const expRange = middleOf(asked);
  if (job.expMin !== null) {
    const band = bandOf(job.expMin, asked);
    measures.push(
      measure('experience', 'Experience asked', 'demanding', band, EXPERIENCE_TEXT, {
        typical: expRange ? experienceTypical(expRange) : undefined,
        tip:
          band === 'TOP_10' || band === 'TOP_25'
            ? 'The job coach shows how many more people a wider range would reach.'
            : undefined,
      })
    );
  }

  // Must-have skills
  const counts = similar.map((o) => o.skills.length).filter((n) => n > 0);
  if (job.skills.length) {
    const band = bandOf(job.skills.length, counts);
    const skillRange = middleOf(counts);
    measures.push(
      measure('skills', 'Must-have skills', 'demanding', band, SKILLS_TEXT, {
        typical: skillRange
          ? `Similar jobs ask ${skillRange.p25}–${skillRange.p75} must-have skills`
          : undefined,
        tip:
          band === 'TOP_10' || band === 'TOP_25'
            ? 'Moving some to nice to have reaches more people who could do the work.'
            : undefined,
      })
    );
  }

  // Applicant quality and interest: jobs here only
  const nativeIds = similar.filter((o) => o.origin === 'NATIVE').map((o) => o.id);
  const stats = await nativeStats([job.id, ...nativeIds]).catch(() => new Map());
  const own = stats.get(job.id);
  const others = nativeIds
    .map((id) => stats.get(id))
    .filter((s): s is NonNullable<typeof s> => !!s);

  const qualityOthers = others
    .filter((s) => s.scored >= APPLICANTS_MIN)
    .map((s) => s.good / s.scored);
  if (own && own.scored >= APPLICANTS_MIN) {
    const band = bandOf(own.good / own.scored, qualityOthers);
    measures.push(
      measure('quality', 'Applicant quality', 'higher', band, QUALITY_TEXT, {
        tip:
          band === 'LOWER_HALF'
            ? 'The job coach shows what rules out the people who fit on role and skills.'
            : undefined,
      })
    );
  } else {
    measures.push(
      measure('quality', 'Applicant quality', 'higher', null, QUALITY_TEXT, {
        tooFewText: 'Too few applicants yet to compare',
      })
    );
  }

  const interestOthers = others
    .filter((s) => s.views >= VIEWS_MIN)
    .map((s) => s.applications / s.views);
  if (own && own.views >= VIEWS_MIN) {
    const band = bandOf(own.applications / own.views, interestOthers);
    measures.push(
      measure('interest', 'Interest', 'higher', band, INTEREST_TEXT, {
        tip:
          band === 'LOWER_HALF'
            ? 'Clear pay, a plain title and fewer must-haves are the usual levers.'
            : undefined,
      })
    );
  } else {
    measures.push(
      measure('interest', 'Interest', 'higher', null, INTEREST_TEXT, {
        tooFewText: 'Too few visits yet to compare',
      })
    );
  }

  const result: JobBenchmark = {
    similar: similar.length >= 20 ? 'MANY' : similar.length >= BENCHMARK_MIN ? 'SOME' : 'FEW',
    where: job.remote
      ? 'remote'
      : job.places
          .map((p) => p.label)
          .slice(0, 2)
          .join(', ') || 'India',
    measures,
  };
  redis.set(key, JSON.stringify(result), 'EX', BENCHMARK_TTL).catch(() => {});
  return result;
}
