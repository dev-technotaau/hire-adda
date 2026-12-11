/**
 * The agent search (8 Dec 2026): one question, searched across the public job
 * board, the company directory, the community feed (while it's on), the job
 * landing pages and, since the evening of 8 Dec, every other kind of page the
 * sitemap lists (site-pages.ts: company and vendor listing pages, curated job
 * and company pages, vendors, the pages people searched, plans) and each
 * company's own job and review pages. The website's /.well-known/search
 * (frontend lib/agent, documented at /developers/agents) asks for it with an
 * AI agent's question, ranks what comes back with its own pages, and answers
 * in Markdown or JSON.
 *
 * It answers what a signed-out visitor may see, and less:
 * - Jobs as the public board lists them (OPEN, publicSearchable), sanitised
 *   like a guest's: no contacts, no pay the employer hid, no raw external
 *   apply link. External jobs only from sources that allow syndication (the
 *   RSS feeds' surface), and only jobs search engines may index.
 * - Companies with a public page, and their pages only as the sitemap lists them.
 * - Pages only as the sitemap lists them, so never one kept out of search engines.
 * - Community posts while the feed is on, never their contact details.
 * - Every text it passes on has its phone numbers and emails hidden.
 *
 * Each source is searched apart: one that fails is named in `unavailable`
 * and the others still answer. Nothing here is counted as a person's search.
 */
import { createHash } from 'node:crypto';
import logger from '../../config/logger';
import { redis } from '../../config/redis';
import { feedPage } from '../../community/feed';
import { feedQuery } from '../../community/feed-filters';
import { getSettings } from '../../community/settings';
import type { PublicPost } from '../../community/public-view';
import { htmlToPlainText } from '../../utils/rich-text';
import { SEARCH_TAGS, tagVersions } from '../cache-tags';
import { jobPageLandings, landingsAt, type JobLanding } from '../landing-catalogue.service';
import { companiesWithReviewPages, searchPublicCompanies } from '../public-companies.service';
import { searchPublicJobs, type PublicJobSearchInput } from '../public-jobs.service';
import { jobPlaceFields } from '../search.service';
import { questionKey, type AgentQuery, type AgentSource } from './query';
import {
  searchSitePages,
  searchVendors,
  type AgentPlan,
  type AgentSitePage,
  type AgentVendor,
} from './site-pages';
import { engineScores, masked, snippetOf, text } from './text';

export * from './query';
export { snippetOf } from './text';

/** Pay as the job states it. Null when the employer keeps it to themselves. */
export interface AgentPay {
  min: number | null;
  max: number | null;
  currency: string;
  period: 'year' | 'month' | 'hour';
}

export interface AgentJob {
  slug: string;
  title: string;
  /** Null for a confidential posting */
  company: string | null;
  location: string | null;
  /** How many other places the job is in */
  morePlaces: number;
  workMode: string | null;
  jobType: string | null;
  experience: { min: number | null; max: number | null } | null;
  pay: AgentPay | null;
  walkIn: { from: string | null; to: string | null } | null;
  postedAt: string | null;
  /** "via Greenhouse", "Company site": where an external job comes from */
  source: string | null;
  skills: string[];
  snippet: string;
  /** Its place in this source's own order, 0 to 1 */
  engine: number;
}

export interface AgentCompany {
  slug: string;
  name: string;
  tagline: string | null;
  industry: string | null;
  location: string | null;
  size: string | null;
  verified: boolean;
  rating: { average: number; reviews: number } | null;
  /** Whether its jobs page (/companies/{slug}/jobs) is listed: it has open jobs */
  jobsPage: boolean;
  /** Whether its reviews pages are listed (the sitemap's rule, companiesWithReviewPages) */
  reviewPages: boolean;
  engine: number;
}

export interface AgentPost {
  slug: string;
  title: string;
  excerpt: string;
  /** Null while the post keeps its company's name hidden */
  company: string | null;
  place: string | null;
  roles: Array<{ title: string; pay: string | null; experience: string | null; places: string[] }>;
  walkIn: { from: string | null; to: string | null } | null;
  publishedAt: string | null;
  engine: number;
}

/** A page in the job landing catalogue; a company's own job pages carry its slug and name */
export type AgentLanding = Pick<
  JobLanding,
  'path' | 'kind' | 'role' | 'city' | 'place' | 'years' | 'count' | 'company' | 'name'
>;

export type { AgentPlan, AgentSitePage, AgentVendor } from './site-pages';

export interface AgentSearchAnswer {
  query: Pick<AgentQuery, 'q' | 'words' | 'place' | 'limit' | 'sources'>;
  /** Whether the jobs were searched in `query.place` (false when that found none) */
  placeSearched: boolean;
  /** The words as the job search corrected them, when they found nothing as typed */
  corrected: string | null;
  jobs: AgentJob[];
  companies: AgentCompany[];
  /** The vendor directory's vendors (with the companies) */
  vendors: AgentVendor[];
  community: AgentPost[];
  landings: AgentLanding[];
  /** The rest of the site's pages, as the sitemap lists them (with the landings) */
  pages: AgentSitePage[];
  /** The plans (with the landings) */
  plans: AgentPlan[];
  /** Whether the community feed is on (its posts are searched only then) */
  communityOn: boolean;
  /** Sources that failed this time */
  unavailable: AgentSource[];
}

/** Most companies, posts and landing pages, whatever the limit */
const MAX_COMPANIES = 5;
const MAX_POSTS = 5;
const MAX_LANDINGS = 10;
/** The companies whose own job pages are looked up */
const MAX_COMPANY_PAGES = 3;

const isoOf = (value: unknown): string | null => {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (typeof value !== 'string' || value === '') return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
};

const positive = (value: unknown): number | null => {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
};

const PERIODS: Record<string, AgentPay['period']> = {
  ANNUAL: 'year',
  MONTHLY: 'month',
  HOURLY: 'hour',
};

/** A search hit as the public services hand it back (loosely typed rows): every field is read with care */
export type Row = Record<string, unknown>;

const rowOf = (value: unknown): Row | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : null;

function payOf(job: Row): AgentPay | null {
  if (job.salaryNotDisclosed === true || job.salaryDisclosed === false) return null;
  const min = positive(job.salaryMin);
  const max = positive(job.salaryMax);
  if (min === null && max === null) return null;
  const currency = text(job.currency)?.toUpperCase() ?? 'INR';
  return {
    min,
    max,
    currency: /^[A-Z]{3}$/.test(currency) ? currency : 'INR',
    period: PERIODS[String(job.salaryType)] ?? 'year',
  };
}

export function agentJobOf(job: Row, words: string, engine: number): AgentJob | null {
  const slug = text(job.slug);
  const title = text(job.title);
  if (!slug || !title) return null;
  const description = htmlToPlainText(
    [job.summary, job.description]
      .filter((part): part is string => typeof part === 'string')
      .join('\n\n')
  );
  const experienceKnown = job.experienceKnown !== false;
  const location = text(job.location);
  return {
    slug,
    title: masked(title),
    company: job.isConfidential ? null : text(rowOf(job.company)?.companyName ?? job.companyName),
    location: location ? masked(location) : null,
    morePlaces: Array.isArray(job.additionalLocations) ? job.additionalLocations.length : 0,
    workMode: text(job.workMode),
    jobType: job.jobTypeKnown === false ? null : text(job.type),
    experience:
      experienceKnown && (job.experienceMin != null || job.experienceMax != null)
        ? {
            min: typeof job.experienceMin === 'number' ? job.experienceMin : null,
            max: typeof job.experienceMax === 'number' ? job.experienceMax : null,
          }
        : null,
    pay: payOf(job),
    walkIn: job.isWalkIn
      ? { from: isoOf(job.walkInStartDate), to: isoOf(job.walkInEndDate) }
      : null,
    postedAt: isoOf(job.postedAt ?? job.publishedAt ?? job.createdAt),
    source: job.origin === 'EXTERNAL' ? text(job.sourceLabel ?? job.sourceName) : null,
    skills: (Array.isArray(job.skillsRequired) ? job.skillsRequired : [])
      .filter((s: unknown): s is string => typeof s === 'string' && s.trim() !== '')
      .slice(0, 8)
      .map((s: string) => masked(s)),
    snippet: snippetOf(description, words),
    engine,
  };
}

export function agentCompanyOf(company: Row, engine: number): AgentCompany | null {
  const slug = text(company.slug);
  const name = text(company.companyName);
  if (!slug || !name) return null;
  const place = [text(company.city), text(company.state)].filter(Boolean).join(', ');
  const reviews = typeof company.totalReviews === 'number' ? company.totalReviews : 0;
  const tagline = text(company.tagline);
  const headquarters = text(company.headquarters);
  return {
    slug,
    name: masked(name),
    tagline: tagline ? masked(tagline) : null,
    industry: text(company.industry),
    location: place || (headquarters ? masked(headquarters) : null),
    size: text(company.companySize),
    verified: company.isVerified === true,
    rating:
      reviews > 0 && typeof company.averageRating === 'number'
        ? { average: Math.round(company.averageRating * 10) / 10, reviews }
        : null,
    // searchCompanies looks both up: never claimed without checking
    jobsPage: false,
    reviewPages: false,
    engine,
  };
}

export function agentPostOf(post: PublicPost, engine: number): AgentPost | null {
  if (!post.slug || post.closed) return null;
  const req = post.requirement;
  return {
    slug: post.slug,
    title: masked(post.title),
    excerpt: snippetOf(post.excerpt, ''),
    company: req && !req.companyHidden ? text(req.company) : null,
    place: text(post.place),
    roles: (req?.roles ?? []).slice(0, 5).map((role) => ({
      title: masked(role.title),
      pay: text(role.pay) ? masked(role.pay) : null,
      experience: text(role.experience),
      places: role.places.slice(0, 5).map((p) => masked(p)),
    })),
    walkIn: req?.walkIn && !req.walkIn.over ? { from: req.walkIn.from, to: req.walkIn.to } : null,
    publishedAt: post.publishedAt,
    engine,
  };
}

async function searchJobs(
  query: AgentQuery
): Promise<{ jobs: AgentJob[]; corrected: string | null; placeSearched: boolean }> {
  const base: PublicJobSearchInput = {
    limit: query.limit,
    // Up to AGENT_LIMIT_MAX jobs, past a guest's 30 (11 Dec 2026), still sanitised as a guest's
    agentSearch: true,
    // External jobs only where their source allows syndication
    surface: 'rssFeeds',
    indexableOnly: true,
    authenticated: false,
    serverRender: false,
    track: false,
    correct: true,
    nameCompanies: true,
  };
  let result = await searchPublicJobs({
    ...base,
    query: query.words,
    ...(query.place ? { location: query.place } : {}),
  });
  let placeSearched = query.place !== null;
  if (placeSearched && (result.items as unknown[]).length === 0) {
    // Nothing in that place: the question's words as they were typed
    result = await searchPublicJobs({ ...base, query: query.q });
    placeSearched = false;
  }
  const items = result.items as Row[];
  const engines = engineScores(items);
  const jobs = items
    .map((job, i) => agentJobOf(job, query.words, engines[i]))
    .filter((job): job is AgentJob => job !== null);
  const search = (result as { search?: { correctedQuery?: string } }).search;
  return { jobs, corrected: text(search?.correctedQuery), placeSearched };
}

async function searchCompanies(query: AgentQuery): Promise<AgentCompany[]> {
  const result = await searchPublicCompanies({
    query: query.words,
    limit: MAX_COMPANIES,
    correct: false,
    track: false,
    authenticated: false,
    serverRender: false,
  });
  const items = result.items as Row[];
  const engines = engineScores(items);
  const companies = items
    .map((company, i) => agentCompanyOf(company, engines[i]))
    .filter((company): company is AgentCompany => company !== null);
  // Each one's pages, as the sitemap lists them: its jobs page while the
  // catalogue lists it, its reviews pages by the sitemap's rule. A lookup that
  // fails offers neither, rather than a page that may not be listed.
  const jobsPath = (slug: string) => `/companies/${slug}/jobs`;
  const [listed, reviewed] = await Promise.all([
    landingsAt(companies.map((c) => jobsPath(c.slug))).catch((err: unknown) => {
      failed('companies', err);
      return [];
    }),
    companiesWithReviewPages(companies.map((c) => c.slug)).catch((err: unknown) => {
      failed('companies', err);
      return new Set<string>();
    }),
  ]);
  const jobsPages = new Set(listed.map((l) => l.path));
  return companies.map((c) => ({
    ...c,
    jobsPage: jobsPages.has(jobsPath(c.slug)),
    reviewPages: reviewed.has(c.slug),
  }));
}

async function searchCommunity(query: AgentQuery): Promise<{ on: boolean; posts: AgentPost[] }> {
  const settings = await getSettings();
  if (!settings.page.on) return { on: false, posts: [] };
  const page = await feedPage(
    feedQuery.parse({
      q: query.words,
      ...(query.place ? { place: query.place } : {}),
      size: '10',
    })
  );
  const found = page.posts.slice(0, MAX_POSTS);
  const engines = engineScores(found.map(() => ({})));
  return {
    on: true,
    posts: found
      .map((post, i) => agentPostOf(post, engines[i]))
      .filter((post): post is AgentPost => post !== null),
  };
}

/**
 * The catalogue's pages for the question: its place's, its roles' there and
 * across India, the curated job pages' roles in the place, and the own job
 * pages of the companies the question found (each one's, in the place, by
 * role). Only pages the catalogue lists, so each lists jobs and is in the sitemap.
 */
async function searchLandings(
  query: AgentQuery,
  companies: AgentCompany[],
  curatedRoles: string[]
): Promise<AgentLanding[]> {
  const fields = jobPlaceFields(query.place, []);
  const [found, ...owned] = await Promise.all([
    jobPageLandings({ title: query.words, places: fields, home: fields, curatedRoles }),
    ...companies
      .slice(0, MAX_COMPANY_PAGES)
      .map((c) =>
        jobPageLandings({ title: query.words, places: fields, home: fields, company: c.slug })
      ),
  ]);
  const names = new Map(companies.map((c) => [c.slug, c.name]));
  const out: AgentLanding[] = [];
  const seen = new Set<string>();
  // A company's pages only from its own lookup: for a company the question found
  const general = [found.home, ...found.roles, ...found.places, ...found.curatedPlaces].filter(
    (landing) => landing?.kind !== 'company'
  );
  for (const landing of [...general, ...owned.flatMap((o) => o.company)]) {
    if (!landing || seen.has(landing.path)) continue;
    seen.add(landing.path);
    const { path, kind, role, city, place, years, count, company } = landing;
    const name = company ? (names.get(company) ?? landing.name) : undefined;
    out.push({
      path,
      kind,
      role,
      city,
      place,
      years,
      count,
      ...(company ? { company, ...(name ? { name: masked(name) } : {}) } : {}),
    });
    if (out.length >= MAX_LANDINGS) break;
  }
  return out;
}

/** What the kept sources answered (jobs, companies and vendors, the site's pages). */
type KeptPart = Pick<
  AgentSearchAnswer,
  | 'placeSearched'
  | 'corrected'
  | 'jobs'
  | 'companies'
  | 'vendors'
  | 'landings'
  | 'pages'
  | 'plans'
  | 'unavailable'
>;

function failed(source: AgentSource, reason: unknown): void {
  logger.warn(
    `agent-search: ${source} failed (${reason instanceof Error ? reason.message : String(reason)})`
  );
}

async function searchKept(query: AgentQuery): Promise<KeptPart> {
  const wants = (source: AgentSource) => query.sources.includes(source);
  // The companies the question finds: offered themselves, and their own job
  // pages offered with the landing pages, so searched for either
  const companyHits =
    wants('companies') || wants('landings') ? searchCompanies(query) : Promise.resolve([]);
  const sitePages = wants('landings') ? searchSitePages(query) : Promise.resolve(null);
  const [jobs, companies, vendors, landings, site] = await Promise.allSettled([
    wants('jobs') ? searchJobs(query) : Promise.resolve(null),
    wants('companies') ? companyHits : Promise.resolve(null),
    wants('companies') ? searchVendors(query) : Promise.resolve(null),
    wants('landings')
      ? Promise.all([companyHits.catch(() => [] as AgentCompany[]), sitePages]).then(
          ([hits, pages]) => searchLandings(query, hits, pages?.curatedRoles ?? [])
        )
      : Promise.resolve(null),
    sitePages,
  ]);
  const unavailable: AgentSource[] = [];
  const settled = <T>(source: AgentSource, result: PromiseSettledResult<T>): T | null => {
    if (result.status === 'fulfilled') return result.value;
    if (!unavailable.includes(source)) unavailable.push(source);
    failed(source, result.reason);
    return null;
  };
  const jobAnswer = settled('jobs', jobs);
  const companyAnswer = settled('companies', companies);
  const vendorAnswer = settled('companies', vendors);
  const landingAnswer = settled('landings', landings);
  const siteAnswer = settled('landings', site);
  // A page list that couldn't be read leaves the answer short: said so, and not kept
  if (siteAnswer?.failed && !unavailable.includes('landings')) unavailable.push('landings');
  return {
    placeSearched: jobAnswer?.placeSearched ?? false,
    corrected: jobAnswer?.corrected ?? null,
    jobs: jobAnswer?.jobs ?? [],
    companies: companyAnswer ?? [],
    vendors: vendorAnswer ?? [],
    landings: landingAnswer ?? [],
    pages: siteAnswer?.pages ?? [],
    plans: siteAnswer?.plans ?? [],
    unavailable,
  };
}

/** How long the kept sources' answer to a question is kept, while no job or company changes */
const CACHE_SECONDS = 120;

/**
 * The kept sources' answer, from Redis when the same question was asked in
 * the last CACHE_SECONDS and no job or company has changed since (the search
 * cache tags). Only a whole answer is kept: one with a failed source is
 * asked again next time.
 */
async function keptAnswer(query: AgentQuery): Promise<KeptPart & { cached: boolean }> {
  const versions = await tagVersions([SEARCH_TAGS.jobs, SEARCH_TAGS.employers]);
  const key =
    versions === null
      ? null
      : // v2 (8 Dec 2026): the answer gained vendors, the site's pages and plans
        `cache:agent-search:v2:${createHash('sha256').update(questionKey(query)).digest('hex')}:${versions}`;
  if (key) {
    try {
      const hit = await redis.get(key);
      if (hit) return { ...(JSON.parse(hit) as KeptPart), cached: true };
    } catch (err) {
      logger.warn(`agent-search: cache read failed (${(err as Error).message})`);
    }
  }
  const part = await searchKept(query);
  if (key && part.unavailable.length === 0) {
    redis
      .set(key, JSON.stringify(part), 'EX', CACHE_SECONDS)
      .catch((err: Error) => logger.warn(`agent-search: cache write failed (${err.message})`));
  }
  return { ...part, cached: false };
}

/**
 * Search every source the question asks for. Community posts are read afresh
 * every time (the feed's own rule: a post that has just been hidden is in no
 * answer); the rest may come from the cache.
 */
export async function agentSearch(
  query: AgentQuery
): Promise<AgentSearchAnswer & { cached: boolean }> {
  // "sources=none" (query.ts readSources): the question was only to be counted
  // against the agent's limit, which the route has done. Nothing is searched or cached.
  if (query.sources.length === 0) {
    return {
      query: {
        q: query.q,
        words: query.words,
        place: query.place,
        limit: query.limit,
        sources: [],
      },
      placeSearched: false,
      corrected: null,
      jobs: [],
      companies: [],
      vendors: [],
      community: [],
      landings: [],
      pages: [],
      plans: [],
      communityOn: false,
      unavailable: [],
      cached: false,
    };
  }
  const [kept, community] = await Promise.all([
    keptAnswer(query),
    query.sources.includes('community')
      ? searchCommunity(query).catch((err: unknown) => {
          failed('community', err);
          return null;
        })
      : Promise.resolve({ on: false, posts: [] as AgentPost[] }),
  ]);
  return {
    query: {
      q: query.q,
      words: query.words,
      place: query.place,
      limit: query.limit,
      sources: query.sources,
    },
    placeSearched: kept.placeSearched,
    corrected: kept.corrected,
    jobs: kept.jobs,
    companies: kept.companies,
    vendors: kept.vendors,
    community: community?.posts ?? [],
    landings: kept.landings,
    pages: kept.pages,
    plans: kept.plans,
    communityOn: community?.on ?? false,
    unavailable: community === null ? [...kept.unavailable, 'community'] : kept.unavailable,
    cached: kept.cached,
  };
}
