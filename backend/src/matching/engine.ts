/**
 * The match engine (19 Nov 2026): finds and orders jobs for a candidate and
 * candidates for a job, with the same score both ways (score.ts).
 *
 * Two steps. The search index gathers a wide pool of possible fits (by role
 * words, skills, places and field, with the page's filters), then each is
 * scored on everything the profile and the job say and ordered. The page
 * reads the ordered list a page at a time, so filters and paging work over
 * every match, not over a first handful. A candidate's list is kept ten
 * minutes per filter set; editing the profile starts a new one.
 *
 * Callers: the candidate's recommendations, dashboard and job pages, the
 * job search's match badges, match alerts and the weekly digest
 * (matching.service), application scores, and the employer's matched and
 * recommended candidates.
 */
import { createHash } from 'crypto';
import { Prisma } from '@prisma/client';
import prisma from '../config/prisma';
import redis from '../config/redis';
import logger from '../config/logger';
import { searchAs } from '../config/elasticsearch';
import { isFeatureEnabled } from '../config/feature-flags';
import { ELASTIC_INDICES } from '../constants';
import { jobSurfaceWhere } from '../ingest/surface-scope';
import { blocksCompany } from '../utils/blocked-companies';
import { DISCOVERABLE_CANDIDATE, LIVE_CANDIDATE } from '../services/candidate-visibility';
import { placeNamesOf } from '../services/places/db';
import {
  CANDIDATE_MATCH_SELECT,
  JOB_DOC_FIELDS,
  JOB_MATCH_SELECT,
  LEVEL_YEARS,
  candidateFeatures,
  jobFeaturesFromDoc,
  jobFeaturesFromRow,
  type CandidateFeatures,
  type CandidateMatchRow,
  type JobFeatures,
  type JobMatchRow,
} from './features';
import {
  explainMatch,
  matchLabel,
  scoreMatch,
  titleSimilarity,
  type MatchResult,
  type Perspective,
} from './score';
import { NO_SIGNALS, loadSignals, rankBoost, type CandidateSignals } from './signals';
import { roleSearchText, roleWords, skillCredit } from './vocabulary';
import { ONE_STEP_TARGET, QUALIFY_MIN, bestOneStep, qualifies, type CoachStep } from './coach';
import {
  BENEFITS_PRIORITY,
  cleanPriorities,
  priorityBoost,
  type RankingPriority,
} from './priorities';
import { cleanPreferredBenefits } from '../services/benefits-catalog';
import {
  cleanHiringPriorities,
  hiringPriorityBoost,
  type HiringPriority,
} from './hiring-priorities';
import { similarJobsPay } from './benchmark';
import {
  analyseJobPool,
  applicantBreakdown,
  closeFitChange,
  meetsMustHaves,
  STRONG,
  type ApplicantBreakdown,
  type CloseFit,
  type JobCoachReport,
} from './employer-coach';

/** Matches below this aren't recommended (a candidate may ask for higher). */
export const RECOMMEND_MIN = 45;
/** Matches below this never alert anyone. */
export const ALERT_MIN = 60;
/** How many possible fits the index gathers before scoring. */
const POOL = 400;
/** How long a candidate's ordered list is kept (seconds). */
const LIST_TTL = 600;
/** v2 (20 Nov 2026): entries carry their company (`c`) */
const LIST_VERSION = 'v2';

export interface RecommendationFilters {
  workMode?: string;
  type?: string;
  experienceLevel?: string;
  /** A place as typed ("Pune", "Delhi NCR", "Karnataka") */
  location?: string;
  /** Posted in the last N days */
  postedWithin?: number;
  /** The lowest match to show (default RECOMMEND_MIN) */
  minMatch?: number;
  sort?: 'match' | 'newest' | 'salary';
}

/** One ordered entry: job id, match score, list position score, posted (ms), top pay, company. */
interface Ranked {
  id: string;
  s: number;
  r: number;
  p: number;
  $: number;
  c: string | null;
}

/** What a match card shows, kept small for lists. */
export interface MatchSummary {
  score: number;
  label: MatchResult['label'];
  reasons: string[];
  gaps: string[];
  matchedSkills: string[];
  missingSkills: string[];
}

export function summarise(match: MatchResult, reasons = 3, gaps = 2): MatchSummary {
  return {
    score: match.score,
    label: match.label,
    reasons: match.reasons.slice(0, reasons),
    gaps: match.gaps.slice(0, gaps),
    matchedSkills: match.matchedSkills.slice(0, 8),
    missingSkills: match.missingSkills.slice(0, 6),
  };
}

// ── Candidates ─────────────────────────────────────────────────────────

/** A candidate by user id or profile id, with what the engine reads. */
export async function loadCandidate(
  idOrUserId: string
): Promise<{ row: CandidateMatchRow; features: CandidateFeatures } | null> {
  const row = await prisma.candidateProfile.findFirst({
    where: { OR: [{ userId: idOrUserId }, { id: idOrUserId }] },
    select: CANDIDATE_MATCH_SELECT,
  });
  return row ? { row, features: candidateFeatures(row) } : null;
}

/** What a candidate could add for better matches, most useful first. */
export function profileGaps(c: CandidateFeatures): Array<{ key: string; label: string }> {
  const gaps: Array<{ key: string; label: string }> = [];
  if (!c.roles.some((r) => r.desired)) {
    gaps.push({ key: 'roles', label: 'Add the roles you want (Career preferences)' });
  }
  if (c.skills.length < 3) gaps.push({ key: 'skills', label: 'Add your key skills' });
  if (!c.currentPlace && !c.preferredPlaces.length && !c.anywhere) {
    gaps.push({ key: 'locations', label: 'Add where you live and want to work' });
  }
  if (c.years <= 0 && !c.level) {
    gaps.push({
      key: 'experience',
      label: 'Add your work experience (or mark yourself a fresher)',
    });
  }
  if (c.expectedAnnual === null) gaps.push({ key: 'salary', label: 'Add your expected salary' });
  if (!c.jobTypes.length || !c.workModes.length) {
    gaps.push({ key: 'preferences', label: 'Pick the job types and work modes you want' });
  }
  return gaps.slice(0, 4);
}

// ── Gathering jobs ─────────────────────────────────────────────────────

/** The index clauses for a page's filters. */
async function jobFilterClauses(f: RecommendationFilters): Promise<any[]> {
  const out: any[] = [];
  if (f.workMode === 'REMOTE') {
    out.push({
      bool: { should: [{ term: { workMode: 'REMOTE' } }, { term: { isRemote: true } }] },
    });
  } else if (f.workMode) out.push({ term: { workMode: f.workMode } });
  if (f.type) {
    out.push(
      { term: { type: f.type } },
      { bool: { must_not: [{ term: { jobTypeKnown: false } }] } }
    );
  }
  if (f.experienceLevel && LEVEL_YEARS[f.experienceLevel]) {
    const [lo, hi] = LEVEL_YEARS[f.experienceLevel];
    out.push({
      bool: {
        should: [
          { term: { experienceLevel: f.experienceLevel } },
          {
            bool: {
              filter: [{ range: { experienceMin: { lte: hi } } }],
              should: [
                { range: { experienceMax: { gte: lo } } },
                { bool: { must_not: [{ exists: { field: 'experienceMax' } }] } },
              ],
              minimum_should_match: 1,
              must_not: [{ term: { experienceKnown: false } }],
            },
          },
        ],
        minimum_should_match: 1,
      },
    });
  }
  if (f.location?.trim()) {
    // As the job search reads a place (services/places): "Anywhere in India"
    // is all of India, a state every town in it, a city its neighbourhoods
    const { jobPlaceFilter } = await import('../services/public-jobs.service');
    const { jobPlaceClauses } = await import('../services/search.service');
    const placed = await jobPlaceFilter({ location: f.location.trim() });
    if (placed.filter) {
      const clauses = jobPlaceClauses(placed.filter);
      out.push(...clauses.filter);
      if (clauses.mustNot.length > 0) out.push({ bool: { must_not: clauses.mustNot } });
    }
  }
  if (f.postedWithin && f.postedWithin > 0) {
    out.push({ range: { postedAt: { gte: `now-${Math.round(f.postedWithin)}d/d` } } });
  }
  return out;
}

/** Native jobs, plus external ones whose source allows `surface`. */
function surfaceClause(surface: 'recommendations' | 'matchDigest' | 'native'): any {
  if (surface === 'native') return { bool: { must_not: [{ term: { origin: 'EXTERNAL' } }] } };
  return {
    bool: {
      should: [
        { bool: { must_not: [{ term: { origin: 'EXTERNAL' } }] } },
        { term: { surfaces: surface } },
      ],
      minimum_should_match: 1,
    },
  };
}

/** The index's possible fits for a candidate: role words, skills, places, field. */
function jobRecallShould(c: CandidateFeatures, signals?: CandidateSignals): any[] {
  const should: any[] = [];
  // What they've been searching for lately: those jobs join the pool too (20 Nov 2026)
  for (const q of signals?.searched.slice(0, 3) ?? []) {
    should.push({
      match: { title: { query: q.text, operator: 'or', minimum_should_match: '60%', boost: 2.5 } },
    });
  }
  const roles = c.roles.slice(0, 6);
  for (const role of roles) {
    const boost = role.desired ? 5 : role.weight >= 0.95 ? 4 : 2;
    should.push({
      match: { title: { query: role.text, operator: 'or', minimum_should_match: '60%', boost } },
    });
    const words = roleWords(role.text);
    if (words.core.length) {
      should.push({
        match: { title: { query: words.core.join(' '), operator: 'or', boost: boost / 2 } },
      });
    }
  }
  const skills = c.skills.slice(0, 40).map((s) => s.name);
  if (skills.length) {
    should.push({
      match: { 'skills.text': { query: skills.join(' '), operator: 'or', boost: 2 } },
    });
    should.push({ terms: { skills, boost: 1 } });
  }
  const cities = [c.currentPlace, ...c.preferredPlaces]
    .map((p) => p?.city)
    .filter((x): x is string => !!x);
  if (cities.length) should.push({ terms: { placeCities: [...new Set(cities)], boost: 1.5 } });
  if (c.workModes.includes('REMOTE')) {
    should.push({ term: { workMode: { value: 'REMOTE', boost: 1 } } });
  }
  if (c.areas.length) should.push({ terms: { functionalArea: c.areas, boost: 1 } });
  return should;
}

async function gatherJobDocs(
  c: CandidateFeatures,
  opts: {
    filters: RecommendationFilters;
    surface: 'recommendations' | 'matchDigest' | 'native';
    exclude: Set<string>;
    size: number;
    signals?: CandidateSignals;
    /** More clauses: a career stage's scope (stage-coach.service.ts) */
    extra?: unknown[];
    extraMustNot?: unknown[];
  }
): Promise<JobFeatures[] | null> {
  if (!(await isFeatureEnabled('enableElasticsearch'))) return null;
  try {
    const should = jobRecallShould(c, opts.signals);
    const filter = [
      { term: { status: 'OPEN' } },
      surfaceClause(opts.surface),
      ...(await jobFilterClauses(opts.filters)),
      ...(opts.extra ?? []),
    ];
    const mustNot = [
      ...(opts.exclude.size ? [{ ids: { values: [...opts.exclude].slice(0, 2000) } }] : []),
      ...(opts.extraMustNot ?? []),
    ];
    const query = should.length
      ? { bool: { filter, should, minimum_should_match: 1, must_not: mustNot } }
      : { bool: { filter, must_not: mustNot } };
    const result = await searchAs('Matching jobs').search({
      index: ELASTIC_INDICES.JOBS,
      size: opts.size,
      query,
      _source: JOB_DOC_FIELDS,
      sort: should.length
        ? ['_score', { postedAt: { order: 'desc' } }]
        : [{ postedAt: { order: 'desc' } }],
      track_total_hits: false,
    });
    return (result.hits?.hits ?? [])
      .map((h: any) => (h._source ? jobFeaturesFromDoc(h._source) : null))
      .filter((j: JobFeatures | null): j is JobFeatures => !!j && !!j.id);
  } catch (err) {
    logger.warn('Match engine: job search failed, reading the database', {
      err: err instanceof Error ? err.message : err,
    });
    return null;
  }
}

/** The database's possible fits, when the index can't answer. */
async function gatherJobRows(
  c: CandidateFeatures,
  opts: {
    filters: RecommendationFilters;
    surface: 'recommendations' | 'matchDigest' | 'native';
    exclude: Set<string>;
    size: number;
    signals?: CandidateSignals;
  }
): Promise<JobFeatures[]> {
  const or: Prisma.JobPostWhereInput[] = [];
  const phrases = [
    ...c.roles.slice(0, 4).map((r) => r.text),
    ...(opts.signals?.searched.slice(0, 3).map((q) => q.text) ?? []),
  ];
  for (const phrase of phrases) {
    for (const word of roleWords(phrase).core.slice(0, 2)) {
      if (word.length >= 3) or.push({ title: { contains: word, mode: 'insensitive' } });
    }
  }
  const skills = c.skills.slice(0, 30).map((s) => s.name);
  if (skills.length) or.push({ skillsRequired: { hasSome: skills } });
  for (const p of [c.currentPlace, ...c.preferredPlaces].slice(0, 5)) {
    if (p?.city) or.push({ location: { contains: p.city, mode: 'insensitive' } });
  }
  const and: Prisma.JobPostWhereInput[] = [];
  if (opts.surface === 'native') and.push({ origin: 'NATIVE' });
  else {
    and.push(
      await jobSurfaceWhere(opts.surface === 'matchDigest' ? 'matchDigest' : 'recommendations')
    );
  }
  const f = opts.filters;
  if (f.workMode) and.push({ workMode: f.workMode as any });
  if (f.type) and.push({ type: f.type as any, jobTypeKnown: true });
  if (f.experienceLevel) and.push({ experienceLevel: f.experienceLevel as any });
  if (f.location?.trim()) {
    // While search is down: as typed, and any town within the place it names
    // (services/places); India or "Anywhere" narrows nothing
    const typed = f.location.trim();
    const within = placeNamesOf(typed, 40);
    if (within !== null) {
      and.push({
        OR: [...new Set([typed, ...within])].slice(0, 60).map((name) => ({
          location: { contains: name, mode: 'insensitive' as const },
        })),
      });
    }
  }
  if (f.postedWithin && f.postedWithin > 0) {
    and.push({ publishedAt: { gte: new Date(Date.now() - f.postedWithin * 86_400_000) } });
  }
  const rows = await prisma.jobPost.findMany({
    where: {
      status: 'OPEN',
      id: { notIn: [...opts.exclude].slice(0, 2000) },
      AND: and,
      ...(or.length ? { OR: or } : {}),
    },
    select: JOB_MATCH_SELECT,
    orderBy: { createdAt: 'desc' },
    take: opts.size,
  });
  return rows.map(jobFeaturesFromRow);
}

/**
 * Score and order a pool for a candidate: theirs to see, best first. A
 * Premium candidate's priorities (priorities.ts) lean the order, never the score.
 */
function rankJobs(
  c: CandidateFeatures,
  jobs: JobFeatures[],
  signals: CandidateSignals,
  minScore: number,
  priorities: readonly RankingPriority[] = []
): Array<{ job: JobFeatures; match: MatchResult; rank: number }> {
  const out: Array<{ job: JobFeatures; match: MatchResult; rank: number }> = [];
  const seen = new Set<string>();
  const now = Date.now();
  for (const job of jobs) {
    if (seen.has(job.id) || signals.excluded.has(job.id)) continue;
    seen.add(job.id);
    if (c.blockedCompanies.length && blocksCompany(c.blockedCompanies, job.companyName)) continue;
    const match = scoreMatch(c, job);
    if (match.score < minScore) continue;
    const lean = priorities.length ? priorityBoost(priorities, job, match, c, now) : 0;
    out.push({ job, match, rank: match.score + rankBoost(job, signals, now) + lean });
  }
  out.sort(byPlace);
  // Several postings of one company at the top read as one: later ones step back a little
  const perCompany = new Map<string, number>();
  for (const item of out) {
    const key = item.job.companyId ?? item.job.companyName ?? item.job.id;
    const n = (perCompany.get(key) ?? 0) + 1;
    perCompany.set(key, n);
    if (n > 2) item.rank -= Math.min(6, (n - 2) * 1.5);
  }
  return out.sort(byPlace);
}

/**
 * A candidate's list order: by place (the match with their signals and
 * priorities), a whole point at a time; within one, the better match; and
 * between equal matches, the job plans' "matched first" (20 Nov 2026):
 * Premium jobs, then Standard ones. A paid job never passes a better fit.
 */
function byPlace(
  a: { job: JobFeatures; match: MatchResult; rank: number },
  b: { job: JobFeatures; match: MatchResult; rank: number }
): number {
  return (
    Math.round(b.rank) - Math.round(a.rank) ||
    b.match.score - a.match.score ||
    b.job.paidTier - a.job.paidTier ||
    b.rank - a.rank
  );
}

// ── Recommendations ────────────────────────────────────────────────────

const hash = (value: unknown) =>
  createHash('sha1').update(JSON.stringify(value)).digest('hex').slice(0, 16);

/**
 * A candidate's whole ordered list of matching jobs for a filter set (kept
 * LIST_TTL), with their profile and signals. Null without a profile. The
 * recommendations page reads it a page at a time; "companies hiring for
 * you" reads it whole.
 */
async function rankedJobList(
  userId: string,
  poolFilters: Omit<RecommendationFilters, 'sort' | 'minMatch'>
): Promise<{
  list: Ranked[];
  candidate: { row: CandidateMatchRow; features: CandidateFeatures };
  signals: CandidateSignals;
} | null> {
  const candidate = await loadCandidate(userId);
  if (!candidate) return null;
  const { row, features } = candidate;
  const [signals, priorities] = await Promise.all([
    loadSignals(row.userId, row.id).catch((err) => {
      logger.warn('Match engine: signals unavailable', {
        err: err instanceof Error ? err.message : err,
      });
      return NO_SIGNALS;
    }),
    activePriorities(row),
  ]);
  // Their priorities are in the key: a change, or a plan that ends, makes a new list
  const key = `match:jobs:${LIST_VERSION}:${row.userId}:${hash({
    poolFilters,
    at: row.updatedAt.getTime(),
    p: priorities,
  })}`;

  let list: Ranked[] | null = null;
  try {
    const cached = await redis.get(key);
    if (cached) list = JSON.parse(cached) as Ranked[];
  } catch {
    // Built below
  }
  if (!list) {
    const opts = {
      filters: poolFilters,
      surface: 'recommendations' as const,
      exclude: signals.excluded,
      size: POOL,
      signals,
    };
    const jobs = (await gatherJobDocs(features, opts)) ?? (await gatherJobRows(features, opts));
    list = rankJobs(features, jobs, signals, 25, priorities).map(({ job, match, rank }) => ({
      id: job.id,
      s: match.score,
      r: Math.round(rank * 10) / 10,
      p: job.postedAt?.getTime() ?? 0,
      $: job.salaryMax ?? job.salaryMin ?? 0,
      c: job.companyId ?? null,
    }));
    redis.set(key, JSON.stringify(list), 'EX', LIST_TTL).catch(() => {});
  }
  return { list, candidate, signals };
}

/**
 * A candidate's recommended jobs, ordered, a page at a time: ids with their
 * scores (the caller loads and shows the jobs). Null without a profile.
 */
export async function recommendJobIds(
  userId: string,
  filters: RecommendationFilters,
  page: number,
  limit: number
): Promise<{
  ids: Array<{ id: string; score: number }>;
  total: number;
  candidate: { row: CandidateMatchRow; features: CandidateFeatures };
  signals: CandidateSignals;
} | null> {
  const minMatch = Math.max(0, Math.min(95, filters.minMatch ?? RECOMMEND_MIN));
  const { sort, minMatch: _min, ...poolFilters } = filters;
  const ranked = await rankedJobList(userId, poolFilters);
  if (!ranked) return null;
  const { list, candidate, signals } = ranked;

  // Turned down or applied to since the list was made
  let shown = list.filter((r) => r.s >= minMatch && !signals.excluded.has(r.id));
  if (sort === 'newest') shown = [...shown].sort((a, b) => b.p - a.p || b.s - a.s);
  else if (sort === 'salary') shown = [...shown].sort((a, b) => b.$ - a.$ || b.s - a.s);
  const start = (page - 1) * limit;
  return {
    ids: shown.slice(start, start + limit).map((r) => ({ id: r.id, score: r.s })),
    total: shown.length,
    candidate,
    signals,
  };
}

/** Forget a candidate's ordered lists (after they turn a job down or apply). */
export async function forgetRecommendations(userId: string): Promise<void> {
  try {
    const keys: string[] = [];
    let cursor = '0';
    do {
      const [next, found] = await redis.scan(
        cursor,
        'MATCH',
        `match:jobs:${LIST_VERSION}:${userId}:*`,
        'COUNT',
        100
      );
      cursor = next;
      keys.push(...found);
    } while (cursor !== '0' && keys.length < 200);
    if (keys.length) await redis.del(...keys);
  } catch {
    // They expire within LIST_TTL anyway
  }
}

/** How a candidate fits a job, from the job's database row. */
export function matchRow(
  c: CandidateFeatures,
  row: JobMatchRow,
  perspective: Perspective = 'candidate'
): MatchResult {
  return scoreMatch(c, jobFeaturesFromRow(row), { perspective });
}

/** How a candidate (user or profile id) fits a job, or null when either is missing. */
export async function matchPair(
  candidateIdOrUserId: string,
  jobId: string,
  perspective: Perspective = 'candidate'
): Promise<MatchResult | null> {
  const [candidate, job] = await Promise.all([
    loadCandidate(candidateIdOrUserId),
    prisma.jobPost.findUnique({ where: { id: jobId }, select: JOB_MATCH_SELECT }),
  ]);
  if (!candidate || !job) return null;
  return scoreMatch(candidate.features, jobFeaturesFromRow(job), { perspective });
}

/**
 * Match summaries for jobs a search found, for a signed-in candidate's
 * badges (by job id). Their search documents carry what scoring reads.
 */
export async function matchSearchHits(
  userId: string,
  docs: Array<Record<string, unknown>>
): Promise<Map<string, MatchSummary>> {
  const out = new Map<string, MatchSummary>();
  if (!docs.length) return out;
  const candidate = await loadCandidate(userId);
  if (!candidate) return out;
  for (const doc of docs) {
    const id = typeof doc.id === 'string' ? doc.id : null;
    if (!id) continue;
    out.set(id, summarise(scoreMatch(candidate.features, jobFeaturesFromDoc(doc)), 2, 1));
  }
  return out;
}

/**
 * A candidate's search results in their best-match order (20 Nov 2026): each
 * job's place blends how well the words match it (the search's own score,
 * scaled to the best) with how well it fits their profile; with no words
 * typed the fit leads. Their signals (follows, refusals, recent searches,
 * freshness) nudge it a little. Ties keep the search's order. The job ids in
 * that order with each job's match, or null without a profile.
 */
export async function rerankSearchHits(
  userId: string,
  hits: Array<Record<string, unknown>>,
  opts: { hasWords: boolean }
): Promise<{ order: string[]; badges: Map<string, MatchSummary> } | null> {
  const candidate = await loadCandidate(userId);
  if (!candidate) return null;
  const [signals, priorities] = await Promise.all([
    loadSignals(candidate.row.userId, candidate.row.id).catch(() => NO_SIGNALS),
    activePriorities(candidate.row),
  ]);
  const best = Math.max(0, ...hits.map((h) => Number(h._score) || 0)) || 1;
  const ranked: Array<{ id: string; at: number; place: number; match: MatchResult }> = [];
  const now = Date.now();
  hits.forEach((hit, at) => {
    const id = typeof hit.id === 'string' ? hit.id : null;
    if (!id) return;
    const job = jobFeaturesFromDoc(hit);
    const match = scoreMatch(candidate.features, job);
    const words = (Number(hit._score) || 0) / best;
    const fit = match.score / 100;
    // Paid placement keeps its edge (the Premium plan's Top Search Visibility,
    // the Standard plan's Top Listing Boost), as the search's own weights give it
    const paid = hit.isPremium === true ? 8 : hit.isFeatured === true ? 5 : 0;
    // A Premium candidate's priorities, as in their recommendations
    const lean = priorities.length
      ? 0.5 * priorityBoost(priorities, job, match, candidate.features, now)
      : 0;
    const place =
      (opts.hasWords ? 0.6 * words + 0.4 * fit : 0.3 * words + 0.7 * fit) * 100 +
      0.5 * rankBoost(job, signals, now) +
      lean +
      paid;
    ranked.push({ id, at, place, match });
  });
  ranked.sort((a, b) => b.place - a.place || a.at - b.at);
  return {
    order: ranked.map((r) => r.id),
    badges: new Map(ranked.map((r) => [r.id, summarise(r.match, 2, 1)])),
  };
}

/**
 * A candidate's (user or profile id) match on each of these job rows, by job
 * id; null without a profile. "More jobs like the one you applied to" keeps
 * the ones that also fit (20 Nov 2026).
 */
export async function matchRowsFor(
  candidateIdOrUserId: string,
  rows: JobMatchRow[]
): Promise<Map<string, MatchResult> | null> {
  const candidate = await loadCandidate(candidateIdOrUserId);
  if (!candidate) return null;
  return new Map(
    rows.map((row) => [row.id, scoreMatch(candidate.features, jobFeaturesFromRow(row))])
  );
}

/** Match summaries for job rows (the search's database answer), by job id. */
export async function matchJobRows(
  userId: string,
  rows: JobMatchRow[]
): Promise<Map<string, MatchSummary>> {
  const out = new Map<string, MatchSummary>();
  if (!rows.length) return out;
  const candidate = await loadCandidate(userId);
  if (!candidate) return out;
  for (const row of rows) {
    out.set(row.id, summarise(scoreMatch(candidate.features, jobFeaturesFromRow(row)), 2, 1));
  }
  return out;
}

/**
 * Jobs that match a candidate well enough to tell them, best first (match
 * alerts and the weekly digest). Native jobs only unless `includeExternal`
 * (then external ones whose source allows match digests).
 */
export async function matchingJobsForAlerts(
  userId: string,
  opts: { includeExternal?: boolean; limit?: number; minScore?: number } = {}
): Promise<Array<{ job: JobFeatures; match: MatchResult }>> {
  const candidate = await loadCandidate(userId);
  if (!candidate) return [];
  const signals = await loadSignals(candidate.row.userId, candidate.row.id).catch(() => NO_SIGNALS);
  const gatherOpts = {
    filters: {},
    surface: opts.includeExternal ? ('matchDigest' as const) : ('native' as const),
    exclude: signals.excluded,
    size: 200,
    signals,
  };
  const jobs =
    (await gatherJobDocs(candidate.features, gatherOpts)) ??
    (await gatherJobRows(candidate.features, gatherOpts));
  return rankJobs(candidate.features, jobs, signals, opts.minScore ?? ALERT_MIN)
    .slice(0, opts.limit ?? 20)
    .map(({ job, match }) => ({ job, match }));
}

// ── Candidates for a job ───────────────────────────────────────────────

export interface CandidateMatchItem {
  row: CandidateMatchRow;
  match: MatchResult;
}

/** The index's possible fits for a job; null when it can't answer. */
async function gatherCandidateIds(
  job: JobFeatures,
  discoverableOnly: boolean,
  size: number
): Promise<string[] | null> {
  if (!(await isFeatureEnabled('enableElasticsearch'))) return null;
  try {
    const title = [job.title, ...(job.titleAliases ?? []), ...job.titleExtras].join(' ');
    const should: any[] = [
      {
        multi_match: {
          query: title,
          fields: ['currentRole^3', 'headline^2', 'experienceText'],
          operator: 'or',
          minimum_should_match: '50%',
          boost: 3,
        },
      },
    ];
    const core = roleWords(job.title).core;
    if (core.length) {
      should.push({
        multi_match: {
          query: core.join(' '),
          fields: ['currentRole^2', 'headline'],
          operator: 'or',
        },
      });
    }
    const skills = [...job.skills, ...job.niceSkills].map((s) => s.name);
    if (skills.length) {
      should.push({
        match: { 'skills.text': { query: skills.join(' '), operator: 'or', boost: 2 } },
      });
    }
    const cities = job.places.map((p) => p.city).filter((x): x is string => !!x);
    if (cities.length) {
      should.push(
        { terms: { city: cities, boost: 1 } },
        { terms: { preferredLocations: cities, boost: 1 } }
      );
    }
    if (job.area) should.push({ term: { functionalArea: { value: job.area, boost: 0.5 } } });
    const result = await searchAs('Matching candidates').search({
      index: ELASTIC_INDICES.CANDIDATES,
      size,
      query: {
        bool: {
          should,
          minimum_should_match: 1,
          ...(discoverableOnly ? { must_not: [{ term: { searchable: false } }] } : {}),
        },
      },
      _source: ['id'],
      track_total_hits: false,
    });
    return (result.hits?.hits ?? [])
      .map((h: any) => (typeof h._source?.id === 'string' ? h._source.id : null))
      .filter((id: string | null): id is string => !!id);
  } catch (err) {
    logger.warn('Match engine: candidate search failed, reading the database', {
      err: err instanceof Error ? err.message : err,
    });
    return null;
  }
}

/**
 * Candidates who fit a job, best first, each with their match (employer
 * wording unless asked). `discoverableOnly`: only those employers may find
 * (for showing them to employers); otherwise every live account (for telling
 * candidates about a job). Leaves out anyone who keeps the company away.
 */
/** How many possible fits a job's pool reads. */
const JOB_POOL = 300;

/**
 * A job's talent pool: the profiles most like it (the index's possible fits,
 * else the database's), those employers may find when `discoverableOnly`,
 * every live account otherwise. `capped`: the read stopped at its limit.
 */
async function jobPoolRows(
  job: JobFeatures,
  discoverableOnly: boolean,
  size = JOB_POOL
): Promise<{ rows: CandidateMatchRow[]; capped: boolean }> {
  const where: Prisma.CandidateProfileWhereInput = discoverableOnly
    ? DISCOVERABLE_CANDIDATE
    : LIVE_CANDIDATE;
  const ids = await gatherCandidateIds(job, discoverableOnly, size);
  if (ids) {
    const rows = ids.length
      ? await prisma.candidateProfile.findMany({
          where: { id: { in: ids }, ...where },
          select: CANDIDATE_MATCH_SELECT,
        })
      : [];
    return { rows, capped: ids.length >= size };
  }
  const or: Prisma.CandidateProfileWhereInput[] = [];
  const skills = [...job.skills, ...job.niceSkills].map((s) => s.name);
  if (skills.length) or.push({ skills: { hasSome: skills } });
  for (const word of roleWords(job.title).core.slice(0, 3)) {
    if (word.length >= 3) {
      or.push({ currentRole: { contains: word, mode: 'insensitive' } });
      or.push({ headline: { contains: word, mode: 'insensitive' } });
    }
  }
  for (const p of job.places.slice(0, 5)) {
    if (p.city) or.push({ city: { equals: p.city, mode: 'insensitive' } });
  }
  const rows = await prisma.candidateProfile.findMany({
    where: { ...where, ...(or.length ? { OR: or } : {}) },
    select: CANDIDATE_MATCH_SELECT,
    orderBy: { updatedAt: 'desc' },
    take: size,
  });
  return { rows, capped: rows.length >= size };
}

export async function candidatesForJob(
  jobId: string,
  opts: {
    discoverableOnly: boolean;
    minScore?: number;
    limit?: number;
    exclude?: Set<string>;
    perspective?: Perspective;
    /**
     * The job's hiring priorities (hiring-priorities.ts), when its plan has
     * them: the order leans toward people who do well on them, never the score
     */
    priorities?: readonly HiringPriority[];
  }
): Promise<CandidateMatchItem[]> {
  const row = await prisma.jobPost.findUnique({ where: { id: jobId }, select: JOB_MATCH_SELECT });
  if (!row) return [];
  const job = jobFeaturesFromRow(row);
  const { rows: profiles } = await jobPoolRows(job, opts.discoverableOnly);
  const minScore = opts.minScore ?? 40;
  // The company's own name, a confidential job's too (its features carry none)
  const companyName = row.company?.companyName ?? null;
  const out: Array<CandidateMatchItem & { lean: number; c: CandidateFeatures }> = [];
  for (const profile of profiles) {
    if (opts.exclude?.has(profile.id) || opts.exclude?.has(profile.userId)) continue;
    if (blocksCompany(profile.blockedCompanies ?? [], companyName)) continue;
    const c = candidateFeatures(profile);
    const match = scoreMatch(c, job, { perspective: opts.perspective ?? 'employer' });
    if (match.score >= minScore) out.push({ row: profile, match, lean: 0, c });
  }
  if (opts.priorities?.length && out.length) {
    const trust = await trustOf(out.map((o) => o.row.userId));
    const now = Date.now();
    for (const o of out) {
      o.lean = hiringPriorityBoost(
        opts.priorities,
        o.c,
        job,
        o.match,
        { verified: trust.has(o.row.userId), updatedAt: o.row.updatedAt },
        now
      );
    }
  }
  // Candidate Premium's "matched first" (20 Nov 2026): among equal fits its
  // holders lead; a better fit always stays ahead
  const { top } = await paidCandidateVisibility();
  const paidFirst = (userId: string) => (top.has(userId) ? 0 : 1);
  out.sort(
    (a, b) =>
      Math.round(b.match.score + b.lean) - Math.round(a.match.score + a.lean) ||
      b.match.score - a.match.score ||
      paidFirst(a.row.userId) - paidFirst(b.row.userId) ||
      b.row.updatedAt.getTime() - a.row.updatedAt.getTime()
  );
  return out.slice(0, opts.limit ?? 50).map(({ row: r, match }) => ({ row: r, match }));
}

/** Whose identity check stands, of these user ids (empty when unknown). */
async function trustOf(userIds: string[]): Promise<Set<string>> {
  try {
    const { candidateTrustFor } = await import('../services/candidate-trust');
    const trust = await candidateTrustFor(userIds);
    return new Set([...trust].filter(([, t]) => t.idVerified).map(([id]) => id));
  } catch {
    return new Set();
  }
}

/**
 * Match scores (0–100, as the employer reads them) for listed applications
 * that have none (made before scores were stored, 19 Nov 2026), from the
 * profiles already loaded with them, by application id. Saved after the
 * answer, for the next list and the "Match" sort.
 */
export async function fillApplicationScores(
  apps: Array<{ id?: unknown; jobId?: unknown; matchScore?: unknown; candidate?: unknown }>
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const missing = apps
    .filter(
      (a) =>
        typeof a.id === 'string' &&
        typeof a.jobId === 'string' &&
        (a.matchScore === null || a.matchScore === undefined) &&
        a.candidate &&
        typeof a.candidate === 'object'
    )
    .slice(0, 50);
  if (!missing.length) return out;
  const jobs = await prisma.jobPost.findMany({
    where: { id: { in: [...new Set(missing.map((a) => a.jobId as string))] } },
    select: JOB_MATCH_SELECT,
  });
  const byId = new Map(jobs.map((j) => [j.id, jobFeaturesFromRow(j)]));
  for (const a of missing) {
    const job = byId.get(a.jobId as string);
    if (!job) continue;
    const features = candidateFeatures(a.candidate as CandidateMatchRow);
    out.set(a.id as string, scoreMatch(features, job, { perspective: 'employer' }).score);
  }
  // Never scored before: this is also the first, "when they applied", score
  void Promise.all(
    [...out].map(([id, score]) =>
      prisma.jobApplication.updateMany({
        where: { id, matchScore: null },
        data: { matchScore: score, appliedMatchScore: score },
      })
    )
  ).catch((err) =>
    logger.warn('Saving application match scores failed', {
      err: err instanceof Error ? err.message : err,
    })
  );
  return out;
}

/**
 * Each candidate's best match among the employer's live jobs (its five most
 * recent), by candidate profile id: Find Candidates' cards (19 Nov 2026),
 * where it replaced a count of skills shared with all the jobs at once.
 * `candidateIds` may be profile or user ids.
 */
export async function bestJobMatches(
  employerUserId: string,
  candidateIds: string[]
): Promise<Map<string, { match: MatchSummary; job: { id: string; title: string } }>> {
  const out = new Map<string, { match: MatchSummary; job: { id: string; title: string } }>();
  const ids = [...new Set(candidateIds.filter(Boolean))].slice(0, 100);
  if (!ids.length) return out;
  const { companyAccessWhere } = await import('../services/employer-context.service');
  const jobs = await prisma.jobPost.findMany({
    where: { status: 'OPEN', company: companyAccessWhere(employerUserId) },
    orderBy: { createdAt: 'desc' },
    take: 5,
    select: JOB_MATCH_SELECT,
  });
  if (!jobs.length) return out;
  const scored = jobs.map((row) => ({ row, job: jobFeaturesFromRow(row) }));
  const profiles = await prisma.candidateProfile.findMany({
    where: { OR: [{ id: { in: ids } }, { userId: { in: ids } }] },
    select: CANDIDATE_MATCH_SELECT,
  });
  for (const profile of profiles) {
    const c = candidateFeatures(profile);
    let best: { match: MatchResult; row: JobMatchRow } | null = null;
    for (const { row, job } of scored) {
      const match = scoreMatch(c, job, { perspective: 'employer' });
      if (!best || match.score > best.match.score) best = { match, row };
    }
    if (best) {
      out.set(profile.id, {
        match: summarise(best.match),
        job: { id: best.row.id, title: best.row.title },
      });
    }
  }
  return out;
}

/** Who holds paid candidate visibility now (user ids), kept a minute. */
let paidCache: { at: number; top: Set<string>; boosted: Set<string> } | null = null;

/**
 * The candidates whose plan buys search visibility (as the CV search ranks
 * them, search.service): Candidate Premium's top visibility, and its profile
 * boost while an activated boost window runs. Empty sets when unknown.
 */
export async function paidCandidateVisibility(): Promise<{
  top: Set<string>;
  boosted: Set<string>;
}> {
  if (paidCache && Date.now() - paidCache.at < 60_000) return paidCache;
  try {
    const { getUsersWithFeatureAll } = await import('../services/entitlement.service');
    const [top, boostHolders, boosting] = await Promise.all([
      getUsersWithFeatureAll('feature.candidate_top_visibility'),
      getUsersWithFeatureAll('feature.candidate_profile_boost'),
      prisma.candidateProfile.findMany({
        where: { profileBoostActiveUntil: { gt: new Date() } },
        select: { userId: true },
      }),
    ]);
    const holders = new Set(boostHolders);
    paidCache = {
      at: Date.now(),
      top: new Set(top),
      boosted: new Set(boosting.map((b) => b.userId).filter((id) => holders.has(id))),
    };
    return paidCache;
  } catch {
    return { top: new Set(), boosted: new Set() };
  }
}

/**
 * Candidates (by user id) ordered by how well they fit the given jobs (the
 * best of them each), blended with how the search ranked them (its words
 * and weights) and their paid visibility; each with their match and the job
 * it's for (employer wording). Ties keep the given order; ids without a
 * profile follow, in order.
 */
/**
 * The CV search's match tools (20 Nov 2026), over the results ranked for the
 * employer's jobs: the lowest match to keep (every CV plan), people who list
 * every must-have skill and close fits (one change to the job from a good
 * match), both for one job (CV Pro and Enterprise), and the job's hiring
 * priorities in the order.
 */
export interface CandidateMatchFilters {
  minMatch?: number;
  mustHaves?: boolean;
  closeFits?: boolean;
}

export const hasCandidateMatchFilters = (f?: CandidateMatchFilters | null): boolean =>
  Boolean(f && (f.minMatch || f.mustHaves || f.closeFits));

/** A ranked candidate's match, the job it's for, and (a close fit) the change that lifts them. */
export interface RankedCandidateMatch {
  match: MatchSummary;
  job: { id: string; title: string };
  closeFit?: { title: string; projected: number };
}

async function rankCandidatesByFit(
  jobs: JobMatchRow[],
  userIds: string[],
  opts: {
    scores?: Map<string, number>;
    hasWords?: boolean;
    filters?: CandidateMatchFilters;
    priorities?: readonly HiringPriority[];
  }
): Promise<{
  order: string[];
  matches: Map<string, RankedCandidateMatch>;
  /** Some were left out by the match filters */
  filtered: boolean;
}> {
  const ids = [...new Set(userIds.filter(Boolean))];
  const scoredJobs = jobs.map((row) => ({ row, job: jobFeaturesFromRow(row) }));
  const [profiles, paid] = await Promise.all([
    ids.length && scoredJobs.length
      ? prisma.candidateProfile.findMany({
          where: { userId: { in: ids } },
          select: CANDIDATE_MATCH_SELECT,
        })
      : Promise.resolve([] as CandidateMatchRow[]),
    paidCandidateVisibility(),
  ]);
  const filters = opts.filters ?? {};
  const filtering = hasCandidateMatchFilters(filters);
  const priorities = scoredJobs.length === 1 ? (opts.priorities ?? []) : [];
  const trust = priorities.length
    ? await trustOf(profiles.map((p) => p.userId))
    : new Set<string>();
  const position = new Map(ids.map((id, i) => [id, i]));
  const bestScore = Math.max(0, ...[...(opts.scores?.values() ?? [])]) || 0;
  const relevance = (id: string) =>
    bestScore > 0
      ? (opts.scores?.get(id) ?? 0) / bestScore
      : 1 - (position.get(id) ?? 0) / Math.max(1, ids.length);
  const now = Date.now();
  const placed: Array<{
    userId: string;
    best: { match: MatchResult; row: JobMatchRow; job: JobFeatures } | null;
    place: number;
    closeFit?: { title: string; projected: number };
  }> = [];
  for (const p of profiles) {
    const c = candidateFeatures(p);
    let best: { match: MatchResult; row: JobMatchRow; job: JobFeatures } | null = null;
    for (const { row, job } of scoredJobs) {
      const match = scoreMatch(c, job, { perspective: 'employer' });
      if (!best || match.score > best.match.score) best = { match, row, job };
    }
    let closeFit: { title: string; projected: number } | undefined;
    if (filtering) {
      if (!best) continue;
      if (filters.minMatch && best.match.score < filters.minMatch) continue;
      if (filters.mustHaves && !meetsMustHaves(c, best.job)) continue;
      if (filters.closeFits) {
        const change = closeFitChange(c, best.job);
        if (!change) continue;
        closeFit = { title: change.title, projected: change.projected };
      }
    }
    const fit = (best?.match.score ?? 0) / 100;
    const rel = relevance(p.userId);
    const bonus = paid.top.has(p.userId) ? 10 : paid.boosted.has(p.userId) ? 6 : 0;
    // The job's hiring priorities lean the order (half as much as on its own page)
    const lean =
      best && priorities.length
        ? 0.5 *
          hiringPriorityBoost(
            priorities,
            c,
            best.job,
            best.match,
            { verified: trust.has(p.userId), updatedAt: p.updatedAt },
            now
          )
        : 0;
    const place =
      (opts.hasWords ? 0.45 * rel + 0.55 * fit : 0.25 * rel + 0.75 * fit) * 100 + bonus + lean;
    placed.push({ userId: p.userId, best, place, closeFit });
  }
  placed.sort(
    (a, b) => b.place - a.place || (position.get(a.userId) ?? 0) - (position.get(b.userId) ?? 0)
  );
  const placedIds = new Set(placed.map((s) => s.userId));
  return {
    // Filtered: only those kept; else every result, the unscored ones last
    order: filtering
      ? placed.map((s) => s.userId)
      : [...placed.map((s) => s.userId), ...ids.filter((id) => !placedIds.has(id))],
    matches: new Map(
      placed
        .filter((s) => s.best)
        .map((s) => [
          s.userId,
          {
            match: summarise(s.best!.match),
            job: { id: s.best!.row.id, title: s.best!.row.title },
            ...(s.closeFit ? { closeFit: s.closeFit } : {}),
          },
        ])
    ),
    filtered: filtering,
  };
}

/**
 * Candidates (by user id) in the order they fit one job, each with their
 * match: Find Candidates' "Best fit for <job>" (20 Nov 2026). `scores`: the
 * search's own scores by user id (its words, paid weights). `filters`: the
 * match tools the searcher's plan allows; `priorities`: the job's hiring
 * priorities, when the plan has them.
 */
export async function rankCandidatesForJob(
  jobId: string,
  userIds: string[],
  opts: {
    scores?: Map<string, number>;
    hasWords?: boolean;
    filters?: CandidateMatchFilters;
    priorities?: readonly HiringPriority[];
  } = {}
): Promise<{
  order: string[];
  matches: Map<string, MatchSummary>;
  closeFits: Map<string, { title: string; projected: number }>;
  job: { id: string; title: string };
  filtered: boolean;
} | null> {
  const row = await prisma.jobPost.findUnique({ where: { id: jobId }, select: JOB_MATCH_SELECT });
  if (!row) return null;
  const ranked = await rankCandidatesByFit([row], userIds, opts);
  return {
    order: ranked.order,
    matches: new Map([...ranked.matches].map(([id, m]) => [id, m.match])),
    closeFits: new Map(
      [...ranked.matches]
        .filter(([, m]) => m.closeFit)
        .map(([id, m]) => [id, m.closeFit as { title: string; projected: number }])
    ),
    job: { id: row.id, title: row.title },
    filtered: ranked.filtered,
  };
}

/**
 * Candidates (by user id) in the order they fit the employer's live jobs
 * (the best of its five newest each): Find Candidates' default best-match
 * order for a company hiring (20 Nov 2026). Null when it has no live job.
 * Only the lowest match applies across jobs (the other tools need one job).
 */
export async function rankCandidatesForEmployer(
  employerUserId: string,
  userIds: string[],
  opts: { scores?: Map<string, number>; hasWords?: boolean; minMatch?: number } = {}
): Promise<{
  order: string[];
  matches: Map<string, RankedCandidateMatch>;
  filtered: boolean;
} | null> {
  const { companyAccessWhere } = await import('../services/employer-context.service');
  const jobs = await prisma.jobPost.findMany({
    where: { status: 'OPEN', company: companyAccessWhere(employerUserId) },
    orderBy: { createdAt: 'desc' },
    take: 5,
    select: JOB_MATCH_SELECT,
  });
  if (!jobs.length) return null;
  return rankCandidatesByFit(jobs, userIds, {
    scores: opts.scores,
    hasWords: opts.hasWords,
    filters: opts.minMatch ? { minMatch: opts.minMatch } : undefined,
  });
}

/** A stored match score for an application (0–100), or null when it can't be scored. */
export async function applicationMatchScore(
  profileId: string,
  jobId: string
): Promise<number | null> {
  const match = await matchPair(profileId, jobId, 'employer').catch(() => null);
  return match ? match.score : null;
}

// ── Search pages (20 Nov 2026) ─────────────────────────────────────────

/** The most jobs or companies one ask may name. */
export const MATCH_BATCH = 60;
/** A company shows how it fits from this match up (a Good one). */
export const COMPANY_FIT_MIN = 55;
/** The open jobs of each company scored for its fit: its likeliest fits. */
const JOBS_PER_COMPANY = 6;

/**
 * A signed-in candidate's match on jobs a page lists, by job id: the public
 * jobs directory and a company's jobs tab are one page for everyone (kept in
 * a shared cache), so a candidate's badges come after it. Open jobs only;
 * null without a profile.
 */
export async function matchJobIds(
  userId: string,
  jobIds: string[]
): Promise<Map<string, MatchSummary> | null> {
  const candidate = await loadCandidate(userId);
  if (!candidate) return null;
  const ids = [...new Set(jobIds.filter(Boolean))].slice(0, MATCH_BATCH);
  const out = new Map<string, MatchSummary>();
  if (!ids.length) return out;
  const rows = await prisma.jobPost.findMany({
    where: { id: { in: ids }, status: 'OPEN' },
    select: JOB_MATCH_SELECT,
  });
  for (const row of rows) {
    out.set(row.id, summarise(scoreMatch(candidate.features, jobFeaturesFromRow(row)), 2, 1));
  }
  return out;
}

/** A search to offer a candidate (the job search's "Searches for you"). */
export interface SuggestedSearch {
  /** The words */
  q: string;
  /** Where, when somewhere */
  location?: string;
  /** Remote jobs */
  remote?: boolean;
  /** Why: a role they want or do, or a search of their own */
  kind: 'role' | 'recent';
}

/**
 * Searches to offer a candidate on the job search: the roles they want (or
 * do, when they name none) where they want to work, remote when they want
 * that, then their recent searches. Empty without a profile.
 */
export async function suggestedSearches(userId: string, limit = 6): Promise<SuggestedSearch[]> {
  const candidate = await loadCandidate(userId);
  if (!candidate) return [];
  const c = candidate.features;
  const signals = await loadSignals(candidate.row.userId, candidate.row.id).catch(() => NO_SIGNALS);
  const out: SuggestedSearch[] = [];
  const seen = new Set<string>();
  const add = (s: SuggestedSearch) => {
    const key = [s.q.toLowerCase(), (s.location ?? '').toLowerCase(), s.remote ? 1 : 0].join('|');
    if (!s.q || seen.has(key) || out.length >= limit) return;
    seen.add(key);
    out.push(s);
  };
  // The roles they want; else the one they do now; else their headline's
  const wanted = c.roles.filter((r) => r.desired);
  const current = c.roles.filter((r) => !r.desired && r.weight >= 0.95);
  const headline = c.roles.filter((r) => !r.desired && r.weight >= 0.85 && r.weight < 0.95);
  const roles = (wanted.length ? wanted : current.length ? current : headline)
    .map((r) => roleSearchText(r.text))
    .filter(Boolean)
    .filter((t, i, all) => all.findIndex((x) => x.toLowerCase() === t.toLowerCase()) === i)
    .slice(0, 3);
  const places = [...c.preferredPlaces, ...(c.currentPlace ? [c.currentPlace] : [])]
    .map((p) => p.city ?? p.state ?? p.label)
    .filter((p): p is string => Boolean(p?.trim()))
    .filter((p, i, all) => all.findIndex((x) => x.toLowerCase() === p.toLowerCase()) === i)
    .slice(0, 2);
  const remote = c.workModes.includes('REMOTE');
  for (const q of roles) {
    if (places[0]) add({ q, location: places[0], kind: 'role' });
    if (remote) add({ q, remote: true, kind: 'role' });
    if (!places[0] && !remote) add({ q, kind: 'role' });
  }
  if (roles[0] && places[1]) add({ q: roles[0], location: places[1], kind: 'role' });
  for (const s of signals.searched) add({ q: s.text, kind: 'recent' });
  return out;
}

/** How a company's open jobs fit a candidate. */
export interface CompanyFit {
  /** Its best job's match, 0–100 */
  score: number;
  label: MatchResult['label'];
  /** Its open jobs that fit them (RECOMMEND_MIN up), of those looked at */
  fitting: number;
  /** More may fit: only its likeliest few were looked at */
  more: boolean;
  /** The job that fits best */
  job: { id: string; slug: string | null; title: string };
}

interface CompanyJob {
  job: JobFeatures;
  slug: string | null;
}

/**
 * Each company's likeliest fits among its open jobs (by the candidate's
 * roles, skills and places), with how many it has open; null when the index
 * can't answer. A confidential job never counts: it hides its employer.
 */
async function companyJobDocs(
  c: CandidateFeatures,
  companyIds: string[],
  signals: CandidateSignals
): Promise<Map<string, { jobs: CompanyJob[]; open: number }> | null> {
  if (!(await isFeatureEnabled('enableElasticsearch'))) return null;
  try {
    const should = jobRecallShould(c, signals);
    const mustNot: any[] = [{ term: { isConfidential: true } }];
    if (signals.excluded.size) {
      mustNot.push({ ids: { values: [...signals.excluded].slice(0, 2000) } });
    }
    const result = await searchAs('Company fit').search({
      index: ELASTIC_INDICES.JOBS,
      size: 0,
      query: {
        bool: {
          filter: [
            { term: { status: 'OPEN' } },
            surfaceClause('recommendations'),
            { terms: { 'companyId.keyword': companyIds } },
          ],
          // Every open job counts; these only put the likeliest fits first
          ...(should.length ? { should } : {}),
          must_not: mustNot,
        },
      },
      aggs: {
        company: {
          terms: { field: 'companyId.keyword', size: companyIds.length },
          aggs: {
            likeliest: {
              top_hits: {
                size: JOBS_PER_COMPANY,
                _source: [...JOB_DOC_FIELDS, 'slug'],
                sort: ['_score', { postedAt: { order: 'desc', unmapped_type: 'date' } }],
              },
            },
          },
        },
      },
      track_total_hits: false,
    });
    const out = new Map<string, { jobs: CompanyJob[]; open: number }>();
    for (const bucket of (result as any).aggregations?.company?.buckets ?? []) {
      const jobs: CompanyJob[] = (bucket.likeliest?.hits?.hits ?? [])
        .filter((h: any) => typeof h._source?.id === 'string')
        .map((h: any) => ({
          job: jobFeaturesFromDoc(h._source),
          slug: typeof h._source.slug === 'string' ? h._source.slug : null,
        }));
      out.set(String(bucket.key), { jobs, open: Number(bucket.doc_count) || jobs.length });
    }
    return out;
  } catch (err) {
    logger.warn('Match engine: company fit search failed, reading the database', {
      err: err instanceof Error ? err.message : err,
    });
    return null;
  }
}

/** The database's open jobs of these companies (newest first), when the index can't answer. */
async function companyJobRows(
  companyIds: string[],
  exclude: Set<string>
): Promise<Map<string, { jobs: CompanyJob[]; open: number }>> {
  const rows = await prisma.jobPost.findMany({
    where: {
      companyId: { in: companyIds },
      status: 'OPEN',
      isConfidential: false,
      id: { notIn: [...exclude].slice(0, 2000) },
      AND: [await jobSurfaceWhere('recommendations')],
    },
    select: { ...JOB_MATCH_SELECT, slug: true },
    orderBy: { createdAt: 'desc' },
    take: 400,
  });
  const out = new Map<string, { jobs: CompanyJob[]; open: number }>();
  for (const row of rows) {
    const entry = out.get(row.companyId) ?? { jobs: [], open: 0 };
    entry.open++;
    if (entry.jobs.length < 20) entry.jobs.push({ job: jobFeaturesFromRow(row), slug: row.slug });
    out.set(row.companyId, entry);
  }
  return out;
}

/**
 * How each company's open jobs fit a candidate, by company id: its best
 * job's match and how many fit (the companies search's badges and its "Best
 * fit for you" order), with the companies they follow. Companies with no
 * open job, or that they keep away, are left out. Null without a profile.
 */
export async function companyFit(
  userId: string,
  companyIds: string[]
): Promise<{ fits: Map<string, CompanyFit>; followed: Set<string> } | null> {
  const candidate = await loadCandidate(userId);
  if (!candidate) return null;
  const c = candidate.features;
  const signals = await loadSignals(candidate.row.userId, candidate.row.id).catch(() => NO_SIGNALS);
  const ids = [...new Set(companyIds.filter(Boolean))].slice(0, MATCH_BATCH);
  const fits = new Map<string, CompanyFit>();
  if (!ids.length) return { fits, followed: signals.followedCompanies };
  const byCompany =
    (await companyJobDocs(c, ids, signals)) ?? (await companyJobRows(ids, signals.excluded));
  for (const [companyId, { jobs, open }] of byCompany) {
    if (!jobs.length) continue;
    if (c.blockedCompanies.length && blocksCompany(c.blockedCompanies, jobs[0].job.companyName)) {
      continue;
    }
    let best: { item: CompanyJob; match: MatchResult } | null = null;
    let fitting = 0;
    for (const item of jobs) {
      const match = scoreMatch(c, item.job);
      if (match.score >= RECOMMEND_MIN) fitting++;
      if (!best || match.score > best.match.score) best = { item, match };
    }
    if (!best) continue;
    fits.set(companyId, {
      score: best.match.score,
      label: best.match.label,
      fitting,
      more: fitting === jobs.length && open > jobs.length,
      job: { id: best.item.job.id, slug: best.item.slug, title: best.item.job.title },
    });
  }
  return { fits, followed: signals.followedCompanies };
}

/**
 * "Companies hiring for you": the companies whose open jobs fit a candidate
 * best, from their ordered recommendations (kept LIST_TTL), each with its
 * best job and how many of its jobs fit. Several fitting jobs lift a company
 * a little; companies they turned jobs down for twice are left out. Empty
 * without a profile.
 */
export async function companiesForCandidate(
  userId: string,
  limit = 12
): Promise<Array<{ companyId: string; fit: CompanyFit }>> {
  const ranked = await rankedJobList(userId, {});
  if (!ranked) return [];
  const { list, signals } = ranked;
  const byCompany = new Map<string, { best: Ranked; fitting: number; at: number }>();
  list.forEach((entry, at) => {
    if (!entry.c || entry.s < RECOMMEND_MIN || signals.excluded.has(entry.id)) return;
    if ((signals.refusedCompanies.get(entry.c) ?? 0) >= 2) return;
    const seen = byCompany.get(entry.c);
    if (!seen) byCompany.set(entry.c, { best: entry, fitting: 1, at });
    else {
      seen.fitting++;
      if (entry.r > seen.best.r) seen.best = entry;
    }
  });
  const lead = (v: { best: Ranked; fitting: number }) =>
    v.best.r + Math.min(8, 2 * (v.fitting - 1));
  const top = [...byCompany.entries()]
    .sort(([, a], [, b]) => lead(b) - lead(a) || a.at - b.at)
    .slice(0, limit);
  if (!top.length) return [];
  const jobs = await prisma.jobPost.findMany({
    where: { id: { in: top.map(([, v]) => v.best.id) }, status: 'OPEN' },
    select: { id: true, slug: true, title: true },
  });
  const byId = new Map(jobs.map((j) => [j.id, j]));
  return top.flatMap(([companyId, v]) => {
    const job = byId.get(v.best.id);
    if (!job) return [];
    return [
      {
        companyId,
        fit: {
          score: v.best.s,
          label: matchLabel(v.best.s),
          fitting: v.fitting,
          more: false,
          job: { id: job.id, slug: job.slug, title: job.title },
        },
      },
    ];
  });
}

/**
 * Companies a search found, in a candidate's best-fit order ("Best fit for
 * you" on the companies search): each placed by its place in the search
 * blended with how well its open jobs fit them, the fit leading more when no
 * words were typed; companies they follow a little ahead. Ties keep the
 * search's order. Null without a profile.
 */
export async function orderCompaniesByFit(
  userId: string,
  companyIds: string[],
  opts: { hasWords: boolean }
): Promise<{ order: string[]; fits: Map<string, CompanyFit> } | null> {
  const found = await companyFit(userId, companyIds);
  if (!found) return null;
  const ids = [...new Set(companyIds.filter(Boolean))];
  const placed = ids.map((id, at) => {
    const position = 1 - at / Math.max(1, ids.length);
    const fit = (found.fits.get(id)?.score ?? 0) / 100;
    const place =
      (opts.hasWords ? 0.45 * position + 0.55 * fit : 0.25 * position + 0.75 * fit) * 100 +
      (found.followed.has(id) ? 5 : 0);
    return { id, at, place };
  });
  placed.sort((a, b) => b.place - a.place || a.at - b.at);
  return { order: placed.map((p) => p.id), fits: found.fits };
}

// ── Candidate Premium (20 Nov 2026) ────────────────────────────────────

/** Candidate Premium's matching features (seed-plans.ts, migration 20261120120000). */
export const PREMIUM_MATCHING = {
  /** The match coach on a job's page */
  coach: 'feature.candidate_match_coach',
  /** Jobs one profile step from a good match */
  oneStep: 'feature.candidate_one_step_jobs',
  /** Skill gaps for their target role */
  skillGaps: 'feature.candidate_skill_gaps',
  /** Strong matches sent at once (matching.worker reads it by key) */
  alerts: 'feature.candidate_priority_alerts',
  /** Their priorities in every list */
  ranking: 'feature.candidate_smart_ranking',
  /** The job search's match filters */
  searchFilters: 'feature.candidate_search_filters',
  /** Where they stand among a job's applicants */
  standing: 'feature.candidate_applicant_standing',
} as const;

/** Whether a user holds one of them now (their entitlements, kept a minute). */
export async function holdsPremium(
  userId: string,
  feature: keyof typeof PREMIUM_MATCHING
): Promise<boolean> {
  try {
    const { getActiveEntitlementsForUser } = await import('../services/entitlement.service');
    const snapshot = await getActiveEntitlementsForUser(userId);
    return Boolean(snapshot.features[PREMIUM_MATCHING[feature]]);
  } catch {
    return false;
  }
}

/**
 * A candidate's priorities while they hold Premium's smart ranking; none
 * otherwise. The benefits they marked (D12, 28 Nov 2026) are one more.
 */
async function activePriorities(row: CandidateMatchRow): Promise<RankingPriority[]> {
  const saved = cleanPriorities(row.matchPriorities);
  const benefits = cleanPreferredBenefits(row.preferredBenefits).length > 0;
  if (!saved.length && !benefits) return [];
  if (!(await holdsPremium(row.userId, 'ranking'))) return [];
  return benefits ? [...saved, BENEFITS_PRIORITY] : saved;
}

/** Job statuses whose page a candidate may open (never a draft, or one awaiting review). */
export const VIEWABLE_JOB_STATUSES = ['OPEN', 'CLOSED', 'EXPIRED', 'PAUSED'] as const;

/** The jobs below a Good match read for "one step away", the best placed first. */
const ONE_STEP_POOL = 80;

interface OneStepEntry {
  id: string;
  s: number;
  step: CoachStep;
  /** The job's plan (paidTier): Premium and Standard jobs lead equal ones */
  t?: number;
}

/**
 * "One step away": open jobs a candidate fits a little (35–54%) that one
 * profile step, if it's true, lifts to ONE_STEP_TARGET or more, each with
 * that step; the highest they'd reach first. Read from their ordered
 * recommendations and kept as long. Null without a profile.
 */
export async function oneStepAwayJobs(
  userId: string,
  page: number,
  limit: number
): Promise<{
  items: Array<{ id: string; score: number; step: CoachStep }>;
  total: number;
} | null> {
  const ranked = await rankedJobList(userId, {});
  if (!ranked) return null;
  const { list, candidate, signals } = ranked;
  const near = list
    .filter((r) => r.s >= 35 && r.s < 55 && !signals.excluded.has(r.id))
    .slice(0, ONE_STEP_POOL);
  const key = `match:onestep:v1:${candidate.row.userId}:${hash({
    at: candidate.row.updatedAt.getTime(),
    ids: near.map((r) => r.id),
  })}`;
  let entries: OneStepEntry[] | null = null;
  try {
    const cached = await redis.get(key);
    if (cached) entries = JSON.parse(cached) as OneStepEntry[];
  } catch {
    // Made below
  }
  if (!entries) {
    const rows = near.length
      ? await prisma.jobPost.findMany({
          where: { id: { in: near.map((r) => r.id) }, status: 'OPEN' },
          select: JOB_MATCH_SELECT,
        })
      : [];
    const byId = new Map(rows.map((r) => [r.id, r]));
    entries = [];
    for (const r of near) {
      const row = byId.get(r.id);
      if (!row) continue;
      const job = jobFeaturesFromRow(row);
      const ex = explainMatch(candidate.features, job);
      const step = bestOneStep(candidate.features, job, ex);
      if (step) entries.push({ id: r.id, s: ex.result.score, step, t: job.paidTier });
    }
    entries.sort(
      (a, b) =>
        (b.step.projected ?? 0) - (a.step.projected ?? 0) ||
        b.step.gain - a.step.gain ||
        (b.t ?? 0) - (a.t ?? 0)
    );
    redis.set(key, JSON.stringify(entries), 'EX', LIST_TTL).catch(() => {});
  }
  const start = (page - 1) * limit;
  return {
    items: entries.slice(start, start + limit).map((e) => ({ id: e.id, score: e.s, step: e.step })),
    total: entries.length,
  };
}

/** What their target role's open jobs ask that they don't list. */
export interface SkillGapReport {
  /** The role read for, as search words (their wanted role, else their current one) */
  role: string | null;
  /** How many open jobs were read for it */
  jobs: number;
  /** Most asked first: the share of those jobs asking, and how many it would make a Good match */
  skills: Array<{ name: string; share: number; opens: number }>;
  /** Skills they have that those jobs ask most */
  strengths: string[];
}

/** How long a skill gap report is kept (seconds); a profile edit makes a new one. */
const SKILL_GAPS_TTL = 60 * 60;

/**
 * Skill gaps for a candidate's target role: across the open jobs for the
 * role they want (else their current role; else every job that fits them),
 * the skills asked most that they don't list, each with how many of those
 * jobs it would lift to a Good match, and the asked skills they have. Null
 * without a profile.
 */
export async function skillGapReport(userId: string): Promise<SkillGapReport | null> {
  return skillGapReportWith(userId, null);
}

/** A part of the open jobs a skill gap report reads (the career-stage features). */
export interface SkillGapScope {
  /** Names its cache entry ("entry-near", "next-level:SENIOR") */
  key: string;
  /** Search clauses the jobs must meet */
  filter: unknown[];
  mustNot?: unknown[];
}

/**
 * Skill gaps within a scope of the open jobs (STAGE-FEATURES FP1, EP2):
 * entry-level jobs near a fresher, or the next level's jobs for the
 * experienced. The same reading as skillGapReport; null without a profile,
 * or (scoped) when the index can't answer.
 */
export async function skillGapReportWith(
  userId: string,
  scope: SkillGapScope | null
): Promise<SkillGapReport | null> {
  const candidate = await loadCandidate(userId);
  if (!candidate) return null;
  const { row, features: c } = candidate;
  const key = scope
    ? `match:skillgaps:v1:${scope.key}:${row.userId}:${hash({ at: row.updatedAt.getTime(), scope })}`
    : `match:skillgaps:v1:${row.userId}:${hash({ at: row.updatedAt.getTime() })}`;
  try {
    const cached = await redis.get(key);
    if (cached) return JSON.parse(cached) as SkillGapReport;
  } catch {
    // Made below
  }
  const signals = await loadSignals(row.userId, row.id).catch(() => NO_SIGNALS);
  const target =
    c.roles.find((r) => r.desired) ?? c.roles.find((r) => r.weight >= 0.95) ?? c.roles[0] ?? null;
  const opts = {
    filters: {},
    surface: 'recommendations' as const,
    exclude: signals.excluded,
    size: POOL,
    signals,
    ...(scope ? { extra: scope.filter, extraMustNot: scope.mustNot ?? [] } : {}),
  };
  const docs = await gatherJobDocs(c, opts);
  // A scope is read from the index only: the database can't apply its clauses
  if (!docs && scope) return null;
  const pool = docs ?? (await gatherJobRows(c, opts));
  const scored = pool.map((job) => ({ job, match: scoreMatch(c, job) }));
  // The jobs for their target role; else jobs of any role of theirs; else every fit
  const targetWords = target ? roleWords(target.text) : null;
  let forRole = targetWords
    ? scored.filter(({ job }) => titleSimilarity(targetWords, roleWords(job.title)) >= 0.7)
    : [];
  if (forRole.length < 5) {
    forRole = scored.filter(
      ({ match }) => (match.dimensions.find((d) => d.key === 'role')?.score ?? 0) >= 0.8
    );
  }
  if (forRole.length < 5) forRole = scored.filter(({ match }) => match.score >= RECOMMEND_MIN);

  const missing = new Map<string, { name: string; jobs: number }>();
  const held = new Map<string, { name: string; jobs: number }>();
  for (const { job } of forRole) {
    for (const want of job.skills.length ? job.skills : job.niceSkills) {
      let credit = 0;
      for (const have of c.skills) {
        const base = skillCredit(want.key, have.key);
        if (base > 0) credit = Math.max(credit, base * (0.7 + 0.3 * have.strength));
      }
      const bucket = credit >= 0.65 ? held : missing;
      const had = bucket.get(want.key);
      if (had) had.jobs += 1;
      else bucket.set(want.key, { name: want.name, jobs: 1 });
    }
  }
  const n = forRole.length;
  const top = [...missing.entries()]
    .filter(([, v]) => v.jobs >= 2 && v.jobs / Math.max(1, n) >= 0.08)
    .sort((a, b) => b[1].jobs - a[1].jobs)
    .slice(0, 6);
  const skills = top.map(([skillKey, v]) => {
    // The jobs below Good that ask it, scored again with it listed
    let opens = 0;
    for (const { job, match } of forRole) {
      if (match.score >= 55) continue;
      const asked = job.skills.length ? job.skills : job.niceSkills;
      if (!asked.some((w) => w.key === skillKey)) continue;
      const withIt = {
        ...c,
        skills: [...c.skills, { key: skillKey, name: v.name, strength: 0.85 }],
      };
      if (scoreMatch(withIt, job).score >= 55) opens += 1;
    }
    return { name: v.name, share: Math.round((v.jobs / Math.max(1, n)) * 100), opens };
  });
  const report: SkillGapReport = {
    role: target ? roleSearchText(target.text) || target.text : null,
    jobs: n,
    skills,
    strengths: [...held.values()]
      .sort((a, b) => b.jobs - a.jobs)
      .slice(0, 5)
      .map((s) => s.name),
  };
  redis.set(key, JSON.stringify(report), 'EX', SKILL_GAPS_TTL).catch(() => {});
  return report;
}

/** A Premium candidate's match filters on the job search. */
export interface SearchMatchFilters {
  /** The lowest match to show */
  minMatch?: number;
  /** Only jobs they qualify for (coach.ts qualifies) */
  qualifyOnly?: boolean;
  /** Only jobs one profile step away */
  oneStep?: boolean;
}

export const hasMatchFilters = (f?: SearchMatchFilters | null): boolean =>
  Boolean(f && (f.minMatch || f.qualifyOnly || f.oneStep));

/**
 * A Premium candidate's search results kept by their match filters, each
 * with its match (and, for "one step away", the step): in their best-match
 * order when `byFit` (as rerankSearchHits orders), else as the search gave
 * them (newest, highest pay). Null without a profile.
 */
export async function filterSearchHits(
  userId: string,
  hits: Array<Record<string, unknown>>,
  opts: { hasWords: boolean; byFit: boolean; filters: SearchMatchFilters }
): Promise<{
  order: string[];
  badges: Map<string, MatchSummary>;
  steps: Map<string, CoachStep>;
} | null> {
  const candidate = await loadCandidate(userId);
  if (!candidate) return null;
  const [signals, priorities] = await Promise.all([
    loadSignals(candidate.row.userId, candidate.row.id).catch(() => NO_SIGNALS),
    activePriorities(candidate.row),
  ]);
  const { minMatch, qualifyOnly, oneStep } = opts.filters;
  const best = Math.max(0, ...hits.map((h) => Number(h._score) || 0)) || 1;
  const now = Date.now();
  const kept: Array<{
    id: string;
    at: number;
    place: number;
    match: MatchResult;
    step: CoachStep | null;
  }> = [];
  hits.forEach((hit, at) => {
    const id = typeof hit.id === 'string' ? hit.id : null;
    if (!id) return;
    const job = jobFeaturesFromDoc(hit);
    const ex = explainMatch(candidate.features, job);
    const score = ex.result.score;
    if (minMatch && score < minMatch) return;
    if (qualifyOnly && !qualifies(ex)) return;
    let step: CoachStep | null = null;
    if (oneStep) {
      // Below "one step" reach or already there: not one step away
      if (score < 35 || score >= ONE_STEP_TARGET) return;
      step = bestOneStep(candidate.features, job, ex);
      if (!step) return;
    }
    let place = -at;
    if (opts.byFit) {
      const words = (Number(hit._score) || 0) / best;
      const fit = score / 100;
      const paid = hit.isPremium === true ? 8 : hit.isFeatured === true ? 5 : 0;
      const lean = priorities.length
        ? 0.5 * priorityBoost(priorities, job, ex.result, candidate.features, now)
        : 0;
      place =
        (opts.hasWords ? 0.6 * words + 0.4 * fit : 0.3 * words + 0.7 * fit) * 100 +
        0.5 * rankBoost(job, signals, now) +
        lean +
        paid;
    }
    kept.push({ id, at, place, match: ex.result, step });
  });
  kept.sort((a, b) => b.place - a.place || a.at - b.at);
  return {
    order: kept.map((k) => k.id),
    badges: new Map(kept.map((k) => [k.id, summarise(k.match, 2, 1)])),
    steps: new Map(
      kept.filter((k) => k.step).map((k) => [k.id, k.step as CoachStep] as [string, CoachStep])
    ),
  };
}

/** Where an applicant's match sits among a job's applicants: a band, never a count. */
export type StandingBand = 'TOP_10' | 'TOP_25' | 'TOP_50' | 'LOWER_HALF';

export interface ApplicantStanding {
  band: StandingBand | null;
  /** Too few scored applicants yet to say */
  tooFew: boolean;
}

/** Fewer scored applicants than this, and no band is given. */
const STANDING_MIN = 5;

/**
 * "How you compare" (Candidate Premium): for jobs a candidate applied to
 * here, where their match sits among the job's applicants (withdrawn ones
 * left out), as a band (top 10%, 25%, half, lower half); by job id. Never a
 * count, of applicants or of anyone ahead (job-page-applicant-band rule).
 */
export async function applicantStandings(
  userId: string,
  jobIds: string[]
): Promise<Map<string, ApplicantStanding>> {
  const out = new Map<string, ApplicantStanding>();
  const ids = [...new Set(jobIds.filter(Boolean))].slice(0, MATCH_BATCH);
  if (!ids.length) return out;
  const profile = await prisma.candidateProfile.findUnique({
    where: { userId },
    select: { id: true },
  });
  if (!profile) return out;
  const mine = await prisma.jobApplication.findMany({
    where: { candidateId: profile.id, jobId: { in: ids }, status: { not: 'WITHDRAWN' } },
    select: { id: true, jobId: true, matchScore: true },
  });
  // Applications from before scores were kept: scored now, and saved
  for (const app of mine) {
    if (app.matchScore !== null) continue;
    const score = await applicationMatchScore(profile.id, app.jobId);
    if (score === null) continue;
    app.matchScore = score;
    await prisma.jobApplication
      .updateMany({
        where: { id: app.id, matchScore: null },
        data: { matchScore: score, appliedMatchScore: score },
      })
      .catch(() => {});
  }
  const scored = mine.filter((a) => a.matchScore !== null);
  if (!scored.length) return out;
  const pairs = Prisma.join(
    scored.map((a) => Prisma.sql`(${a.jobId}::text, ${a.matchScore}::float8)`)
  );
  const rows = await prisma.$queryRaw<Array<{ jobId: string; total: number; above: number }>>(
    Prisma.sql`
      SELECT m."jobId" AS "jobId",
             (COUNT(a."id") FILTER (WHERE a."matchScore" IS NOT NULL))::int AS "total",
             (COUNT(a."id") FILTER (WHERE a."matchScore" > m."score"))::int AS "above"
      FROM (VALUES ${pairs}) AS m("jobId", "score")
      JOIN "JobApplication" a ON a."jobId" = m."jobId" AND a."status" <> 'WITHDRAWN'
      GROUP BY m."jobId"`
  );
  for (const r of rows) {
    const total = Number(r.total) || 0;
    if (total < STANDING_MIN) {
      out.set(r.jobId, { band: null, tooFew: true });
      continue;
    }
    const ahead = (Number(r.above) || 0) / total;
    out.set(r.jobId, {
      band:
        ahead < 0.1 ? 'TOP_10' : ahead < 0.25 ? 'TOP_25' : ahead < 0.5 ? 'TOP_50' : 'LOWER_HALF',
      tooFew: false,
    });
  }
  return out;
}

/** Who a candidate is compared with (STAGE-FEATURES FP3, EP3). */
export type StandingPeers =
  | { kind: 'FRESHERS' }
  | { kind: 'YEARS'; min: number; max: number | null };

/**
 * Where an applicant's match sits among a job's applicants at their stage:
 * freshers among freshers (FP3), the experienced among applicants with
 * similar years (EP3). The same bands and minimum as applicantStandings, run
 * after it (which scores their own applications first). Never a count.
 */
export async function applicantStandingsAmong(
  userId: string,
  jobIds: string[],
  peers: StandingPeers
): Promise<Map<string, ApplicantStanding>> {
  const out = new Map<string, ApplicantStanding>();
  const ids = [...new Set(jobIds.filter(Boolean))].slice(0, MATCH_BATCH);
  if (!ids.length) return out;
  const profile = await prisma.candidateProfile.findUnique({
    where: { userId },
    select: { id: true },
  });
  if (!profile) return out;
  const mine = await prisma.jobApplication.findMany({
    where: {
      candidateId: profile.id,
      jobId: { in: ids },
      status: { not: 'WITHDRAWN' },
      matchScore: { not: null },
    },
    select: { jobId: true, matchScore: true },
  });
  if (!mine.length) return out;
  const pairs = Prisma.join(
    mine.map((a) => Prisma.sql`(${a.jobId}::text, ${a.matchScore}::float8)`)
  );
  // Years as the profile says them: months when given, else years
  const years = Prisma.sql`COALESCE(cp."totalExperienceMonths" / 12.0, cp."experienceYears", 0)`;
  const peer =
    peers.kind === 'FRESHERS'
      ? Prisma.sql`(cp."experienceLevel" = 'FRESHER' OR (cp."experienceLevel" IS NULL AND ${years} < 1))`
      : peers.max === null
        ? Prisma.sql`(${years} >= ${peers.min} AND (cp."experienceLevel" IS NULL OR cp."experienceLevel" <> 'FRESHER'))`
        : Prisma.sql`(${years} >= ${peers.min} AND ${years} < ${peers.max} AND (cp."experienceLevel" IS NULL OR cp."experienceLevel" <> 'FRESHER'))`;
  const rows = await prisma.$queryRaw<Array<{ jobId: string; total: number; above: number }>>(
    Prisma.sql`
      SELECT m."jobId" AS "jobId",
             (COUNT(a."id") FILTER (WHERE a."matchScore" IS NOT NULL))::int AS "total",
             (COUNT(a."id") FILTER (WHERE a."matchScore" > m."score"))::int AS "above"
      FROM (VALUES ${pairs}) AS m("jobId", "score")
      JOIN "JobApplication" a ON a."jobId" = m."jobId" AND a."status" <> 'WITHDRAWN'
      JOIN "CandidateProfile" cp ON cp."id" = a."candidateId"
      WHERE ${peer}
      GROUP BY m."jobId"`
  );
  for (const r of rows) {
    const total = Number(r.total) || 0;
    if (total < STANDING_MIN) {
      out.set(r.jobId, { band: null, tooFew: true });
      continue;
    }
    const ahead = (Number(r.above) || 0) / total;
    out.set(r.jobId, {
      band:
        ahead < 0.1 ? 'TOP_10' : ahead < 0.25 ? 'TOP_25' : ahead < 0.5 ? 'TOP_50' : 'LOWER_HALF',
      tooFew: false,
    });
  }
  // A job with no peers among its applicants at all: too few to say
  for (const a of mine) if (!out.has(a.jobId)) out.set(a.jobId, { band: null, tooFew: true });
  return out;
}

// ── The employer job plans (20 Nov 2026) ───────────────────────────────

/** The employer plans' matching features (seed-plans.ts, migration 20261120150000). */
export const EMPLOYER_MATCHING = {
  /** Each applicant checked against the job, with a verdict */
  breakdown: 'feature.applicant_breakdown',
  /** What limits a job and the changes that reach more people */
  coach: 'feature.job_coach',
  /** A job's hiring priorities in its lists */
  priorities: 'feature.hiring_priorities',
  /** People one change to the job from a good match */
  closeFits: 'feature.close_fits',
  /** Strong matches told at once (jobs/employer-match-alerts.ts) */
  alerts: 'feature.strong_match_alerts',
  /** How a job compares with similar ones (benchmark.ts) */
  benchmark: 'feature.job_benchmark',
  /** Saved CV searches' alerts with how many new people fit strongly */
  searchAlerts: 'feature.fit_search_alerts',
} as const;
export type EmployerMatchingFeature = keyof typeof EMPLOYER_MATCHING;

/**
 * What a job posted on a job plan carries for its whole life, whatever the
 * account holds later (its plan may end before the job does): a Standard
 * job (Top Listing Boost) the breakdown, the coach and hiring priorities; a
 * Premium one (Top Search Visibility) those, close fits, instant
 * strong-match alerts and the comparison.
 */
const JOB_TIER_FEATURES: Readonly<Record<1 | 2, readonly EmployerMatchingFeature[]>> = {
  1: ['breakdown', 'coach', 'priorities'],
  2: ['breakdown', 'coach', 'priorities', 'closeFits', 'alerts', 'benchmark'],
};

/** A job's plan as its flags say: 2 Premium, 1 Standard, 0 neither. */
export function jobTier(
  job?: { isPremium?: boolean | null; isFeatured?: boolean | null } | null
): 0 | 1 | 2 {
  return job?.isPremium ? 2 : job?.isFeatured ? 1 : 0;
}

/** Whether an account (a team member: its company's) holds one of them now (kept a minute). */
export async function employerHolds(
  userId: string,
  feature: EmployerMatchingFeature
): Promise<boolean> {
  try {
    const { getActiveEntitlementsForUser } = await import('../services/entitlement.service');
    const snapshot = await getActiveEntitlementsForUser(userId);
    return Boolean(snapshot.features[EMPLOYER_MATCHING[feature]]);
  } catch {
    return false;
  }
}

/**
 * Whether an employer may use one of them on a job: the job was posted on a
 * plan that has it, or the account holds it now. Without a job, the account.
 */
export async function employerMay(
  userId: string,
  feature: EmployerMatchingFeature,
  job?: { isPremium?: boolean | null; isFeatured?: boolean | null } | null
): Promise<boolean> {
  const tier = jobTier(job);
  if (tier !== 0 && JOB_TIER_FEATURES[tier].includes(feature)) return true;
  return employerHolds(userId, feature);
}

/** A job's hiring priorities while its employer may use them; none otherwise. */
export async function activeHiringPriorities(
  userId: string,
  job: {
    matchPriorities?: string[] | null;
    isPremium?: boolean | null;
    isFeatured?: boolean | null;
  }
): Promise<HiringPriority[]> {
  const saved = cleanHiringPriorities(job.matchPriorities);
  if (!saved.length) return [];
  return (await employerMay(userId, 'priorities', job)) ? saved : [];
}

/** How long a job's coach is kept (seconds); an edit to the job makes a new one. */
const JOB_COACH_TTL = 60 * 60;
/** A job being written changes as it's typed: kept briefly. */
const DRAFT_COACH_TTL = 10 * 60;

/**
 * The job coach and its close fits (employer-coach.ts) over the job's talent
 * pool: the people employers may find who are most like it, without anyone
 * who keeps the company away; with the pay similar live jobs at other
 * companies show (benchmark.ts). Kept an hour per version of the job (a
 * draft's for less), so the pool is read once however often the page opens.
 */
export async function jobCoachFor(
  job: JobFeatures,
  opts: { companyName: string | null; companyId: string | null; draft?: boolean }
): Promise<{ report: JobCoachReport; closeFits: CloseFit[] }> {
  // A draft's "posted" time is now: not part of what it asks
  const key = `match:jobcoach:v2:${opts.draft ? 'draft' : job.id}:${hash({
    job: { ...job, postedAt: null },
    co: opts.companyName,
  })}`;
  try {
    const cached = await redis.get(key);
    if (cached) return JSON.parse(cached) as { report: JobCoachReport; closeFits: CloseFit[] };
  } catch {
    // Made below
  }
  const [{ rows, capped }, jobPay] = await Promise.all([
    jobPoolRows(job, true),
    opts.companyId ? similarJobsPay(job, opts.companyId).catch(() => null) : Promise.resolve(null),
  ]);
  const people = rows
    .filter((r) => !blocksCompany(r.blockedCompanies ?? [], opts.companyName))
    .map(candidateFeatures);
  const analysed = analyseJobPool(job, people, { capped });
  const out = { ...analysed, report: { ...analysed.report, jobPay } };
  redis
    .set(key, JSON.stringify(out), 'EX', opts.draft ? DRAFT_COACH_TTL : JOB_COACH_TTL)
    .catch(() => {});
  return out;
}

/** One person (profile or user id) against one job, as the employer reads it; null without a profile. */
export async function breakdownFor(
  candidateIdOrUserId: string,
  jobRow: JobMatchRow
): Promise<{ breakdown: ApplicantBreakdown; row: CandidateMatchRow } | null> {
  const candidate = await loadCandidate(candidateIdOrUserId);
  if (!candidate) return null;
  return {
    breakdown: applicantBreakdown(candidate.features, jobFeaturesFromRow(jobRow)),
    row: candidate.row,
  };
}

/** The most applications one re-score reads (the newest). */
const RESCORE_MAX = 2000;

/**
 * A job's applications scored again (20 Nov 2026): an edit to what the job
 * asks changes how each applicant fits it, and the stored scores order the
 * applicant lists. Before, a score stayed as it was on the day they applied.
 * The score when they applied (appliedMatchScore) is never changed; one
 * missing beside an older score keeps that older score. Withdrawn ones keep
 * theirs; only changed scores are written. The number changed.
 */
export async function rescoreApplications(jobId: string): Promise<number> {
  const row = await prisma.jobPost.findUnique({ where: { id: jobId }, select: JOB_MATCH_SELECT });
  if (!row) return 0;
  const job = jobFeaturesFromRow(row);
  const apps = await prisma.jobApplication.findMany({
    where: { jobId, status: { not: 'WITHDRAWN' } },
    select: {
      id: true,
      matchScore: true,
      appliedMatchScore: true,
      candidate: { select: CANDIDATE_MATCH_SELECT },
    },
    orderBy: { appliedAt: 'desc' },
    take: RESCORE_MAX,
  });
  const changed: Array<{ id: string; data: Prisma.JobApplicationUpdateInput }> = [];
  for (const app of apps) {
    const score = scoreMatch(candidateFeatures(app.candidate), job, {
      perspective: 'employer',
    }).score;
    if (app.matchScore === null || Math.round(app.matchScore) !== score) {
      changed.push({
        id: app.id,
        data: {
          matchScore: score,
          // The first score is the one "when they applied": kept before it's replaced
          ...(app.appliedMatchScore === null && app.matchScore !== null
            ? { appliedMatchScore: app.matchScore }
            : {}),
        },
      });
    }
  }
  for (let i = 0; i < changed.length; i += 50) {
    await prisma.$transaction(
      changed
        .slice(i, i + 50)
        .map((c) => prisma.jobApplication.update({ where: { id: c.id }, data: c.data }))
    );
  }
  return changed.length;
}

/** The close fits the hiring priorities order at once (the best placed). */
const CLOSE_FITS_LEANED = 120;

/**
 * A job's close fits in the order its hiring priorities lean them: each
 * one's score once the change is made, plus what the priorities add (never a
 * score itself), a whole point at a time; then the higher reach, the better
 * match now. The first CLOSE_FITS_LEANED are ordered; any more follow as they
 * were. As they were without priorities.
 */
export async function leanCloseFits(
  jobRow: JobMatchRow,
  fits: CloseFit[],
  priorities: readonly HiringPriority[]
): Promise<CloseFit[]> {
  if (!priorities.length || fits.length < 2) return fits;
  const head = fits.slice(0, CLOSE_FITS_LEANED);
  const rows = await prisma.candidateProfile.findMany({
    where: { id: { in: head.map((f) => f.profileId) } },
    select: CANDIDATE_MATCH_SELECT,
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const job = jobFeaturesFromRow(jobRow);
  const trust = await trustOf(rows.map((r) => r.userId));
  const now = Date.now();
  const placed = head.map((fit, i) => {
    const row = byId.get(fit.profileId);
    if (!row) return { fit, place: fit.projected, i };
    const c = candidateFeatures(row);
    const match = scoreMatch(c, job, { perspective: 'employer' });
    const lean = hiringPriorityBoost(
      priorities,
      c,
      job,
      match,
      { verified: trust.has(row.userId), updatedAt: row.updatedAt },
      now
    );
    return { fit, place: fit.projected + lean, i };
  });
  placed.sort(
    (a, b) =>
      Math.round(b.place) - Math.round(a.place) ||
      b.fit.projected - a.fit.projected ||
      b.fit.score - a.fit.score ||
      a.i - b.i
  );
  return [...placed.map((p) => p.fit), ...fits.slice(CLOSE_FITS_LEANED)];
}

/** The most applications the hiring priorities order at once. */
export const PRIORITY_ORDER_MAX = 1000;

/**
 * A job's applications (ids) by best match leaning on its hiring priorities:
 * each one's stored match plus what the priorities add (never the score
 * itself), a whole point at a time; then the better match, Candidate
 * Premium's holders, the newest. Null past PRIORITY_ORDER_MAX applications
 * (the plain best-match order serves them).
 */
export async function applicantsByPriorities(
  jobRow: JobMatchRow,
  where: Prisma.JobApplicationWhereInput,
  priorities: readonly HiringPriority[]
): Promise<string[] | null> {
  const count = await prisma.jobApplication.count({ where });
  if (count > PRIORITY_ORDER_MAX) return null;
  const apps = await prisma.jobApplication.findMany({
    where,
    select: {
      id: true,
      matchScore: true,
      appliedAt: true,
      candidate: { select: CANDIDATE_MATCH_SELECT },
    },
  });
  const job = jobFeaturesFromRow(jobRow);
  const [trust, paid] = await Promise.all([
    trustOf(apps.map((a) => a.candidate.userId)),
    paidCandidateVisibility(),
  ]);
  const now = Date.now();
  const placed = apps.map((a) => {
    const c = candidateFeatures(a.candidate);
    const match = scoreMatch(c, job, { perspective: 'employer' });
    const score = a.matchScore ?? match.score;
    const lean = hiringPriorityBoost(
      priorities,
      c,
      job,
      match,
      { verified: trust.has(a.candidate.userId), updatedAt: a.candidate.updatedAt },
      now
    );
    return {
      id: a.id,
      score,
      place: score + lean,
      at: a.appliedAt.getTime(),
      paid: paid.top.has(a.candidate.userId) ? 1 : 0,
    };
  });
  placed.sort(
    (x, y) =>
      Math.round(y.place) - Math.round(x.place) ||
      y.score - x.score ||
      y.paid - x.paid ||
      y.at - x.at
  );
  return placed.map((p) => p.id);
}

/**
 * How many of these people (user ids) fit one of the employer's jobs
 * strongly (70%+): the given job, else the best of its five newest live
 * ones. Counts only (the saved CV searches' alerts, CV Pro and Enterprise);
 * anyone who keeps the company away isn't counted.
 */
export async function strongFitCount(
  employerUserId: string,
  userIds: string[],
  jobId?: string | null
): Promise<number> {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!ids.length) return 0;
  const { companyAccessWhere } = await import('../services/employer-context.service');
  const jobs = await prisma.jobPost.findMany({
    where: {
      company: companyAccessWhere(employerUserId),
      ...(jobId ? { id: jobId } : { status: 'OPEN' }),
    },
    orderBy: { createdAt: 'desc' },
    take: jobId ? 1 : 5,
    select: JOB_MATCH_SELECT,
  });
  if (!jobs.length) return 0;
  const companyName = jobs[0].company?.companyName ?? null;
  const features = jobs.map(jobFeaturesFromRow);
  const profiles = await prisma.candidateProfile.findMany({
    where: { userId: { in: ids } },
    select: CANDIDATE_MATCH_SELECT,
  });
  let strong = 0;
  for (const p of profiles) {
    if (blocksCompany(p.blockedCompanies ?? [], companyName)) continue;
    const c = candidateFeatures(p);
    if (features.some((job) => scoreMatch(c, job, { perspective: 'employer' }).score >= STRONG)) {
      strong += 1;
    }
  }
  return strong;
}

export { ONE_STEP_TARGET, QUALIFY_MIN };
