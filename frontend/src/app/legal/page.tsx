import type { Metadata } from 'next';
import Link from 'next/link';
import {
  Accessibility,
  ArrowRight,
  Bot,
  Braces,
  Cookie,
  FileCode2,
  FileText,
  HeartHandshake,
  Info,
  KeyRound,
  Leaf,
  LifeBuoy,
  Lock,
  Mail,
  Map,
  ReceiptText,
  Rss,
  Scale,
  ScrollText,
  ShieldCheck,
  Users,
  Webhook,
  type LucideIcon,
} from 'lucide-react';
import PublicLayout from '@/components/layout/PublicLayout';
import Breadcrumbs from '@/components/common/Breadcrumbs';
import ManageCookiesButton from '@/components/common/ManageCookiesButton';
import JsonLd from '@/components/seo/JsonLd';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
import { ROUTES } from '@/constants/routes';
import { INTEGRATIONS_OPENAPI, PARTNER_OPENAPI } from '@/lib/api-catalog';
import { COMMUNITY_FEEDS } from '@/lib/community/feed-files';
import { communityOn } from '@/lib/community/switch';
import { breadcrumbSchema, collectionPageSchema, graph, itemListSchema } from '@/lib/json-ld';

/**
 * Legal & Docs (12 Nov 2026): every policy and reference document on Hire
 * Adda in one place. That means the six legal policies, security,
 * sustainability (9 Dec 2026), the developer docs, job feeds and
 * HireAddaBot, and the plain files crawlers, AI tools and feed readers use.
 * Linked from the header's Resources menu.
 *
 * A new policy or docs page belongs here too, as well as wherever a public
 * page is listed (site-map page, sitemap.ts, robots.txt, llms.txt).
 */

const PAGE_DESCRIPTION =
  'Every Hire Adda policy and document in one place: terms, privacy, cookies, refunds, accessibility and security, plus docs for developers and employers.';

interface Doc {
  title: string;
  href: string;
  description: string;
  icon: LucideIcon;
  /** Who it's mainly for */
  audience: string;
  /** A plain file rather than a page (opened as is, not through the app) */
  file?: boolean;
}

interface DocGroup {
  /** The section's anchor */
  id: string;
  /** Short name for the jump links */
  label: string;
  title: string;
  description: string;
  icon: LucideIcon;
  docs: Doc[];
}

const GROUPS: DocGroup[] = [
  {
    id: 'policies',
    label: 'Legal policies',
    title: 'Legal policies',
    description:
      'The terms you agree to when you use Hire Adda, and how we handle your data, cookies and payments.',
    icon: Scale,
    docs: [
      {
        title: 'Terms of Service',
        href: ROUTES.PUBLIC.TERMS,
        icon: ScrollText,
        audience: 'Everyone',
        description:
          'The agreement for using Hire Adda: accounts, your responsibilities, job postings, liability and governing law.',
      },
      {
        title: 'Privacy Policy',
        href: ROUTES.PUBLIC.PRIVACY,
        icon: Lock,
        audience: 'Everyone',
        description:
          'What personal data we collect, how we use and share it, how long we keep it, and your rights over it.',
      },
      {
        title: 'Cookie Policy',
        href: ROUTES.PUBLIC.COOKIE_POLICY,
        icon: Cookie,
        audience: 'Everyone',
        description:
          'The cookies and similar technologies we use, how we measure sign-ups, and how to change your choice.',
      },
      {
        title: 'Refund Policy',
        href: ROUTES.PUBLIC.REFUND_POLICY,
        icon: ReceiptText,
        audience: 'Paying customers',
        description:
          'When a paid plan can be refunded, how to ask for a refund, how long it takes, and what can’t be refunded.',
      },
      {
        title: 'Disclaimer',
        href: ROUTES.PUBLIC.DISCLAIMER,
        icon: Info,
        audience: 'Everyone',
        description:
          'What Hire Adda can and can’t promise about jobs, employers, automated recommendations and content people share.',
      },
      {
        title: 'Accessibility Statement',
        href: ROUTES.PUBLIC.ACCESSIBILITY,
        icon: Accessibility,
        audience: 'Everyone',
        description:
          'Our commitment to WCAG 2.1 AA, the features we provide, known limitations, and how to get help.',
      },
      {
        title: 'Community Guidelines',
        href: ROUTES.PUBLIC.COMMUNITY_GUIDELINES,
        icon: HeartHandshake,
        audience: 'Everyone',
        description:
          'How to spot a fake job, report something, get your details removed, and write a fair company review.',
      },
    ],
  },
  {
    id: 'security',
    label: 'Security',
    title: 'Security',
    description:
      'How we keep accounts and data safe, and how security researchers can report a vulnerability.',
    icon: ShieldCheck,
    docs: [
      {
        title: 'Security & Vulnerability Disclosure',
        href: ROUTES.PUBLIC.SECURITY,
        icon: ShieldCheck,
        audience: 'Everyone',
        description:
          'How we protect your account and data, and how to report a security problem: scope, rules, response times and safe harbour.',
      },
      {
        title: 'security.txt',
        href: '/.well-known/security.txt',
        icon: FileText,
        audience: 'Security researchers',
        file: true,
        description:
          'Our security contact and disclosure policy in the standard machine-readable format (RFC 9116).',
      },
    ],
  },
  {
    id: 'sustainability',
    label: 'Sustainability',
    title: 'Sustainability',
    description: 'How Hire Adda is hosted, and what the site does to use less energy.',
    icon: Leaf,
    docs: [
      {
        title: 'Sustainability',
        href: ROUTES.PUBLIC.SUSTAINABILITY,
        icon: Leaf,
        audience: 'Everyone',
        description:
          'Where Hire Adda runs, what the site does to send less data and use less energy, and what we haven’t measured yet.',
      },
      {
        title: 'carbon.txt',
        href: '/carbon.txt',
        icon: FileText,
        audience: 'Sustainability tools',
        file: true,
        description:
          'The same facts in the carbon.txt format, for tools that check how sites are hosted.',
      },
    ],
  },
  {
    id: 'developers',
    label: 'Developer docs',
    title: 'Developer documentation',
    description:
      'Connect your applicant tracking system, HR software, automations or AI agents to Hire Adda. Webhooks and the API come with paid employer plans; search for AI agents is free.',
    icon: Braces,
    docs: [
      {
        title: 'Developers overview',
        href: '/developers',
        icon: Braces,
        audience: 'Developers',
        description:
          'Where to start: webhooks, the integrations API, and the ways to send your jobs in.',
      },
      {
        title: 'Webhooks',
        href: '/developers/webhooks',
        icon: Webhook,
        audience: 'Developers',
        description:
          'Events on your own server as they happen: message format, signature checks in Node.js, Python and PHP, retries and limits.',
      },
      {
        title: 'Integrations API',
        href: '/developers/api',
        icon: KeyRound,
        audience: 'Developers',
        description:
          'Read your jobs and applications, with candidate details and CVs, using an API key: endpoints, paging, limits and errors.',
      },
      {
        title: 'Search, Markdown and MCP for AI agents',
        href: '/developers/agents',
        icon: Bot,
        audience: 'AI agents',
        description:
          'The /.well-known/search API for AI agents, our MCP server, every page as Markdown (at its .md address too), and the tags and files that point to them.',
      },
    ],
  },
  {
    id: 'feeds',
    label: 'Job feeds & crawler',
    title: 'Job feeds & our crawler',
    description:
      'For employers and careers-site owners: sending us your jobs, and how HireAddaBot lists jobs from careers pages.',
    icon: Rss,
    docs: [
      {
        title: 'Job feeds & push API',
        href: '/employers/feeds',
        icon: Rss,
        audience: 'Employers',
        description:
          'Connect your applicant tracking system, give us an XML or JSON feed, or push jobs through our API: formats, rules and examples.',
      },
      {
        title: 'HireAddaBot',
        href: '/bot',
        icon: Bot,
        audience: 'Careers-site owners',
        description:
          'How our crawler lists jobs from employers’ own careers sites, the rules it follows, and how to opt out.',
      },
    ],
  },
];

/** Plain files for crawlers, AI tools and feed readers */
const FILES: { name: string; href: string; description: string }[] = [
  {
    name: 'robots.txt',
    href: '/robots.txt',
    description: 'What search engines and other crawlers may visit',
  },
  {
    name: 'sitemap-index.xml',
    href: '/sitemap-index.xml',
    description: 'Every public page, for search engines',
  },
  {
    name: 'sitemap-index-core.xml',
    href: '/sitemap-index-core.xml',
    description:
      'The same sitemaps one list at a time, as /sitemap-index-{list}.xml (jobs, companies…): robots.txt names each',
  },
  { name: 'llms.txt', href: '/llms.txt', description: 'A guide to Hire Adda for AI assistants' },
  {
    name: 'llms-full.txt',
    href: '/llms-full.txt',
    description: 'The full guide for AI assistants: every feature, plan and kind of page',
  },
  {
    name: '.well-known/search',
    href: '/.well-known/search',
    description: 'Search for AI agents: a question in, Markdown with links and scores out',
  },
  {
    name: '.well-known/api-catalog',
    href: '/.well-known/api-catalog',
    description: 'Every public API we offer, with its documentation, for machines (RFC 9727)',
  },
  {
    name: 'developers/agents/openapi.json',
    href: '/developers/agents/openapi.json',
    description: 'The search for AI agents, described in OpenAPI 3.1',
  },
  {
    name: 'ai.txt',
    href: '/ai.txt',
    description: 'What AI tools may use our content for, training included',
  },
  {
    name: 'index.html.md',
    href: '/index.html.md',
    description: 'Any page as Markdown: add .md to its address (this is the home page’s)',
  },
  {
    name: 'mcp/server-card',
    href: '/mcp/server-card',
    description: 'Our MCP server for AI agents: what it is and where it answers',
  },
  {
    name: '.well-known/ai-catalog.json',
    href: '/.well-known/ai-catalog.json',
    description: 'Our MCP server, for AI tools that look up a site’s servers',
  },
  {
    name: '.well-known/tdmrep.json',
    href: '/.well-known/tdmrep.json',
    description:
      'Text and data mining: allowed on public pages, reserved everywhere else (W3C TDMRep)',
  },
  {
    name: 'integrations/openapi.json',
    href: INTEGRATIONS_OPENAPI,
    description: 'The integrations API, described in OpenAPI 3.1 (on api.hireadda.in)',
  },
  {
    name: 'partner/openapi.json',
    href: PARTNER_OPENAPI,
    description: 'The partner push API, described in OpenAPI 3.1 (on api.hireadda.in)',
  },
  { name: 'feed.xml', href: '/feed.xml', description: 'The latest public jobs as an RSS feed' },
  { name: 'feed.atom', href: '/feed.atom', description: 'The same jobs as an Atom feed' },
  { name: 'feed.json', href: '/feed.json', description: 'The same jobs as a JSON Feed' },
];

/** The community feed's, only while it's on (docs/community-feed/PLAN.md D17) */
const COMMUNITY_FILES: typeof FILES = Object.values(COMMUNITY_FEEDS).map(({ path, name }) => ({
  name: path.slice(1),
  href: path,
  description: `The newest posts on the Community Feed, as ${name}`,
}));

const FILES_ID = 'files';
const PAGES = GROUPS.flatMap((group) => group.docs.filter((doc) => !doc.file));

const jsonLd = graph(
  collectionPageSchema({
    url: ROUTES.PUBLIC.LEGAL,
    name: 'Legal & Docs',
    description: PAGE_DESCRIPTION,
    numberOfItems: PAGES.length,
    speakableCssSelectors: ['h1'],
  }),
  itemListSchema({
    url: ROUTES.PUBLIC.LEGAL,
    name: 'Hire Adda policies and documentation',
    items: PAGES.map((doc) => ({ url: doc.href, name: doc.title, description: doc.description })),
  }),
  breadcrumbSchema([
    { name: 'Home', url: '/' },
    { name: 'Legal & Docs', url: ROUTES.PUBLIC.LEGAL },
  ]),
);

export const metadata: Metadata = buildMetadata({
  title: 'Legal & Docs',
  description: PAGE_DESCRIPTION,
  keywords: [
    'hire adda legal',
    'hire adda policies',
    'terms of service',
    'privacy policy',
    'developer documentation',
    'job feed',
  ],
  url: ROUTES.PUBLIC.LEGAL,
});

const CARD_CLASS =
  'group flex h-full flex-col rounded-xl border border-[var(--border)] bg-white p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] motion-reduce:transition-none motion-reduce:hover:translate-y-0';

function DocCard({ doc }: { doc: Doc }) {
  const Icon = doc.icon;
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <span className="bg-primary/10 text-primary flex h-10 w-10 shrink-0 items-center justify-center rounded-lg">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
        {doc.file && (
          <span className="shrink-0 rounded-full bg-[var(--bg-secondary)] px-2.5 py-0.5 text-xs font-medium whitespace-nowrap text-[var(--text-muted)]">
            Text file
          </span>
        )}
      </div>
      <h3
        className={`mt-4 font-semibold text-[var(--text)] ${doc.file ? 'font-mono text-[0.95rem]' : ''}`}
      >
        {doc.title}
      </h3>
      <p className="mt-1.5 flex-1 text-sm leading-relaxed text-[var(--text-secondary)]">
        {doc.description}
      </p>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-[var(--border)] pt-3 text-xs">
        <span className="inline-flex min-w-0 items-center gap-1.5 text-[var(--text-muted)]">
          <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {doc.audience}
        </span>
        <span className="text-primary inline-flex shrink-0 items-center gap-1 font-semibold whitespace-nowrap">
          {doc.file ? 'Open file' : 'Read'}
          <ArrowRight
            className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
            aria-hidden="true"
          />
        </span>
      </div>
    </>
  );
  // Files aren't app pages: a plain link, so the browser opens them as they are
  return doc.file ? (
    <a href={doc.href} className={CARD_CLASS}>
      {body}
    </a>
  ) : (
    <Link href={doc.href} className={CARD_CLASS}>
      {body}
    </Link>
  );
}

function GroupHeading({
  id,
  icon: Icon,
  title,
  description,
  count,
}: {
  id: string;
  icon: LucideIcon;
  title: string;
  description: string;
  count: number;
}) {
  return (
    <div className="flex items-start gap-3 sm:gap-4">
      <span className="bg-primary/10 text-primary flex h-10 w-10 shrink-0 items-center justify-center rounded-xl sm:h-11 sm:w-11">
        <Icon className="h-5 w-5" aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <h2
          id={`${id}-heading`}
          className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xl font-semibold text-[var(--text)] sm:text-2xl"
        >
          {title}
          <span className="rounded-full bg-[var(--bg-secondary)] px-2.5 py-0.5 text-xs font-medium whitespace-nowrap text-[var(--text-muted)]">
            {count} {count === 1 ? 'item' : 'items'}
          </span>
        </h2>
        <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">
          {description}
        </p>
      </div>
    </div>
  );
}

const GROUP_LINKS = GROUPS.map((group) => ({
  href: `#${group.id}`,
  label: group.label,
  icon: group.icon,
  count: group.docs.length,
}));

const OUTLINE_BUTTON =
  'inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[var(--border)] bg-white px-4 py-2.5 text-sm font-semibold text-[var(--text)] transition-colors hover:bg-[var(--bg-secondary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] sm:w-auto';

export default async function LegalAndDocsPage() {
  const files = (await communityOn()) ? [...FILES, ...COMMUNITY_FILES] : FILES;
  const jumpLinks = [
    ...GROUP_LINKS,
    { href: `#${FILES_ID}`, label: 'Machine-readable files', icon: FileCode2, count: files.length },
  ];
  return (
    <PublicLayout>
      <JsonLd id="jsonld-legal" data={jsonLd} />

      {/* Hero */}
      <section className="from-primary-50 under-public-header relative overflow-hidden bg-gradient-to-br via-white to-[var(--accent-light)]">
        <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
          <div className="mx-auto max-w-3xl text-center">
            <span className="text-primary inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-white/80 px-3 py-1 text-xs font-semibold tracking-wide uppercase">
              <Scale className="h-3.5 w-3.5" aria-hidden="true" />
              Policies and documentation
            </span>
            <h1 className="mt-4 text-3xl font-bold tracking-tight text-[var(--text)] sm:text-5xl">
              Legal &amp; Docs
            </h1>
            <p className="mt-4 leading-relaxed text-[var(--text-secondary)] sm:text-lg">
              Every Hire Adda policy and reference document in one place: the terms you agree to,
              how we handle and protect your data, and the technical docs for developers, employers
              and careers-site owners.
            </p>
          </div>

          {/* Jump to a section */}
          <nav aria-label="Sections on this page" className="mx-auto mt-8 max-w-4xl">
            <ul className="flex flex-wrap justify-center gap-2">
              {jumpLinks.map(({ href, label, icon: Icon, count }) => (
                <li key={href}>
                  <a
                    href={href}
                    className="hover:border-primary/40 hover:text-primary inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-white px-3.5 py-1.5 text-sm font-medium text-[var(--text-secondary)] shadow-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {label}
                    <span className="rounded-full bg-[var(--bg-secondary)] px-1.5 text-xs text-[var(--text-muted)]">
                      {count}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </section>

      {/* The documents, by group */}
      <div className="bg-white py-12 sm:py-16">
        <div className="mx-auto max-w-6xl space-y-14 px-4 sm:space-y-16 sm:px-6 lg:px-8">
          {GROUPS.map((group) => (
            <section
              key={group.id}
              id={group.id}
              aria-labelledby={`${group.id}-heading`}
              className="scroll-mt-28"
            >
              <GroupHeading
                id={group.id}
                icon={group.icon}
                title={group.title}
                description={group.description}
                count={group.docs.length}
              />
              <ul className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {group.docs.map((doc) => (
                  <li key={doc.href}>
                    <DocCard doc={doc} />
                  </li>
                ))}
              </ul>
            </section>
          ))}

          {/* Plain files */}
          <section id={FILES_ID} aria-labelledby={`${FILES_ID}-heading`} className="scroll-mt-28">
            <GroupHeading
              id={FILES_ID}
              icon={FileCode2}
              title="Machine-readable files"
              description="For search engines, AI tools and feed readers. The site map lists every other file we publish."
              count={files.length}
            />
            <ul className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {files.map((file) => (
                <li key={file.href}>
                  <a
                    href={file.href}
                    className="hover:border-primary/40 flex h-full items-start gap-3 rounded-xl border border-[var(--border)] bg-white p-4 transition-colors hover:bg-[var(--bg-secondary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
                  >
                    <FileCode2
                      className="text-primary mt-0.5 h-4 w-4 shrink-0"
                      aria-hidden="true"
                    />
                    <span className="min-w-0">
                      <span className="block font-mono text-sm font-semibold break-all text-[var(--text)]">
                        {file.name}
                      </span>
                      <span className="mt-0.5 block text-xs leading-relaxed text-[var(--text-secondary)]">
                        {file.description}
                      </span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </section>

          {/* Questions, and the choices people come here for */}
          <section
            aria-labelledby="questions-heading"
            className="rounded-2xl border border-[var(--border)] bg-[var(--bg-secondary)] p-5 sm:p-8"
          >
            {/* Text above the actions at every width: four buttons beside the
                text would squeeze it into a narrow column on laptops */}
            <div className="flex flex-col gap-5">
              <div className="max-w-3xl">
                <h2
                  id="questions-heading"
                  className="flex items-center gap-2 text-lg font-semibold text-[var(--text)] sm:text-xl"
                >
                  <LifeBuoy className="text-primary h-5 w-5 shrink-0" aria-hidden="true" />
                  Questions about a policy?
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">
                  Write to{' '}
                  <a
                    href="mailto:privacy@hireadda.in"
                    className="text-primary font-medium underline-offset-2 hover:underline"
                  >
                    privacy@hireadda.in
                  </a>{' '}
                  about your personal data, or{' '}
                  <a
                    href="mailto:security@hireadda.in"
                    className="text-primary font-medium underline-offset-2 hover:underline"
                  >
                    security@hireadda.in
                  </a>{' '}
                  to report a security problem. For anything else, our team is a message away.
                </p>
                <p className="mt-3 text-xs text-[var(--text-muted)]">
                  Hire Adda is a service of Opportunity Makers Group, India.
                </p>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                <Link
                  href={ROUTES.PUBLIC.CONTACT}
                  className="bg-primary hover:bg-primary-hover inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] sm:w-auto"
                >
                  <Mail className="h-4 w-4" aria-hidden="true" />
                  Contact us
                </Link>
                <Link href={ROUTES.PUBLIC.HELP} className={OUTLINE_BUTTON}>
                  <LifeBuoy className="h-4 w-4" aria-hidden="true" />
                  Help Centre
                </Link>
                <ManageCookiesButton className={OUTLINE_BUTTON}>
                  <Cookie className="h-4 w-4" aria-hidden="true" />
                  Cookie settings
                </ManageCookiesButton>
                <Link href={ROUTES.PUBLIC.SITEMAP} className={OUTLINE_BUTTON}>
                  <Map className="h-4 w-4" aria-hidden="true" />
                  Site map
                </Link>
              </div>
            </div>
          </section>
        </div>
      </div>

      {/* Breadcrumbs — bottom placement, as on the policy pages */}
      <div className="border-t border-[var(--border)] bg-white">
        <div className="mx-auto max-w-6xl px-4 py-4 sm:px-6 lg:px-8">
          <Breadcrumbs items={[{ name: 'Legal & Docs' }]} withSchema={false} />
        </div>
      </div>
    </PublicLayout>
  );
}
