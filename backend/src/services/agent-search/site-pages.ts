/**
 * The rest of the site for an agent's question (8 Dec 2026): every kind of
 * page the sitemap lists beyond the jobs, the company profiles, the community
 * posts and the job landing catalogue (index.ts):
 *
 * - the company listing pages: by place, by industry, an industry in a place,
 *   and the curated company pages (categories, collections), alone and in a
 *   place, from listCompanyLandings, which the sitemap's company file reads;
 * - the curated job pages: categories, departments, qualifications,
 *   collections, the demand pages (remote, part time, internship…) and the
 *   place pages, the eight types the sitemap's curated file reads;
 * - the vendor directory's place pages, and its vendors;
 * - the pages people searched (the sitemap's popular file), and
 * - the plans (/pricing/{slug}).
 *
 * Each comes from the list the sitemap reads, under the same rules, so only a
 * page the sitemap lists is offered: a curated page that credits another page
 * is left out, and each page's count is what the sitemap's thin-page rule reads
 * (the website applies it, frontend lib/landing-index.ts). Company and vendor
 * pages and plans are offered when the question asks for them ("IT companies
 * in Pune", "recruitment agencies in Delhi", "employer plan price") or names
 * one outright; the website ranks whatever comes back. Addresses are the
 * website's to make, from the names given here, as its sitemap makes them
 * (frontend lib/site-pages.ts).
 *
 * The lists are kept in memory for 10 minutes per pod, a stale copy answering
 * while a fresh one is read.
 */
import { CuratedType } from '@prisma/client';
import logger from '../../config/logger';
import { htmlToPlainText } from '../../utils/rich-text';
import { listAllByTypes } from '../curated.service';
import { companyFacts, companyIdsForPreset } from '../curated-companies';
import { landingsAt } from '../landing-catalogue.service';
import { listPublicPlans } from '../plan.service';
import { listCompanyLandings } from '../public-stats.service';
import { countPublicJobsMatching } from '../public-jobs.service';
import { listPopularPagesByOffset } from '../search-history.service';
import {
  countPublicVendorsForSitemap,
  listPublicVendors,
  listVendorLandings,
} from '../vendor.service';
import type { AgentQuery } from './query';
import { engineScores, masked, snippetOf, text } from './text';

/** A page for the website to address as its sitemap does */
export type AgentSitePage =
  /** /companies/in/{place} */
  | { kind: 'companies-in'; place: string; count: number }
  /** /companies/industry/{industry} */
  | { kind: 'companies-industry'; industry: string; count: number }
  /** /companies/industry/{industry}/in/{place} */
  | { kind: 'companies-industry-in'; industry: string; place: string; count: number }
  /** A curated job or company page; `total` is what its count is compared with */
  | {
      kind: 'curated';
      slug: string;
      type: string;
      title: string;
      count: number | null;
      total: number | null;
    }
  /** A curated company page in a place */
  | { kind: 'curated-in'; slug: string; type: string; place: string; count: number }
  /** /vendors/in/{place} */
  | { kind: 'vendors-in'; place: string; count: number }
  /** A page people searched; `count` is null when the catalogue doesn't hold it */
  | { kind: 'popular'; path: string; count: number | null; total: number | null };

export interface AgentVendor {
  slug: string;
  name: string;
  summary: string;
  services: string[];
  industries: string[];
  places: string[];
  verified: boolean;
  years: number | null;
  team: string | null;
  rating: { average: number; reviews: number } | null;
  engine: number;
}

export interface AgentPlan {
  slug: string;
  name: string;
  summary: string | null;
  /** The catalogue's category: CANDIDATE_PREMIUM, EMPLOYER_JOB_POST, … */
  category: string;
  /**
   * Null for a plan priced on request. `days` is the plan's validity: how long
   * a one-time plan lasts, or how often a CUSTOM cycle renews (Vendor
   * Connect: every 15 days). Without it agents read Vendor Connect's cycle as
   * "As agreed" (until 9 Dec 2026).
   */
  price: { amount: number; currency: string; cycle: string; days: number | null } | null;
  /** Its longer options, each with its own price (Candidate Premium: 3 months) */
  longerOptions: Array<{ months: number; days: number; amount: number }>;
  trialDays: number;
}

export interface AgentSitePages {
  pages: AgentSitePage[];
  plans: AgentPlan[];
  /** The matched curated job pages' roles, for the catalogue's role-in-place pages */
  curatedRoles: string[];
  /** A list that couldn't be read this time */
  failed: boolean;
}

// ── The lists, kept ──────────────────────────────────────────────────

const LIST_TTL_MS = 10 * 60 * 1000;

/** A list read at most once per LIST_TTL_MS per pod; a stale copy answers while a fresh one is read */
function keptList<T>(name: string, read: () => Promise<T>): () => Promise<T> {
  let held: { at: number; data: T } | null = null;
  let reading: Promise<T> | null = null;
  const refresh = (): Promise<T> => {
    reading ??= read()
      .then((data) => {
        held = { at: Date.now(), data };
        return data;
      })
      .finally(() => {
        reading = null;
      });
    return reading;
  };
  return async () => {
    if (held && Date.now() - held.at < LIST_TTL_MS) return held.data;
    if (held) {
      refresh().catch((err: Error) =>
        logger.warn(`agent-search: ${name} not refreshed (${err.message})`)
      );
      return held.data;
    }
    return refresh();
  };
}

/** The curated types the sitemap lists (the menu's six, and collections and departments) */
const CURATED_TYPES: CuratedType[] = [
  CuratedType.JOB_CATEGORY,
  CuratedType.JOB_DEMAND,
  CuratedType.JOB_LOCATION,
  CuratedType.JOB_QUALIFICATION,
  CuratedType.COMPANY_CATEGORY,
  CuratedType.COMPANY_COLLECTION,
  CuratedType.JOB_COLLECTION,
  CuratedType.JOB_DEPARTMENT,
];

interface CuratedRow {
  slug: string;
  type: string;
  title: string;
  /** The words it's found by: its label and its heading */
  words: string[];
  filterPreset: unknown;
}

const companyLandingList = keptList('company landings', async () => {
  const data = await listCompanyLandings();
  return {
    ...data,
    places: [...data.cities, ...data.regions],
    industryAt: new Map(data.industryPlaces.map((p) => [`${p.industry}\u0000${p.place}`, p.count])),
    listingAt: new Map(data.listingPlaces.map((p) => [`${p.slug}\u0000${p.place}`, p.count])),
  };
});

const curatedList = keptList('curated pages', async (): Promise<CuratedRow[]> => {
  const rows = await listAllByTypes(CURATED_TYPES);
  return rows
    .filter((row) => !(row.filterPreset as { canonical?: unknown } | null)?.canonical)
    .map((row) => ({
      slug: row.slug,
      type: row.type,
      title: row.heroH1 || row.label,
      words: plainWords(`${row.label} ${row.heroH1 ?? ''}`),
      filterPreset: row.filterPreset,
    }));
});

const vendorPlaceList = keptList('vendor places', () => listVendorLandings());
const vendorCount = keptList('vendor count', () => countPublicVendorsForSitemap());
const popularList = keptList('popular pages', async () =>
  (await listPopularPagesByOffset({ offset: 0, limit: 5000 }))
    .map((page) => page.path)
    .filter((path) => /^\/jobs\/[a-z0-9-]+$/.test(path))
);
const planList = keptList('plans', () => listPublicPlans());
const jobsTotal = keptList('jobs total', () =>
  countPublicJobsMatching({ surface: 'landingCounts' })
);
const companiesTotal = keptList('companies total', async () => (await companyFacts()).length);

/** The counts the sitemap's thin-page rule reads for a curated page, kept as the lists are */
const curatedCounts = new Map<string, { at: number; count: number | null }>();

async function curatedCount(row: CuratedRow): Promise<number | null> {
  const kept = curatedCounts.get(row.slug);
  if (kept && Date.now() - kept.at < LIST_TTL_MS) return kept.count;
  // As GET /public/curated/counts counts them (controllers/curated.controller.ts)
  const count = await (
    row.type.startsWith('COMPANY_')
      ? companyIdsForPreset(row.filterPreset).then((ids) => ids.length)
      : countPublicJobsMatching({ curated: row.slug, surface: 'landingCounts' })
  ).catch(() => null);
  if (curatedCounts.size > 2000) curatedCounts.clear();
  curatedCounts.set(row.slug, { at: Date.now(), count });
  return count;
}

// ── Reading the question ─────────────────────────────────────────────

/** A text's words: lower case, accents dropped, split at anything not a letter or digit */
export function plainWords(textValue: string): string[] {
  return textValue
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

const JOB_WORDS = [
  'job',
  'jobs',
  'vacancy',
  'vacancies',
  'opening',
  'openings',
  'hiring',
  'hire',
  'career',
  'careers',
  'work',
  'role',
  'roles',
  'position',
  'positions',
  'opportunity',
  'opportunities',
];
const COMPANY_WORDS = [
  'company',
  'companies',
  'employer',
  'employers',
  'firm',
  'firms',
  'organisation',
  'organisations',
  'organization',
  'organizations',
  'business',
  'businesses',
  'startup',
  'startups',
  'mnc',
  'mncs',
  'corporate',
  'corporates',
  'industry',
  'industries',
];
const VENDOR_WORDS = [
  'vendor',
  'vendors',
  'agency',
  'agencies',
  'consultancy',
  'consultancies',
  'consultant',
  'consultants',
  'staffing',
  'recruitment',
  'recruiter',
  'recruiters',
  'placement',
  'placements',
  'manpower',
  'outsourcing',
  'headhunter',
  'headhunters',
  'rpo',
];
const PLAN_WORDS = [
  'plan',
  'plans',
  'pricing',
  'price',
  'prices',
  'cost',
  'costs',
  'fee',
  'fees',
  'subscription',
  'subscriptions',
  'package',
  'packages',
  'membership',
  'credits',
  'upgrade',
];
const GLUE = [
  'in',
  'near',
  'at',
  'around',
  'for',
  'of',
  'the',
  'a',
  'an',
  'and',
  'or',
  'with',
  'to',
  'from',
  'on',
  'by',
  'best',
  'top',
  'list',
  'all',
  'find',
  'show',
  'me',
  'my',
  'i',
  'want',
  'need',
  'looking',
  'search',
  'page',
  'pages',
  'india',
  'indian',
  'new',
  'latest',
  'good',
  'which',
  'what',
  'how',
  'much',
  'is',
  'are',
  'do',
  'does',
  'can',
  'who',
  'where',
  'there',
  'any',
  'some',
];

/**
 * A word as it's compared, its plural ending dropped: "startups" is
 * "startup", "agencies" "agency", "businesses" "business". "Business",
 * "analysis" and "status" stay as they are.
 */
export function stem(word: string): string {
  if (word.length <= 3) return word;
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith('sses')) return word.slice(0, -2);
  if (/(?:ch|sh|x)es$/.test(word)) return word.slice(0, -2);
  if (word.endsWith('s') && !/(?:ss|us|is)$/.test(word)) return word.slice(0, -1);
  return word;
}

const stems = (list: readonly string[]) => new Set(list.map(stem));

/**
 * Words that say what kind of page is meant, never which one, by the kind of
 * name: a company page's name may be its kind ("Startups", "Staffing and
 * Recruiting"), so only the job and glue words are dropped from it; a job
 * page's and a searched page's, every kind of word.
 */
export const GENERIC = {
  companyName: stems([...GLUE, ...JOB_WORDS, 'company', 'companies']),
  jobName: stems([...GLUE, ...JOB_WORDS, ...COMPANY_WORDS, ...VENDOR_WORDS, ...PLAN_WORDS]),
  /** A vendor is looked up by its own name: "ABC" in "ABC staffing agency" */
  vendorName: stems([...GLUE, ...JOB_WORDS, ...COMPANY_WORDS, ...VENDOR_WORDS]),
} as const;

type Generic = ReadonlySet<string>;

const naming = (words: readonly string[], generic: Generic): string[] =>
  words.map(stem).filter((w) => !generic.has(w));

export interface Question {
  /** Every word of the question, its place's too, as compared */
  asked: Set<string>;
  /** The words before the place, as compared */
  words: string[];
  place: string | null;
  wantsCompanies: boolean;
  wantsVendors: boolean;
  wantsPlans: boolean;
}

export function readQuestion(query: Pick<AgentQuery, 'words' | 'place'>): Question {
  const words = plainWords(query.words);
  const placeWords = query.place ? plainWords(query.place) : [];
  const has = (list: readonly string[]) => words.some((w) => list.includes(w));
  return {
    asked: new Set([...words, ...placeWords].map(stem)),
    words: words.map(stem),
    place: query.place,
    wantsCompanies: has(COMPANY_WORDS),
    wantsVendors: has(VENDOR_WORDS),
    wantsPlans: has(PLAN_WORDS),
  };
}

/**
 * How well a name fits the question: 1 when the question holds every word
 * that names it, 0.5 when the name holds every naming word of the question,
 * 0 otherwise. `generic` is what doesn't name anything (GENERIC).
 */
export function nameFit(words: readonly string[], question: Question, generic: Generic): number {
  const own = naming(words, generic);
  if (own.length === 0) return 0;
  if (own.every((w) => question.asked.has(w))) return 1;
  const mine = new Set(own);
  const named = naming(question.words, generic);
  return named.length > 0 && named.every((w) => mine.has(w)) ? 0.5 : 0;
}

/** How well a place's name fits the place asked: the same name 1, the name first 0.8, held 0.5 */
export function placeFit(name: string, place: string): number {
  const have = plainWords(name);
  const want = plainWords(place);
  if (want.length === 0 || have.length === 0) return 0;
  if (have.join(' ') === want.join(' ')) return 1;
  if (want.every((w, i) => have[i] === w)) return 0.8;
  return want.every((w) => have.includes(w)) ? 0.5 : 0;
}

/** The best fits, the most specific first, then the biggest */
function best<T extends { fit: number; count: number }>(items: T[], most: number): T[] {
  return items
    .filter((item) => item.fit > 0)
    .sort((a, b) => b.fit - a.fit || b.count - a.count)
    .slice(0, most);
}

// ── The pages ────────────────────────────────────────────────────────

const MOST_PLACES = 2;
const MOST_INDUSTRIES = 3;
const MOST_CURATED = 4;
const MOST_POPULAR = 3;
const MOST_PLANS = 12;
const MOST_VENDORS = 5;

async function companyPages(question: Question): Promise<AgentSitePage[]> {
  const lists = await companyLandingList();
  const out: AgentSitePage[] = [];
  const places = question.place
    ? best(
        lists.places.map((p) => ({ ...p, fit: placeFit(p.name, question.place as string) })),
        MOST_PLACES
      )
    : [];
  if (question.wantsCompanies) {
    for (const p of places) out.push({ kind: 'companies-in', place: p.name, count: p.count });
  }
  const industries = best(
    lists.industries
      .map((i) => ({ ...i, fit: nameFit(plainWords(i.name), question, GENERIC.companyName) }))
      // Named outright, or asked for as companies
      .filter((i) => i.fit === 1 || question.wantsCompanies),
    MOST_INDUSTRIES
  );
  for (const industry of industries) {
    out.push({ kind: 'companies-industry', industry: industry.name, count: industry.count });
    for (const place of places) {
      const count = lists.industryAt.get(`${industry.name}\u0000${place.name}`);
      if (count) {
        out.push({
          kind: 'companies-industry-in',
          industry: industry.name,
          place: place.name,
          count,
        });
      }
    }
  }
  return out;
}

async function curatedPages(question: Question): Promise<{
  pages: AgentSitePage[];
  roles: string[];
}> {
  const rows = await curatedList();
  const matched = best(
    rows
      .map((row) => {
        const companies = row.type.startsWith('COMPANY_');
        // A place page is found by its place, the rest by their words
        const fit =
          row.type === 'JOB_LOCATION'
            ? question.place
              ? placeFit(row.slug.replace(/^jobs-in-/, '').replace(/-/g, ' '), question.place)
              : 0
            : nameFit(row.words, question, companies ? GENERIC.companyName : GENERIC.jobName);
        // A company page named outright, or asked for as companies
        return { row, fit: companies && fit < 1 && !question.wantsCompanies ? 0 : fit, count: 0 };
      })
      .filter((m) => m.fit > 0),
    MOST_CURATED
  );
  if (matched.length === 0) return { pages: [], roles: [] };
  const [jobs, companies, lists, counts] = await Promise.all([
    jobsTotal().catch(() => null),
    companiesTotal().catch(() => null),
    // Only for a company page in the place: without it, the pages themselves still answer
    question.place ? companyLandingList().catch(() => null) : Promise.resolve(null),
    Promise.all(matched.map(({ row }) => curatedCount(row))),
  ]);
  const pages: AgentSitePage[] = [];
  const roles: string[] = [];
  for (const [i, { row }] of matched.entries()) {
    const isCompany = row.type.startsWith('COMPANY_');
    pages.push({
      kind: 'curated',
      slug: row.slug,
      type: row.type,
      title: row.title,
      count: counts[i],
      total: isCompany ? companies : jobs,
    });
    if (!isCompany && row.type !== 'JOB_LOCATION') roles.push(row.slug.replace(/-jobs$/, ''));
    if (isCompany && lists && question.place) {
      const places = best(
        lists.places.map((p) => ({ ...p, fit: placeFit(p.name, question.place as string) })),
        MOST_PLACES
      );
      for (const place of places) {
        const count = lists.listingAt.get(`${row.slug}\u0000${place.name}`);
        if (count) {
          pages.push({
            kind: 'curated-in',
            slug: row.slug,
            type: row.type,
            place: place.name,
            count,
          });
        }
      }
    }
  }
  return { pages, roles };
}

async function vendorPlacePages(question: Question): Promise<AgentSitePage[]> {
  if (!question.wantsVendors || !question.place) return [];
  const places = await vendorPlaceList();
  return best(
    places.map((p) => ({ ...p, fit: placeFit(p.name, question.place as string) })),
    MOST_PLACES
  ).map((p) => ({ kind: 'vendors-in', place: p.name, count: p.count }));
}

async function popularPages(question: Question): Promise<AgentSitePage[]> {
  const paths = await popularList();
  const matched = paths
    .map((path) => {
      const own = naming(plainWords(path.slice('/jobs/'.length)), GENERIC.jobName);
      return {
        path,
        size: own.length,
        fit: own.length > 0 && own.every((w) => question.asked.has(w)),
      };
    })
    .filter((m) => m.fit)
    // The most specific first
    .sort((a, b) => b.size - a.size)
    .slice(0, MOST_POPULAR);
  if (matched.length === 0) return [];
  const [listed, total] = await Promise.all([
    landingsAt(matched.map((m) => m.path)),
    jobsTotal().catch(() => null),
  ]);
  const counts = new Map(listed.map((l) => [l.path, l.count]));
  return matched.map((m) => ({
    kind: 'popular',
    path: m.path,
    count: counts.get(m.path) ?? null,
    total,
  }));
}

async function planPages(question: Question): Promise<AgentPlan[]> {
  const plans = await planList();
  return plans
    .filter((plan) => {
      if (question.wantsPlans) return true;
      // Named outright: every word of its name ("vendor connect", "cvdb pro")
      const own = plainWords(plan.name).map(stem);
      return own.length > 0 && own.every((w) => question.asked.has(w));
    })
    .slice(0, MOST_PLANS)
    .map((plan) => ({
      slug: plan.slug,
      name: masked(plan.name),
      summary: text(plan.shortDescription) ? masked(plan.shortDescription) : null,
      category: plan.category,
      price:
        plan.requiresQuote || plan.isCustom
          ? null
          : {
              amount: Math.round(plan.basePricePaise) / 100,
              currency: plan.currency,
              cycle: plan.billingCycle,
              days: plan.validityDays ?? null,
            },
      // (a list kept by a server from before this has none)
      longerOptions: (plan.terms ?? []).map((t) => ({
        months: t.months,
        days: t.validityDays,
        amount: Math.round(t.pricePaise) / 100,
      })),
      trialDays: plan.trialDays,
    }));
}

/**
 * The site's other pages that fit the question, as the sitemap lists them.
 * A list that can't be read is left out and `failed` says so.
 */
export async function searchSitePages(
  query: Pick<AgentQuery, 'words' | 'place'>
): Promise<AgentSitePages> {
  const question = readQuestion(query);
  const parts = await Promise.allSettled([
    companyPages(question),
    curatedPages(question),
    vendorPlacePages(question),
    popularPages(question),
    planPages(question),
  ]);
  let failed = false;
  const value = <T>(result: PromiseSettledResult<T>, empty: T): T => {
    if (result.status === 'fulfilled') return result.value;
    failed = true;
    logger.warn(
      `agent-search: a site page list failed (${result.reason instanceof Error ? result.reason.message : String(result.reason)})`
    );
    return empty;
  };
  const [companies, curated, vendorPlaces, popular, plans] = parts;
  const curatedFound = value(curated, { pages: [], roles: [] });
  return {
    pages: [
      ...value(companies, []),
      ...curatedFound.pages,
      ...value(vendorPlaces, []),
      ...value(popular, []),
    ],
    plans: value(plans, []),
    curatedRoles: curatedFound.roles,
    failed,
  };
}

/**
 * The vendor directory's vendors for the question, as it lists them (public,
 * verified, with an active listing): by name or description, in the place
 * asked. None while the directory lists none.
 */
export async function searchVendors(
  query: Pick<AgentQuery, 'words' | 'place'>
): Promise<AgentVendor[]> {
  const question = readQuestion(query);
  // The words that could be its name, as typed (the directory matches them as they are)
  const named = plainWords(query.words).filter((w) => !GENERIC.vendorName.has(stem(w)));
  if (named.length === 0 && !(question.wantsVendors && question.place)) return [];
  if ((await vendorCount()) === 0) return [];
  const { items } = await listPublicVendors({
    ...(named.length > 0 ? { query: named.join(' ') } : {}),
    ...(query.place ? { location: query.place } : {}),
    limit: MOST_VENDORS,
  });
  // The directory's own order (verified first, then the newest)
  const engines = engineScores(items.map(() => ({})));
  return items.flatMap((vendor, i): AgentVendor[] => {
    const slug = text(vendor.slug);
    const name = text(vendor.businessName);
    if (!slug || !name) return [];
    const reviews = typeof vendor.reviewCount === 'number' ? vendor.reviewCount : 0;
    const list = (values: unknown): string[] =>
      (Array.isArray(values) ? values : [])
        .filter((v): v is string => typeof v === 'string' && v.trim() !== '')
        .slice(0, 8)
        .map((v) => masked(v));
    return [
      {
        slug,
        name: masked(name),
        summary: snippetOf(htmlToPlainText(vendor.description ?? ''), query.words),
        services: list(vendor.services),
        industries: list(vendor.industries),
        places: list(vendor.locations),
        verified: vendor.isVerified === true,
        years: typeof vendor.yearsInBusiness === 'number' ? vendor.yearsInBusiness : null,
        team: text(vendor.teamSize),
        rating:
          reviews > 0 && typeof vendor.avgRating === 'number'
            ? { average: Math.round(vendor.avgRating * 10) / 10, reviews }
            : null,
        engine: engines[i],
      },
    ];
  });
}
