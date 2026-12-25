/**
 * The agent search's results (lib/agent/search, 8 Dec 2026): what the API
 * found (jobs, companies and recruitment agencies, community posts, landing
 * pages, the rest of the site's pages and the plans; backend
 * services/agent-search) and what this site knows itself (its pages, its help
 * answers), as one list ranked by one score (rank.ts).
 *
 * Every page the API names is addressed here as the sitemap addresses it
 * (lib/site-pages.ts) and left out by the sitemap's own thin-page rule
 * (lib/landing-index.ts), so an agent is never offered a page the sitemap
 * doesn't list.
 */
import { formattableCurrency } from '@/lib/currency';
import { searchFaqsScored } from '@/lib/faq-search';
import { landingWorthIndexing } from '@/lib/landing-index';
import { displayName } from '@/lib/job-slug-resolver';
import {
  companyJobsLabel,
  curatedSlugToPath,
  landingLabel,
  nameToAddress,
  vendorPlaceSlug,
} from '@/lib/site-pages';
import { formatCurrency } from '@/lib/utils';
import { AGENT_PAGES } from './pages';
import { coverage, ownRelevance, precision, relevance, terms, THRESHOLD } from './rank';
import type { SearchType } from './request';

/** What the API answers (backend services/agent-search AgentSearchAnswer) */
export interface ApiAnswer {
  query: { q: string; words: string; place: string | null };
  placeSearched: boolean;
  corrected: string | null;
  jobs: ApiJob[];
  companies: ApiCompany[];
  community: ApiPost[];
  landings: ApiLanding[];
  /** Since 8 Dec 2026: an API from before answers without these three */
  vendors?: ApiVendor[];
  pages?: ApiSitePage[];
  plans?: ApiPlan[];
  communityOn: boolean;
  unavailable: string[];
}

export interface ApiJob {
  slug: string;
  title: string;
  company: string | null;
  location: string | null;
  morePlaces: number;
  workMode: string | null;
  jobType: string | null;
  experience: { min: number | null; max: number | null } | null;
  pay: {
    min: number | null;
    max: number | null;
    currency: string;
    period: 'year' | 'month' | 'hour';
  } | null;
  walkIn: { from: string | null; to: string | null } | null;
  postedAt: string | null;
  source: string | null;
  skills: string[];
  snippet: string;
  engine: number;
}

export interface ApiCompany {
  slug: string;
  name: string;
  tagline: string | null;
  industry: string | null;
  location: string | null;
  size: string | null;
  verified: boolean;
  rating: { average: number; reviews: number } | null;
  /** Its jobs page is listed (undefined from an API before 8 Dec 2026) */
  jobsPage?: boolean;
  /** Its reviews pages are listed */
  reviewPages?: boolean;
  engine: number;
}

export interface ApiPost {
  slug: string;
  title: string;
  excerpt: string;
  company: string | null;
  place: string | null;
  roles: Array<{ title: string; pay: string | null; experience: string | null; places: string[] }>;
  walkIn: { from: string | null; to: string | null } | null;
  publishedAt: string | null;
  engine: number;
}

/** A page in the job landing catalogue; a company's own job pages carry its slug and name */
export interface ApiLanding {
  path: string;
  kind: string;
  count: number;
  role?: string;
  city?: string;
  company?: string;
  name?: string;
}

/** A page for this site to address as its sitemap does (backend agent-search/site-pages.ts) */
export type ApiSitePage =
  | { kind: 'companies-in'; place: string; count: number }
  | { kind: 'companies-industry'; industry: string; count: number }
  | { kind: 'companies-industry-in'; industry: string; place: string; count: number }
  | {
      kind: 'curated';
      slug: string;
      type: string;
      title: string;
      count: number | null;
      total: number | null;
    }
  | { kind: 'curated-in'; slug: string; type: string; place: string; count: number }
  | { kind: 'vendors-in'; place: string; count: number }
  | { kind: 'popular'; path: string; count: number | null; total: number | null };

export interface ApiVendor {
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

export interface ApiPlan {
  slug: string;
  name: string;
  summary: string | null;
  category: string;
  /**
   * Null for a plan priced on request. `days` (9 Dec 2026; absent from an
   * older API) is the plan's validity: how long a one-time plan lasts, or how
   * often a CUSTOM cycle renews.
   */
  price: { amount: number; currency: string; cycle: string; days?: number | null } | null;
  /** The same plan for longer, each with its own price (23 Dec 2026; absent from an older API) */
  longerOptions?: Array<{ months: number; days: number; amount: number }>;
  trialDays: number;
}

export type ResultKind =
  | 'job'
  | 'company'
  | 'vendor'
  | 'post'
  | 'landing'
  | 'directory'
  | 'reviews'
  | 'plan'
  | 'help'
  | 'page';

export interface SearchResult {
  kind: ResultKind;
  title: string;
  url: string;
  /** 0 to 1, three decimals */
  score: number;
  /** Plain text, contact details already hidden by the API */
  snippet: string;
  /** Plain text facts, in the order they're shown */
  facts: Array<[string, string]>;
}

const KIND_ORDER: ResultKind[] = [
  'job',
  'landing',
  'company',
  'vendor',
  'directory',
  'reviews',
  'plan',
  'post',
  'help',
  'page',
];

/** The most of each kind in one answer (jobs fill the rest) */
const KIND_CAP: Record<ResultKind, number> = {
  job: Infinity,
  landing: 4,
  company: 5,
  vendor: 3,
  directory: 3,
  reviews: 2,
  plan: 3,
  post: 5,
  help: 3,
  page: 3,
};

const WORK_MODES: Record<string, string> = {
  ON_SITE: 'On site',
  REMOTE: 'Remote',
  HYBRID: 'Hybrid',
};
const JOB_TYPES: Record<string, string> = {
  FULL_TIME: 'Full time',
  PART_TIME: 'Part time',
  CONTRACT: 'Contract',
  INTERNSHIP: 'Internship',
  FREELANCE: 'Freelance',
};
const PERIODS = { year: 'a year', month: 'a month', hour: 'an hour' } as const;

/** Who a plan is for, by its catalogue category */
const PLAN_AUDIENCES: Record<string, string> = {
  CANDIDATE_PREMIUM: 'Job seekers',
  EMPLOYER_JOB_POST: 'Employers posting jobs',
  EMPLOYER_CV_DATABASE: 'Employers searching CVs',
  EMPLOYER_CV_ENTERPRISE_CUSTOM: 'Employers searching CVs (enterprise)',
  EMPLOYER_ASSISTED_HIRING: 'Employers who want us to hire for them',
  VENDOR_CONNECT: 'Recruitment agencies',
};
const PLAN_CYCLES: Record<string, string> = {
  ONE_TIME: 'Once',
  MONTHLY: 'Every month',
  QUARTERLY: 'Every 3 months',
  HALF_YEARLY: 'Every 6 months',
  YEARLY: 'Every year',
  CUSTOM: 'As agreed',
};

/**
 * How a plan's price is paid: "Once, for 30 days"; "Every 15 days, renewing
 * automatically" for a CUSTOM cycle of a week or more, as the plan cards read
 * one (types/billing.ts customCycleDays: Vendor Connect); otherwise the
 * cycle's name. Vendor Connect read "As agreed" until 9 Dec 2026.
 */
function billedText(price: NonNullable<ApiPlan['price']>): string {
  const days = typeof price.days === 'number' && price.days > 0 ? Math.floor(price.days) : null;
  if (price.cycle === 'CUSTOM' && days !== null && days >= 7) {
    return `Every ${days} days, renewing automatically`;
  }
  if (price.cycle === 'ONE_TIME' && days !== null) return `Once, for ${days} days`;
  return PLAN_CYCLES[price.cycle] ?? displayName(price.cycle.toLowerCase());
}

/** "2026-12-05" from an ISO time; null for none */
export function dateOf(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString().slice(0, 10);
}

/** A sum of money as an agent reads it: rupees with ₹, any other currency by its code */
function moneyText(amount: number, currency: string): string {
  const code = formattableCurrency(currency);
  const figure = amount.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  return code === 'INR' ? formatCurrency(amount, 'INR') : code ? `${code} ${figure}` : figure;
}

/**
 * A job's pay as an agent reads it: rupees with ₹, any other currency by its
 * code ("USD 500": "$" alone could be any dollar), a figure alone for a code
 * that isn't one.
 */
export function payText(pay: ApiJob['pay']): string {
  if (!pay) return 'Not disclosed';
  const money = (n: number) => moneyText(n, pay.currency);
  const range =
    pay.min !== null && pay.max !== null && pay.min !== pay.max
      ? `${money(pay.min)} to ${money(pay.max)}`
      : pay.min !== null
        ? `${pay.max === pay.min ? '' : 'From '}${money(pay.min)}`
        : `Up to ${money(pay.max as number)}`;
  return `${range} ${PERIODS[pay.period]}`;
}

export function experienceText(e: ApiJob['experience']): string | null {
  if (!e || (e.min === null && e.max === null)) return null;
  const years = (n: number) => `${n} ${n === 1 ? 'year' : 'years'}`;
  if (e.max === 0 || (e.min === 0 && e.max === null)) return 'Freshers welcome';
  if (e.min !== null && e.max !== null && e.max > e.min) return `${e.min} to ${years(e.max)}`;
  if (e.min !== null) return `${years(e.min)} or more`;
  return `Up to ${years(e.max as number)}`;
}

/** A landing page's heading, as the page itself shows it */
export function landingTitle(path: string, landing?: ApiLanding): string {
  try {
    return landingLabel(path, landing);
  } catch {
    return path;
  }
}

/** A title's score: how much of the question it covers, and how little else it says */
const titleScore = (asked: string[], title: string, text = '') =>
  ownRelevance(coverage(asked, title, text), precision(asked, title));

const counted = (count: number | null | undefined) =>
  typeof count === 'number' && count > 0
    ? ` (${count.toLocaleString('en-IN')} when last counted)`
    : '';

function jobResult(job: ApiJob, asked: string[], origin: string): SearchResult {
  const facts: Array<[string, string]> = [];
  facts.push(['Company', job.company ?? 'Not named (a confidential posting)']);
  if (job.location) {
    facts.push([
      'Location',
      job.morePlaces > 0 ? `${job.location} (and ${job.morePlaces} more)` : job.location,
    ]);
  }
  facts.push(['Pay', payText(job.pay)]);
  const experience = experienceText(job.experience);
  if (experience) facts.push(['Experience', experience]);
  const kind = [job.workMode && WORK_MODES[job.workMode], job.jobType && JOB_TYPES[job.jobType]]
    .filter(Boolean)
    .join(', ');
  if (kind) facts.push(['Type', kind]);
  if (job.walkIn) {
    const from = dateOf(job.walkIn.from);
    const to = dateOf(job.walkIn.to);
    facts.push(['Walk-in', from && to && from !== to ? `${from} to ${to}` : (from ?? to ?? 'Yes')]);
  }
  const posted = dateOf(job.postedAt);
  if (posted) facts.push(['Posted', posted]);
  if (job.source) facts.push(['Listed from', job.source]);
  if (job.skills.length > 0) facts.push(['Skills', job.skills.join(', ')]);
  const main = [job.title, job.company, job.location, job.skills.join(' ')]
    .filter(Boolean)
    .join(' ');
  return {
    kind: 'job',
    title: job.company ? `${job.title} at ${job.company}` : job.title,
    url: `${origin}/jobs/${encodeURIComponent(job.slug)}`,
    score: relevance(coverage(asked, main, job.snippet), job.engine),
    snippet: job.snippet,
    facts,
  };
}

const companyPath = (slug: string) => `/companies/${encodeURIComponent(slug)}`;

function companyResult(c: ApiCompany, asked: string[], origin: string): SearchResult {
  const facts: Array<[string, string]> = [];
  if (c.industry) facts.push(['Industry', c.industry]);
  if (c.location) facts.push(['Location', c.location]);
  if (c.size) facts.push(['Size', `${c.size} employees`]);
  if (c.verified) facts.push(['Verified', 'Yes']);
  if (c.rating) {
    facts.push(['Rating', `${c.rating.average} out of 5 from ${c.rating.reviews} reviews`]);
  }
  // Only a page that's listed: one with open jobs (an older API doesn't say)
  if (c.jobsPage !== false) facts.push(['Open jobs', `${origin}${companyPath(c.slug)}/jobs`]);
  if (c.reviewPages) facts.push(['Reviews', `${origin}${companyPath(c.slug)}/reviews`]);
  return {
    kind: 'company',
    title: c.name,
    url: `${origin}${companyPath(c.slug)}`,
    score: relevance(
      coverage(asked, [c.name, c.industry, c.location].filter(Boolean).join(' '), c.tagline ?? ''),
      c.engine,
    ),
    snippet: c.tagline ?? '',
    facts,
  };
}

/** A company's own pages that the sitemap lists: its jobs page, its reviews and the page to write one */
function companyPageResults(c: ApiCompany, asked: string[], origin: string): SearchResult[] {
  const out: SearchResult[] = [];
  const base = `${origin}${companyPath(c.slug)}`;
  if (c.jobsPage) {
    const title = companyJobsLabel(c.name);
    out.push({
      kind: 'landing',
      title,
      url: `${base}/jobs`,
      score: titleScore(asked, title),
      snippet: `A page listing ${c.name}'s open jobs on Hire Adda.`,
      facts: [],
    });
  }
  if (c.reviewPages) {
    const reviews = `${c.name} Reviews`;
    const write = `Write a Review of ${c.name}`;
    const rating = c.rating
      ? `${c.rating.average} out of 5 from ${c.rating.reviews} reviews`
      : 'No reviews yet';
    out.push(
      {
        kind: 'reviews',
        title: reviews,
        url: `${base}/reviews`,
        score: titleScore(asked, reviews),
        snippet: `What people who work or worked at ${c.name} say about it: ratings, salaries and culture.`,
        facts: [['Rating', rating]],
      },
      {
        kind: 'reviews',
        title: write,
        url: `${base}/reviews/write`,
        score: titleScore(asked, write),
        snippet: `Share what it's like to work at ${c.name}.`,
        facts: [],
      },
    );
  }
  return out;
}

function vendorResult(v: ApiVendor, asked: string[], origin: string): SearchResult {
  const facts: Array<[string, string]> = [];
  if (v.services.length > 0) facts.push(['Services', v.services.join(', ')]);
  if (v.industries.length > 0) facts.push(['Industries', v.industries.join(', ')]);
  if (v.places.length > 0) facts.push(['Places', v.places.join(', ')]);
  if (v.years !== null)
    facts.push(['In business', `${v.years} ${v.years === 1 ? 'year' : 'years'}`]);
  if (v.team) facts.push(['Team', v.team]);
  if (v.verified) facts.push(['Verified', 'Yes']);
  if (v.rating) {
    facts.push(['Rating', `${v.rating.average} out of 5 from ${v.rating.reviews} reviews`]);
  }
  const main = [v.name, ...v.services, ...v.industries, ...v.places].join(' ');
  return {
    kind: 'vendor',
    title: v.name,
    url: `${origin}/vendors/${encodeURIComponent(v.slug)}`,
    score: relevance(coverage(asked, main, v.summary), v.engine),
    snippet: v.summary,
    facts,
  };
}

function postResult(p: ApiPost, asked: string[], origin: string): SearchResult {
  const facts: Array<[string, string]> = [];
  if (p.company) facts.push(['Company', p.company]);
  if (p.place) facts.push(['Place', p.place]);
  for (const role of p.roles) {
    const detail = [role.pay, role.experience, role.places.join(', ')].filter(Boolean).join('; ');
    facts.push(['Role', detail ? `${role.title} (${detail})` : role.title]);
  }
  if (p.walkIn) {
    const from = dateOf(p.walkIn.from);
    const to = dateOf(p.walkIn.to);
    facts.push(['Walk-in', from && to && from !== to ? `${from} to ${to}` : (from ?? to ?? 'Yes')]);
  }
  const posted = dateOf(p.publishedAt);
  if (posted) facts.push(['Posted', posted]);
  const main = [p.title, p.company, p.place, ...p.roles.map((r) => r.title)]
    .filter(Boolean)
    .join(' ');
  return {
    kind: 'post',
    title: p.title,
    url: `${origin}/community/${encodeURIComponent(p.slug)}`,
    score: relevance(coverage(asked, main, p.excerpt), p.engine),
    snippet: p.excerpt,
    facts,
  };
}

function landingResult(l: ApiLanding, asked: string[], origin: string): SearchResult {
  const title = landingTitle(l.path, l);
  return {
    kind: 'landing',
    title,
    url: `${origin}${l.path}`,
    score: titleScore(asked, title),
    snippet:
      l.kind === 'company'
        ? `A page listing ${l.name ?? 'this company'}'s open jobs on Hire Adda${counted(l.count)}.`
        : `A page listing every open job of this kind on Hire Adda${counted(l.count)}.`,
    facts: [],
  };
}

/** The address under a list page for a name, as the sitemap makes it */
function under(base: string | null, name: string): string | null {
  const address = nameToAddress(name);
  return base && address ? `${base}/${address}` : null;
}

/**
 * One of the site's other pages, addressed and titled as the sitemap and the
 * page itself have it; null for a page the sitemap doesn't list (no address,
 * or thin by its rule).
 */
export function sitePageResult(
  page: ApiSitePage,
  asked: string[],
  origin: string,
): SearchResult | null {
  const make = (
    kind: ResultKind,
    path: string | null,
    title: string,
    snippet: string,
    listed: boolean,
  ): SearchResult | null =>
    path && listed
      ? {
          kind,
          title,
          url: `${origin}${path}`,
          score: titleScore(asked, title),
          snippet,
          facts: [],
        }
      : null;
  const worth = (count: number | null) => landingWorthIndexing(count, null);
  switch (page.kind) {
    case 'companies-in':
      return make(
        'directory',
        under('/companies/in', page.place),
        `Companies in ${page.place}`,
        `A page listing the companies in ${page.place} on Hire Adda${counted(page.count)}.`,
        worth(page.count),
      );
    case 'companies-industry':
      return make(
        'directory',
        under('/companies/industry', page.industry),
        `${page.industry} Industry Companies`,
        `A page listing the ${page.industry} companies on Hire Adda${counted(page.count)}.`,
        worth(page.count),
      );
    case 'companies-industry-in':
      return make(
        'directory',
        under(`${under('/companies/industry', page.industry) ?? ''}/in`, page.place),
        `${page.industry} Companies in ${page.place}`,
        `A page listing the ${page.industry} companies in ${page.place} on Hire Adda${counted(page.count)}.`,
        worth(page.count) && nameToAddress(page.industry) !== null,
      );
    case 'curated': {
      const companies = page.type.startsWith('COMPANY_');
      return make(
        companies ? 'directory' : 'landing',
        curatedSlugToPath(page.slug, page.type),
        page.title,
        companies
          ? `A page of companies on Hire Adda${counted(page.count)}.`
          : `A page listing open jobs of this kind on Hire Adda${counted(page.count)}.`,
        landingWorthIndexing(page.count, page.total),
      );
    }
    case 'curated-in': {
      const base = curatedSlugToPath(page.slug, page.type);
      const segment = base?.split('/').pop() ?? '';
      const title =
        page.type === 'COMPANY_CATEGORY'
          ? `${displayName(segment)} Companies in ${page.place}`
          : `${displayName(segment)} in ${page.place}`;
      return make(
        'directory',
        base && under(`${base}/in`, page.place),
        title,
        `A page of companies in ${page.place} on Hire Adda${counted(page.count)}.`,
        worth(page.count),
      );
    }
    case 'vendors-in': {
      const slug = vendorPlaceSlug(page.place);
      return make(
        'directory',
        slug ? `/vendors/in/${slug}` : null,
        `Recruitment Agencies in ${page.place}`,
        `A page listing the recruitment agencies in ${page.place} on Hire Adda${counted(page.count)}.`,
        worth(page.count),
      );
    }
    case 'popular': {
      const title = landingTitle(page.path);
      return make(
        'landing',
        page.path,
        title,
        `A page listing every open job of this kind on Hire Adda${counted(page.count)}.`,
        landingWorthIndexing(page.count, page.total),
      );
    }
    default:
      return null;
  }
}

/** "₹499 for 90 days, 16% less than month by month, with 3 times the credits" */
function longerText(
  longer: NonNullable<ApiPlan['longerOptions']>[number],
  price: NonNullable<ApiPlan['price']>,
): string {
  const monthly = price.amount * longer.months;
  const saving = monthly > 0 ? Math.round(((monthly - longer.amount) * 100) / monthly) : 0;
  return [
    `${moneyText(longer.amount, price.currency)} for ${longer.days} days`,
    ...(saving > 0 ? [`${saving}% less than month by month`] : []),
    `with ${longer.months} times the credits`,
  ].join(', ');
}

function planResult(p: ApiPlan, asked: string[], origin: string): SearchResult {
  const audience = PLAN_AUDIENCES[p.category] ?? displayName(p.category.toLowerCase());
  const facts: Array<[string, string]> = [['For', audience]];
  if (p.price) {
    facts.push([
      'Price',
      p.price.amount === 0 ? 'Free' : moneyText(p.price.amount, p.price.currency),
    ]);
    facts.push(['Billed', billedText(p.price)]);
    for (const longer of p.longerOptions ?? []) {
      facts.push([`For ${longer.months} months`, longerText(longer, p.price)]);
    }
  } else {
    facts.push(['Price', 'On request']);
  }
  if (p.trialDays > 0) facts.push(['Free trial', `${p.trialDays} days`]);
  return {
    kind: 'plan',
    title: p.name,
    url: `${origin}/pricing/${encodeURIComponent(p.slug)}`,
    score: ownRelevance(
      coverage(asked, `${p.name} ${audience} plan pricing price`, p.summary ?? ''),
      precision(asked, p.name),
    ),
    snippet: p.summary ?? '',
    facts,
  };
}

/** The help answers that match, as results */
function helpResults(question: string, asked: string[], origin: string): SearchResult[] {
  return searchFaqsScored(question, { limit: 5 }).map(({ entry, score }) => {
    const answer = entry.answer.replace(/\s+/g, ' ').trim();
    const cover = coverage(asked, `${entry.question} ${entry.keywords.join(' ')}`, answer);
    return {
      kind: 'help' as const,
      title: entry.question,
      url: `${origin}/help#faq-${encodeURIComponent(entry.id)}`,
      score: ownRelevance(cover, Math.max(score, precision(asked, entry.question))),
      snippet: answer.length > 600 ? `${answer.slice(0, 599).replace(/\s+\S*$/, '')}…` : answer,
      facts: [],
    };
  });
}

/** Our pages that match, as results */
function pageResults(asked: string[], origin: string, communityOn: boolean): SearchResult[] {
  return AGENT_PAGES.filter((page) => !page.community || communityOn).map((page) => ({
    kind: 'page' as const,
    title: page.title,
    url: `${origin}${page.path}`,
    score: ownRelevance(
      coverage(asked, `${page.title} ${page.keywords.join(' ')}`, page.description),
      precision(asked, page.title),
    ),
    snippet: page.description,
    facts: [],
  }));
}

/**
 * Every result for the question, best first, at most `limit`, none under
 * THRESHOLD, no kind past its cap. `api` is null when the API couldn't answer.
 */
export function rankResults(opts: {
  question: string;
  api: ApiAnswer | null;
  types: SearchType[];
  limit: number;
  origin: string;
}): SearchResult[] {
  const { question, api, types, limit, origin } = opts;
  const asked = terms(question);
  const wants = (t: SearchType) => types.includes(t);
  const all: SearchResult[] = [];
  if (api) {
    if (wants('jobs')) all.push(...api.jobs.map((j) => jobResult(j, asked, origin)));
    if (wants('companies')) {
      for (const c of api.companies) {
        all.push(companyResult(c, asked, origin), ...companyPageResults(c, asked, origin));
      }
      all.push(...(api.vendors ?? []).map((v) => vendorResult(v, asked, origin)));
    }
    if (wants('community')) all.push(...api.community.map((p) => postResult(p, asked, origin)));
    if (wants('pages')) {
      all.push(...api.landings.map((l) => landingResult(l, asked, origin)));
      for (const page of api.pages ?? []) {
        const result = sitePageResult(page, asked, origin);
        if (result) all.push(result);
      }
      all.push(...(api.plans ?? []).map((p) => planResult(p, asked, origin)));
    }
  }
  if (wants('help')) all.push(...helpResults(question, asked, origin));
  if (wants('pages')) all.push(...pageResults(asked, origin, api?.communityOn ?? false));

  const ranked = all
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => r.score >= THRESHOLD)
    .sort(
      (a, b) =>
        b.r.score - a.r.score ||
        KIND_ORDER.indexOf(a.r.kind) - KIND_ORDER.indexOf(b.r.kind) ||
        a.i - b.i,
    )
    .map(({ r }) => r);
  const taken: Partial<Record<ResultKind, number>> = {};
  const seen = new Set<string>();
  const out: SearchResult[] = [];
  for (const r of ranked) {
    if (out.length >= limit) break;
    if (seen.has(r.url)) continue;
    const n = taken[r.kind] ?? 0;
    if (n >= KIND_CAP[r.kind]) continue;
    taken[r.kind] = n + 1;
    seen.add(r.url);
    out.push(r);
  }
  return out;
}
