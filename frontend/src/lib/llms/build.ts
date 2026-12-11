/**
 * /llms.txt and /llms-full.txt (llmstxt.org): Hire Adda for AI assistants.
 * Served by app/llms.txt/route.ts and app/llms-full.txt/route.ts through
 * lib/llms/serve.ts, which reads the live data. Pure: the same input, the
 * same text.
 *
 * llms.txt is the short guide in the standard's shape: one `#` title, a `>`
 * summary, plain paragraphs, then `##` sections of `- [name](url): notes`
 * links, the last one "Optional". llms-full.txt is the full guide: every
 * feature and plan, every kind of public page, the structured data our pages
 * carry and our files for machines.
 *
 * Until 9 Dec 2026 both were hand-written files in public/, and had gone
 * wrong: a founding year, operator, search engine, address patterns and
 * structured data that weren't ours, "free for candidates" beside a paid
 * Candidate Premium, and almost none of the plans. Now the plans, prices and
 * features come from the live catalogue (GET /plans), what's free and what's
 * paid from the pricing pages' own comparison tables
 * (components/billing/{candidate,employer}-premium/catalog.ts), the counts
 * from GET /public/stats, the community feed's section from its switch, and
 * the training stance from AI_TRAINING_ALLOWED. The rest below was checked
 * against the code and the live site on 9 Dec 2026; every example address is
 * a page the sitemap lists.
 */
import { MCP_PATH, MCP_SERVER_CARD_PATH } from '@/lib/agent/mcp/protocol';
import { LIMIT_MAX, QUESTIONS_PER_MINUTE } from '@/lib/agent/search/request';
import {
  AGENT_DOCS_PATH,
  AGENT_SEARCH_PATH,
  AI_TRAINING_ALLOWED,
  CONTENT_SIGNAL_NOINDEX,
  CONTENT_USAGE_NOINDEX,
} from '@/lib/agent/site';
import {
  API_CATALOG_PATH,
  INTEGRATIONS_OPENAPI,
  PARTNER_OPENAPI,
  SEARCH_OPENAPI_PATH,
} from '@/lib/api-catalog';
import { MACHINE_FILES_CONTACT } from '@/lib/ai-txt';
import { COMMUNITY_FEEDS } from '@/lib/community/feed-files';
import { publicCountText, type PublicCounts } from '@/lib/public-count-text';
import { PREMIUM_COMPARISON } from '@/components/billing/candidate-premium/catalog';
import { EMPLOYER_COMPARISONS } from '@/components/billing/employer-premium/catalog';
import { isRecurringPlan, type Plan } from '@/types/billing';
import { AI_CATALOG_PATH, PASSKEY_ENDPOINTS_PATH, TDMREP_PATH } from '@/lib/well-known';
import {
  gstClause,
  oneLine,
  PLAN_LINE_TITLES,
  planAudience,
  planFeatureLines,
  planPriceLine,
  priceOnRequest,
  sortedPlans,
  type PlanAudience,
} from './plans';

export interface SiteGuideInput {
  /** The site's origin, e.g. https://hireadda.in */
  origin: string;
  /** The live public plans; empty when they couldn't be read */
  plans: readonly Plan[];
  /** The live counts; null when they couldn't be read */
  counts: PublicCounts | null;
  /** Whether the community feed is on */
  communityOn: boolean;
}

// ── The site's facts ────────────────────────────────────────────────────

/** As the site's structured data and legal pages name it (lib/json-ld.ts legalName) */
const OPERATOR = 'Opportunity Makers Group';
/** As About says ("Founded in 2026") */
const FOUNDED = 2026;
const SUPPORT_EMAIL = 'support@hireadda.in';
/** The Help Center's languages besides English (data/faqs/types.ts SUPPORTED_LOCALES) */
const HELP_LANGUAGES = 'Hindi, Tamil, Telugu, Bengali and Marathi';

const SUMMARY =
  'Hire Adda is an Indian job site. Job seekers search and apply for jobs across India for ' +
  'free, and can buy Candidate Premium for coaching, faster alerts and more visibility. ' +
  'Employers post jobs, search a CV database of candidates, or have Hire Adda hire for them. ' +
  'Recruitment agencies find employers to work with through Vendor Connect.';

/** What a job seeker gets free: the free column of the pricing page's comparison, in a sentence */
const FREE_FOR_JOB_SEEKERS =
  'Job seekers use Hire Adda free: a match score and its reasons on every job, job alerts, ' +
  'applying and tracking applications, saved jobs, a resume builder, company reviews and a ' +
  'free ID check.';

// ── Markdown ────────────────────────────────────────────────────────────

/** Link text with its brackets escaped */
function linkText(text: string): string {
  return oneLine(text).replace(/[[\]\\]/g, '\\$&');
}

/** A table cell: one line, its pipes escaped */
function cellText(value: boolean | string): string {
  if (value === true) return 'Yes';
  if (value === false) return 'No';
  return oneLine(value).replace(/\|/g, '\\|');
}

/** "a, b and c" */
function listText(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** A list item of the standard's kind: `- [name](url): notes` */
function linkItem(origin: string, name: string, path: string, note?: string): string {
  const url = /^https?:\/\//.test(path) ? path : `${origin}${path}`;
  return `- [${linkText(name)}](${url})${note ? `: ${oneLine(note)}` : ''}`;
}

/** A comparison as one table, its groups as bold rows */
function comparisonTable(
  columns: readonly string[],
  groups: ReadonlyArray<{
    group: string;
    rows: ReadonlyArray<{ label: string; values: ReadonlyArray<boolean | string> }>;
  }>,
): string[] {
  const empty = columns.map(() => ' ').join('|');
  return [
    `| Feature | ${columns.map(cellText).join(' | ')} |`,
    `|---|${columns.map(() => '---').join('|')}|`,
    ...groups.flatMap(({ group, rows }) => [
      `| **${cellText(group)}** |${empty}|`,
      ...rows.map((row) => `| ${cellText(row.label)} | ${row.values.map(cellText).join(' | ')} |`),
    ]),
  ];
}

// ── The parts both files share ──────────────────────────────────────────

function countsLine(counts: PublicCounts | null): string | null {
  if (!counts) return null;
  const parts: string[] = [];
  if (counts.activeJobs !== undefined)
    parts.push(`${publicCountText(counts.activeJobs)} active jobs`);
  if (counts.companies !== undefined) parts.push(`${publicCountText(counts.companies)} companies`);
  if (counts.cities !== undefined) parts.push(`${publicCountText(counts.cities)} cities`);
  if (counts.roles !== undefined) parts.push(`${publicCountText(counts.roles)} job roles`);
  return parts.length ? `Live counts: ${listText(parts)}.` : null;
}

function factsParagraph(input: SiteGuideInput): string {
  const gst = gstClause(input.plans);
  return [
    `Founded in ${FOUNDED} and operated by ${OPERATOR}, India.`,
    `The site is in English (en-IN); the Help Center's answers are also in ${HELP_LANGUAGES}.`,
    `Prices are in Indian rupees (INR)${gst ? ` and ${gst}` : ''}.`,
    `Support: ${SUPPORT_EMAIL}. About this file and our other files for machines: ${MACHINE_FILES_CONTACT}.`,
  ].join(' ');
}

function policyParagraph(origin: string): string {
  const training = AI_TRAINING_ALLOWED
    ? ', and AI models may be trained on them'
    : '. AI models may not be trained on them';
  return [
    `AI search engines and assistants may read, quote and cite every public page${training}.`,
    'Signed-in areas and personal data (candidate profiles, resumes, applications, employer ' +
      'dashboards, messages and billing) are closed to every crawler, for every purpose.',
    'A page that keeps search engines out (noindex) is for none of these uses.',
    'Please cite "Hire Adda" and link the page\'s canonical address, without tracking parameters.',
    `[robots.txt](${origin}/robots.txt) has the rules for crawlers, and [ai.txt](${origin}/ai.txt) what the content may be used for; every group of robots.txt says it too, in Content-Signal and Content-Usage lines, and [tdmrep.json](${origin}${TDMREP_PATH}) says it for text and data mining.`,
  ].join(' ');
}

function agentSection(input: SiteGuideInput): string[] {
  const { origin } = input;
  const what = [
    'jobs',
    'companies and their reviews',
    'recruitment agencies',
    ...(input.communityOn ? ['Community Feed posts'] : []),
    'every listing page our sitemap lists',
    'plans',
    'help answers',
    'our other pages',
  ];
  return [
    '## Search, Markdown and MCP for AI agents',
    '',
    'Please search instead of crawling.',
    '',
    linkItem(
      origin,
      'Search for AI agents',
      AGENT_SEARCH_PATH,
      `\`GET ${origin}${AGENT_SEARCH_PATH}?q=python+developer+in+pune\` answers in Markdown: ` +
        'each result with its link, its facts and a relevance score from 0 to 1. ' +
        `It searches ${listText(what)}. ` +
        'Also the HTTP QUERY method with the question as a text/plain body, or POST/QUERY with ' +
        '`{"q": "…"}` as JSON; `format=json` for JSON. End the question with "in <city>" to ' +
        `search a place. Up to ${LIMIT_MAX} results; ${QUESTIONS_PER_MINUTE} questions a minute from one address.`,
    ),
    linkItem(
      origin,
      'Pages as Markdown',
      `${AGENT_DOCS_PATH}#markdown`,
      `add \`.md\` to any page's address (\`${origin}/about.md\`; the home page's is ` +
        `\`${origin}/index.html.md\`), or send \`Accept: text/markdown\` to the page itself: YAML ` +
        "front matter (title, description, image, url, language and an `agent:` block), the page's " +
        'content without menus or footer, and its JSON-LD at the end. Every page names its copy in ' +
        'a `<link rel="alternate" type="text/markdown">`. Always the page a signed-out visitor ' +
        "sees, with the page's own indexing rules in `X-Robots-Tag`; a noindex page's copy says " +
        `\`Content-Signal: ${CONTENT_SIGNAL_NOINDEX}\` and \`Content-Usage: ${CONTENT_USAGE_NOINDEX}\`.`,
    ),
    linkItem(
      origin,
      'MCP server',
      `${AGENT_DOCS_PATH}#mcp`,
      `\`POST ${origin}${MCP_PATH}\` (Model Context Protocol over Streamable HTTP; the ` +
        '2026-07-28 revision and the 2025 ones; no sign-in, no key) with two tools: `search` ' +
        '(the same search) and `read_page` (any public page as Markdown). Its card: ' +
        `${origin}${MCP_SERVER_CARD_PATH}.`,
    ),
    linkItem(
      origin,
      'Documentation',
      AGENT_DOCS_PATH,
      'options, answers, limits, and what is never shown',
    ),
    linkItem(
      origin,
      'OpenAPI description',
      SEARCH_OPENAPI_PATH,
      'the search, for tools that read OpenAPI 3.1',
    ),
    linkItem(
      origin,
      'API catalog',
      API_CATALOG_PATH,
      'every public API we offer, with its documentation (RFC 9727). The two on our API ' +
        `host are described in OpenAPI 3.1 too: the integrations API at ${INTEGRATIONS_OPENAPI} ` +
        `and the partner push API at ${PARTNER_OPENAPI} (no key needed to read them)`,
    ),
  ];
}

// ── The public pages ────────────────────────────────────────────────────

interface GuideLink {
  name: string;
  /** An address on this site, or a full URL */
  path: string;
  note?: string;
  /** Only in llms-full.txt */
  fullOnly?: boolean;
}

interface GuideSection {
  title: string;
  /** Paragraphs under the heading, before the links */
  intro?: string[];
  /** Paragraphs only llms-full.txt has */
  fullIntro?: string[];
  links: GuideLink[];
  /** Only while the community feed is on */
  community?: boolean;
}

const PAGE_SECTIONS: GuideSection[] = [
  {
    title: 'Jobs',
    intro: [
      'Every job has its own page at `/jobs/{title}-{company}-{place}-{id}`, where `{id}` is the ' +
        "job's 8-character id. The listing pages below each list the open jobs of one kind; one " +
        'with too few jobs says noindex and is left out of the sitemap.',
    ],
    fullIntro: [
      'A `{place}` is a city or town (`bengaluru`), a district (`pune-district`) or a state ' +
        "(`maharashtra`). Jobs listed from an employer's own careers site link back to it to " +
        'apply; the rest take applications on Hire Adda.',
    ],
    links: [
      { name: 'Jobs', path: '/jobs', note: 'every open job in India, with search and filters' },
      { name: 'Jobs in a place', path: '/jobs/in/bengaluru', note: '`/jobs/in/{place}`' },
      {
        name: 'A role in a place',
        path: '/jobs/aws-data-engineer-jobs-in-pune',
        note: '`/jobs/{role}-jobs-in-{place}`',
      },
      { name: 'A role', path: '/jobs/web-developer', note: '`/jobs/{role}`' },
      {
        name: 'Jobs by experience',
        path: '/jobs/valuer-jobs-for-5-years-experience',
        note: '`/jobs/{role}-jobs-for-{n}-years-experience`, also without the role and with `-in-{place}` at the end',
      },
      {
        name: 'Experience in a place',
        path: '/jobs/data-analyst-jobs-for-3-years-experience-in-pune',
        note: '`/jobs/{role}-jobs-for-{n}-years-experience-in-{place}`',
        fullOnly: true,
      },
      {
        name: 'Experience without a role',
        path: '/jobs/jobs-for-5-years-experience',
        note: '`/jobs/jobs-for-{n}-years-experience`',
        fullOnly: true,
      },
      {
        name: 'In-demand jobs',
        path: '/jobs/work-from-home',
        note: '`/jobs/{kind}`: work-from-home, remote-jobs, fresher-jobs, internship, part-time, full-time, contract and freelance',
      },
      { name: 'Jobs by category', path: '/jobs/category/it', note: '`/jobs/category/{category}`' },
      {
        name: 'Jobs by department',
        path: '/jobs/department/product',
        note: '`/jobs/department/{department}`',
      },
      {
        name: 'Jobs by qualification',
        path: '/jobs/qualification/12th-pass',
        note: '`/jobs/qualification/{qualification}`',
      },
      {
        name: 'Job collections',
        path: '/jobs/collection/high-salary-jobs',
        note: '`/jobs/collection/{collection}`, hand-picked sets',
      },
    ],
  },
  {
    title: 'Companies and reviews',
    intro: [
      'Every company has a page at `/companies/{company}` with its open jobs, and its reviews at ' +
        '`/companies/{company}/reviews`.',
    ],
    fullIntro: [
      "Old company addresses, `/company/{id}`, redirect (301) to the company's page. A company " +
        'page Hire Adda made from public listings can be claimed by the company (see "For ' +
        'employers" above).',
    ],
    links: [
      { name: 'Companies', path: '/companies', note: 'the company directory' },
      { name: 'A company', path: '/companies/unisys', note: 'its profile and open jobs' },
      {
        name: "A company's jobs",
        path: '/companies/accenture/jobs',
        note: '`/companies/{company}/jobs`, also `/jobs/in/{place}` and `/jobs/{kind}-jobs-in-{place}` under it',
      },
      {
        name: "A company's jobs in a place",
        path: '/companies/accenture/jobs/in/bengaluru-urban-district',
        note: '`/companies/{company}/jobs/in/{place}`',
        fullOnly: true,
      },
      {
        name: 'Company reviews',
        path: '/companies/unisys/reviews',
        note: 'ratings and reviews from people who work or worked there, published anonymously',
      },
      {
        name: 'Write a review',
        path: '/reviews/write',
        note: 'review any company; reviews are published anonymously',
      },
      {
        name: 'Companies in a place',
        path: '/companies/in/bengaluru',
        note: '`/companies/in/{place}`',
      },
      {
        name: 'Companies by industry',
        path: '/companies/industry/information-technology-and-services',
        note: '`/companies/industry/{industry}`, also with `/in/{place}`',
      },
      {
        name: 'Companies by category',
        path: '/companies/category/startup',
        note: '`/companies/category/{category}`, also with `/in/{place}`',
      },
      {
        name: 'Company collections',
        path: '/companies/collection/top-companies',
        note: '`/companies/collection/{collection}`, also with `/in/{place}`',
      },
    ],
  },
  {
    title: 'Recruitment agencies',
    intro: [
      'Each agency has a page at `/vendors/{agency}`, and `/vendors/in/{place}` lists the agencies ' +
        'in one place.',
    ],
    links: [
      {
        name: 'Recruitment agencies',
        path: '/vendors',
        note: 'agencies and placement consultants on Vendor Connect',
      },
    ],
  },
  {
    title: 'Community Feed',
    community: true,
    intro: [
      'Each post has a page at `/community/{headline}-{id}`. Contact details are never in the ' +
        'pages or feeds; people tap to see them.',
    ],
    links: [
      {
        name: 'Community Feed',
        path: '/community',
        note:
          'hiring requirements, walk-ins and hiring news shared by the Hire Adda team; no sign-up ' +
          'needed. Many are passed on from recruiters, so they are not confirmed job postings',
      },
    ],
  },
  {
    title: 'For employers and developers',
    links: [
      {
        name: 'For developers',
        path: '/developers',
        note: 'webhooks, a read-only API, feeds or a push API to send jobs in, and search for AI agents',
      },
      {
        name: 'Webhooks',
        path: '/developers/webhooks',
        note: 'Hire Adda events on your own server as they happen: new applications, jobs going live or closing, CV unlocks and more',
      },
      {
        name: 'Integrations API',
        path: '/developers/api',
        note: 'read your Hire Adda jobs and applications from your own systems with an API key',
      },
      {
        name: 'Job feeds and the push API',
        path: '/employers/feeds',
        note: 'send your open jobs in: connect your applicant tracking system, give us an XML or JSON feed, or push jobs through our API',
      },
      {
        name: 'HireAddaBot',
        path: '/bot',
        note: 'our crawler: it lists jobs employers publish on their own careers sites, with the apply link going back to the employer; how to opt out',
      },
    ],
  },
  {
    title: 'About, help and policies',
    links: [
      { name: 'Home', path: '/', note: 'the job search, and what Hire Adda offers' },
      { name: 'About Hire Adda', path: '/about', note: 'who we are, with the live counts' },
      { name: 'Contact', path: '/contact', note: 'support and business enquiries' },
      {
        name: 'Help Center',
        path: '/help',
        note: `answers to common questions, in English, ${HELP_LANGUAGES}`,
      },
      {
        name: 'Community Guidelines',
        path: '/community-guidelines',
        note: 'spotting a fake job, reporting one, getting personal details removed, and the rules for company reviews',
      },
      {
        name: 'Security',
        path: '/security',
        note: 'how we protect accounts and data, and how to report a vulnerability',
      },
      {
        name: 'Sustainability',
        path: '/sustainability',
        note: 'how the site is hosted, what it does to use less energy, and what is not measured yet',
      },
      { name: 'Legal & Docs', path: '/legal', note: 'every policy and docs page in one place' },
      { name: 'Privacy Policy', path: '/privacy' },
      { name: 'Terms of Service', path: '/terms' },
      {
        name: 'Refund Policy',
        path: '/refund-policy',
        note: 'the refund rules for each paid plan',
      },
      { name: 'Cookie Policy', path: '/cookie-policy' },
      { name: 'Disclaimer', path: '/disclaimer' },
      { name: 'Accessibility', path: '/accessibility', note: 'our WCAG 2.1 AA commitment' },
      { name: 'Site map', path: '/site-map', note: 'every part of the site, for people' },
    ],
  },
];

function pageSections(input: SiteGuideInput, full: boolean, level: '##' | '###'): string[] {
  return PAGE_SECTIONS.filter((s) => !s.community || input.communityOn).flatMap((section) => {
    const links = section.links.filter((l) => full || !l.fullOnly);
    const intro = [...(section.intro ?? []), ...(full ? (section.fullIntro ?? []) : [])];
    return [
      '',
      `${level} ${section.title}`,
      '',
      ...intro.flatMap((p) => [p, '']),
      ...links.map((l) => linkItem(input.origin, l.name, l.path, l.note)),
    ];
  });
}

// ── The plans ───────────────────────────────────────────────────────────

const planPath = (plan: Pick<Plan, 'slug'>) => `/pricing/${encodeURIComponent(plan.slug)}`;

/** A plan as one link: its price, then what it's for */
function planItem(origin: string, plan: Plan): string {
  const about = oneLine(plan.shortDescription);
  return linkItem(
    origin,
    plan.name,
    planPath(plan),
    `${planPriceLine(plan)}.${about ? ` ${about}` : ''}`,
  );
}

/** The plans for one audience, in the pricing pages' order */
function plansFor(plans: readonly Plan[], audience: PlanAudience | null): Plan[] {
  return sortedPlans(plans).filter((p) => planAudience(p) === audience);
}

/** The employer plan that costs nothing (Free Job Post), if the catalogue has one */
function freeEmployerPlan(plans: readonly Plan[]): Plan | undefined {
  return plansFor(plans, 'employers').find((p) => p.basePricePaise === 0 && !priceOnRequest(p));
}

/** Plan names, as a list in words: "Standard, Premium and CV Pro" */
function planNames(plans: readonly Plan[]): string {
  return listText(plans.map((p) => oneLine(p.name)));
}

const QUOTE_LINKS: GuideLink[] = [
  {
    name: 'Enterprise quote',
    path: '/billing/quote',
    note: 'ask for a CV Enterprise offer: bulk CV unlocks, team seats and an account manager, with an answer within 24 hours',
  },
  {
    name: 'Assisted Hiring quote',
    path: '/billing/quote/assisted-hiring',
    note: 'tell us your roles, vacancies and levels; an offer within 24 hours',
  },
  {
    name: 'Hiring enquiry',
    path: '/hiring-enquiry',
    note: 'tell us the roles you need to fill and a hiring specialist calls you back',
  },
];

function shortPlansSection(input: SiteGuideInput): string[] {
  const { origin, plans } = input;
  const lines = ['## Plans and prices', ''];
  if (plans.length === 0) {
    // The catalogue couldn't be read: what's sold, without prices (serve.ts keeps this copy a minute)
    return [
      ...lines,
      `${FREE_FOR_JOB_SEEKERS} They can also buy Candidate Premium. Employers can post a job ` +
        'free, and buy job posting, CV database and Assisted Hiring plans. Recruitment ' +
        'agencies can join Vendor Connect. The prices are on the pricing pages.',
      '',
      linkItem(origin, 'All plans', '/pricing', 'every plan and price on one page'),
      linkItem(
        origin,
        'Plans for job seekers',
        '/pricing/candidate',
        "what's free, and what Candidate Premium adds",
      ),
      linkItem(
        origin,
        'Plans for employers',
        '/pricing/employer',
        'job posting, CV database, enterprise and Assisted Hiring plans',
      ),
      ...QUOTE_LINKS.map((l) => linkItem(origin, l.name, l.path, l.note)),
    ];
  }
  const free = freeEmployerPlan(plans) !== undefined;
  const other = plansFor(plans, null);
  return [
    ...lines,
    `${FREE_FOR_JOB_SEEKERS}${free ? ' Employers can post a job free.' : ''}`,
    '',
    linkItem(
      origin,
      'Plans for job seekers',
      '/pricing/candidate',
      "what's free, and what Candidate Premium adds, side by side",
    ),
    ...plansFor(plans, 'candidates').map((p) => planItem(origin, p)),
    linkItem(
      origin,
      'Plans for employers',
      '/pricing/employer',
      'job posting, CV database, enterprise and Assisted Hiring plans, side by side',
    ),
    ...plansFor(plans, 'employers').map((p) => planItem(origin, p)),
    ...QUOTE_LINKS.map((l) => linkItem(origin, l.name, l.path, l.note)),
    ...plansFor(plans, 'agencies').map((p) => planItem(origin, p)),
    ...other.map((p) => planItem(origin, p)),
    linkItem(origin, 'All plans', '/pricing', 'every plan on one page'),
  ];
}

/** One plan in full: its price, its summary, its page and each of its features */
function planBlock(origin: string, plan: Plan, heading: string | null): string[] {
  const about = oneLine(plan.shortDescription);
  const features = planFeatureLines(plan);
  return [
    ...(heading ? ['', `${heading} ${oneLine(plan.name)}`] : []),
    '',
    `- Price: ${planPriceLine(plan)}`,
    ...(about ? [`- In short: ${about}`] : []),
    `- Plan page: ${origin}${planPath(plan)}`,
    ...(features.length ? ['', 'What it includes:', '', ...features.map((f) => `- ${f}`)] : []),
  ];
}

/** A plan line in full: its title, then each plan (no plan heading for a line of one plan of the same name) */
function planLineBlocks(origin: string, plans: readonly Plan[]): string[] {
  const lines: Plan[][] = [];
  for (const plan of plans) {
    const last = lines[lines.length - 1];
    if (last && last[0].category === plan.category) last.push(plan);
    else lines.push([plan]);
  }
  return lines.flatMap((line) => {
    // A kind of plan this code doesn't know yet is headed by its own name
    const title: string = PLAN_LINE_TITLES[line[0].category] ?? oneLine(line[0].category);
    const single = line.length === 1 && oneLine(line[0].name) === title;
    return [
      '',
      `### ${title}`,
      ...line.flatMap((plan) => planBlock(origin, plan, single ? null : '####')),
    ];
  });
}

/** The pricing pages' comparisons, as tables */
function candidateComparison(): string[] {
  return comparisonTable(
    ['Free', 'Candidate Premium'],
    PREMIUM_COMPARISON.map(({ group, rows }) => ({
      group,
      rows: rows.map((row) => ({ label: row.label, values: [row.free, row.premium] })),
    })),
  );
}

function employerComparison(id: 'jobs' | 'cv'): string[] {
  const table = EMPLOYER_COMPARISONS.find((t) => t.id === id);
  if (!table) return [];
  return [table.subtitle, '', ...comparisonTable(table.columns, table.groups)];
}

/** Plans that include a feature, by its key */
function plansWith(plans: readonly Plan[], key: string): Plan[] {
  return sortedPlans(plans).filter((p) =>
    (p.features ?? []).some((f) => f.key === key && f.included),
  );
}

function fullOffers(input: SiteGuideInput): string[] {
  const { origin, plans } = input;
  const known = plans.length > 0;
  const pricesUnknown = known
    ? []
    : [
        '',
        `The live plan list couldn't be read just now: see ${origin}/pricing for every plan and price.`,
      ];
  const webhooks = plansWith(plans, 'feature.webhooks_api');
  const teams = plansWith(plans, 'feature.multi_seat');
  const renewing = sortedPlans(plans).filter((p) => isRecurringPlan(p) && !p.requiresQuote);
  const freeJobPlan = freeEmployerPlan(plans);
  const gst = gstClause(plans);
  return [
    '',
    '## For job seekers',
    '',
    'Free, on every account:',
    '',
    "- Search and filter every open job in India, and apply on Hire Adda or, for a job listed from an employer's careers site, on that site",
    '- A match score and its top reasons on every job, from your profile',
    '- Your applications in one place, with where each one stands, and the choice to withdraw one',
    '- Saved jobs, and companies to follow',
    '- Job alerts: a daily digest of jobs that match you, and alerts for your saved searches',
    '- A resume builder: 2 templates, a live preview, PDF and plain-text downloads, and 1 AI resume parse a month',
    '- Company reviews: read them, and write your own; reviews are published anonymously',
    '- A free, one-time ID check (the Verified badge comes with Candidate Premium)',
    '- Notices by email, in the app, as push notifications and on WhatsApp',
    '',
    '### Free and Candidate Premium compared',
    '',
    `As [Plans for job seekers](${origin}/pricing/candidate) compares them:`,
    '',
    ...candidateComparison(),
    ...pricesUnknown,
    ...planLineBlocks(origin, plansFor(plans, 'candidates')),
    '',
    '## For employers',
    '',
    'Free, for every employer:',
    '',
    ...(freeJobPlan
      ? [`- Post a job free, with the ${oneLine(freeJobPlan.name)} plan (below)`]
      : []),
    '- A company page at `/companies/{company}` with your open jobs and reviews, which candidates can follow',
    '- On every applicant: a match score, the top reasons and the main gap, and your applicants in best-match order',
    "- A Verified badge once our team has checked your company's GST registration or identity documents",
    '- If Hire Adda already lists your company, claim its page: a short form with documents our team checks',
    `- Send your open jobs in automatically: connect your applicant tracking system, give us an XML or JSON feed, or use the push API ([Job feeds and the push API](${origin}/employers/feeds))`,
    `- A call back from a hiring specialist: [Hiring enquiry](${origin}/hiring-enquiry)`,
    '',
    '### Job plans compared',
    '',
    ...employerComparison('jobs'),
    '',
    '### CV database plans compared',
    '',
    ...employerComparison('cv'),
    ...pricesUnknown,
    ...planLineBlocks(origin, plansFor(plans, 'employers')),
    '',
    '### Quotes and enquiries',
    '',
    ...QUOTE_LINKS.map((l) => linkItem(origin, l.name, l.path, l.note)),
    ...(webhooks.length
      ? [
          '',
          '### Webhooks and the API',
          '',
          `${planNames(webhooks)} include webhooks and the integrations API: [Webhooks](${origin}/developers/webhooks) and [Integrations API](${origin}/developers/api).`,
        ]
      : []),
    ...(teams.length
      ? [
          '',
          '### Team accounts',
          '',
          `Team accounts, each person with their own roles and permissions, come with ${planNames(teams)}. Every other plan is for the account's owner alone.`,
        ]
      : []),
    '',
    '## For recruitment agencies',
    '',
    'Recruitment agencies and placement consultants sign up as employers and add Vendor Connect: ' +
      `they receive employers' hiring requirements and are listed in the [agency directory](${origin}/vendors).`,
    ...pricesUnknown,
    ...planLineBlocks(origin, plansFor(plans, 'agencies')),
    ...(plansFor(plans, null).length
      ? ['', '## Other plans', ...plansFor(plans, null).flatMap((p) => planBlock(origin, p, '###'))]
      : []),
    '',
    '## Paying, invoices and refunds',
    '',
    `- Pay by UPI, cards, netbanking, wallets or EMI.${gst ? ` Prices ${gst}.` : ''}`,
    ...(renewing.length
      ? [
          `- ${planNames(renewing)} renew${renewing.length === 1 ? 's' : ''} automatically, by UPI AutoPay or an e-mandate, until cancelled.`,
        ]
      : []),
    '- Employers can ask for a GST invoice with their GSTIN at checkout, for input tax credit.',
    `- Refunds: the [Refund Policy](${origin}/refund-policy) sets the rules for each plan; our support team handles refund requests.`,
    '',
    '## Trust and safety',
    '',
    '- Hire Adda never asks anyone to pay for a job or an interview. Every job page carries a safety card: never pay a "registration fee" or a deposit, never share a one-time code (OTP), UPI PIN or bank details, how to spot a fake job, and a "Report this job" button.',
    '- A company carries a Verified badge once our team has checked its GST registration or identity documents.',
    '- A job seeker carries a Verified badge with Candidate Premium and a free, one-time ID check.',
    `- [Community Guidelines](${origin}/community-guidelines): spotting a fake job, reporting one, getting personal details removed, and the rules for company reviews.`,
    ...(input.communityOn
      ? [
          '- Contact details in Community Feed posts are never in the pages themselves; people tap to see them.',
        ]
      : []),
    `- [Security](${origin}/security): how we protect accounts and data, and how to report a vulnerability.`,
    '',
    '## Accounts and sign-in',
    '',
    '- Job seekers and employers have separate accounts.',
    '- Sign in with an email address or a mobile number and a password, with Google or LinkedIn, or with a passkey.',
    '- Two-step verification is available, and we tell you about a sign-in from a new device.',
  ];
}

function structuredDataSection(): string[] {
  return [
    '',
    '## Structured data on our pages',
    '',
    "Our public pages carry schema.org JSON-LD; prefer it to a page's text. The types in use:",
    '',
    '- Every page: Organization, WebSite (with a SearchAction for the job search) and WebApplication',
    '- Most pages: WebPage, with `speakable` CSS selectors (`h1`, and `.hero-subtitle` or `[data-speakable]` where a page has a short summary to read aloud), and BreadcrumbList',
    '- The home page and the site map: SiteNavigationElement',
    '- Listing pages (jobs, companies, agencies, pricing, Legal & Docs): CollectionPage, with an ItemList of links',
    '- The jobs and company directories: Dataset',
    '- Pages with a questions section (home, help, job and company listings, company reviews and more): FAQPage',
    '- The Help Center: Article',
    '- A job: JobPosting only for jobs posted on Hire Adda and jobs whose source has agreed to it; other job pages are ordinary pages',
    '- A company: Organization with an EmployerAggregateRating, and its photos and videos (ImageGallery, VideoObject) when it has them',
    '- Company reviews: Review and EmployerAggregateRating',
    '- An agency: Organization with an AggregateRating',
    '- Plans: Product with an Offer; employer pricing: Service',
    '- About: AboutPage; Contact and the quote forms: ContactPage',
  ];
}

function filesSection(input: SiteGuideInput, title: string): string[] {
  const { origin } = input;
  const community = input.communityOn
    ? Object.values(COMMUNITY_FEEDS).map(({ path, name }) =>
        linkItem(
          origin,
          `Community Feed (${name})`,
          path,
          `the newest posts as ${name === 'JSON' ? 'a JSON Feed' : `an ${name} feed`}`,
        ),
      )
    : [];
  return [
    '',
    `## ${title}`,
    '',
    linkItem(
      origin,
      'llms-full.txt',
      '/llms-full.txt',
      'every feature, plan and kind of page in full',
    ),
    linkItem(origin, 'llms.txt', '/llms.txt', 'the short guide'),
    linkItem(
      origin,
      'Sitemap index',
      '/sitemap-index.xml',
      'every public page, for search engines; each sitemap file holds up to 10,000 addresses',
    ),
    linkItem(
      origin,
      'Sitemap indexes by list',
      '/sitemap-index-core.xml',
      'the same sitemap files one list at a time, at `/sitemap-index-{list}.xml` (jobs, companies, combinations…); robots.txt names every one',
    ),
    linkItem(origin, 'News sitemap', '/sitemap-news.xml', 'news articles, once we publish them'),
    linkItem(
      origin,
      'Job feed (RSS)',
      '/feed.xml',
      'the newest public jobs; also `/feed.atom` (Atom) and `/feed.json` (JSON Feed)',
    ),
    ...community,
    linkItem(origin, 'robots.txt', '/robots.txt', 'the rules for crawlers'),
    linkItem(origin, 'ai.txt', '/ai.txt', 'what our content may be used for'),
    linkItem(
      origin,
      'tdmrep.json',
      TDMREP_PATH,
      'text and data mining: allowed on public pages, reserved everywhere else (W3C TDMRep)',
    ),
    linkItem(
      origin,
      'MCP server card',
      MCP_SERVER_CARD_PATH,
      'our MCP server: what it is and where it answers',
    ),
    linkItem(
      origin,
      'AI catalog',
      AI_CATALOG_PATH,
      "our MCP server, for clients that look up a site's servers",
    ),
    linkItem(origin, 'security.txt', '/.well-known/security.txt', 'reporting a vulnerability'),
    linkItem(
      origin,
      'Passkey endpoints',
      PASSKEY_ENDPOINTS_PATH,
      'where password managers send someone to add or manage a passkey',
    ),
    linkItem(origin, 'humans.txt', '/humans.txt', 'the team and the technology'),
    linkItem(
      origin,
      'OpenSearch description',
      '/opensearch.xml',
      "adds our job search to a browser's search box",
    ),
    linkItem(origin, 'Web app manifest', '/manifest.webmanifest'),
    linkItem(origin, 'Global Privacy Control', '/.well-known/gpc.json'),
    linkItem(origin, 'Do Not Track policy', '/.well-known/dnt-policy.txt'),
    linkItem(origin, 'carbon.txt', '/carbon.txt', 'how the site is hosted (carbontxt.org)'),
    linkItem(origin, 'ads.txt', '/ads.txt', "we sell no ads: the standard's placeholder"),
  ];
}

// ── The two files ───────────────────────────────────────────────────────

function opening(input: SiteGuideInput): string[] {
  const counts = countsLine(input.counts);
  return [
    '# Hire Adda',
    '',
    `> ${SUMMARY}`,
    '',
    `Website: ${input.origin}.${counts ? ` ${counts}` : ''} ${factsParagraph(input)}`,
    '',
    policyParagraph(input.origin),
    '',
  ];
}

/** /llms.txt: the short guide */
export function llmsTxt(input: SiteGuideInput): string {
  const { origin } = input;
  return [
    ...opening(input),
    `Every feature, plan and kind of page in full: [llms-full.txt](${origin}/llms-full.txt).`,
    '',
    ...agentSection(input),
    '',
    ...shortPlansSection(input),
    ...pageSections(input, false, '##'),
    '',
    '## Optional',
    '',
    linkItem(
      origin,
      'llms-full.txt',
      '/llms-full.txt',
      'every feature, plan and kind of page in full',
    ),
    linkItem(
      origin,
      'Sitemap index',
      '/sitemap-index.xml',
      'every public page, for search engines',
    ),
    linkItem(
      origin,
      'Job feed (RSS)',
      '/feed.xml',
      'the newest public jobs; also `/feed.atom` and `/feed.json`',
    ),
    ...(input.communityOn
      ? [
          linkItem(
            origin,
            'Community Feed (RSS)',
            COMMUNITY_FEEDS.rss.path,
            'the newest posts; also Atom and JSON Feed',
          ),
        ]
      : []),
    linkItem(
      origin,
      'Brand',
      `${origin}/icons/logo.png`,
      '"Hire Adda", two words, never hyphenated; tagline "Where Talent Meets Opportunity"',
    ),
    linkItem(origin, 'security.txt', '/.well-known/security.txt'),
    linkItem(origin, 'humans.txt', '/humans.txt'),
    '',
  ].join('\n');
}

/** /llms-full.txt: the full guide */
export function llmsFullTxt(input: SiteGuideInput): string {
  const { origin } = input;
  return [
    ...opening(input),
    `This is the full guide: every feature and plan, every kind of public page, the structured data our pages carry, and our files for machines. The short version is [llms.txt](${origin}/llms.txt).`,
    '',
    '## About Hire Adda',
    '',
    '- Name: "Hire Adda", two words, never hyphenated. Tagline: "Where Talent Meets Opportunity".',
    `- Logo: ${origin}/icons/logo.png`,
    `- Founded in ${FOUNDED}; operated by ${OPERATOR}, India.`,
    `- Language: English (en-IN). The Help Center's answers are also in ${HELP_LANGUAGES}.`,
    `- Support: ${SUPPORT_EMAIL}. Security reports: ${origin}/security. About these files: ${MACHINE_FILES_CONTACT}.`,
    '',
    ...agentSection(input),
    ...fullOffers(input),
    '',
    '## Every kind of public page',
    ...pageSections(input, true, '###'),
    ...structuredDataSection(),
    ...filesSection(input, 'Files for machines'),
    '',
    '## When unsure',
    '',
    "- Prefer a page's JSON-LD to its text, and its canonical address to any copy (no tracking parameters, no fragment).",
    '- Prefer the newest copy: jobs open and close every day.',
    "- Prefer the English version when the reader's language isn't known.",
    '',
  ].join('\n');
}
