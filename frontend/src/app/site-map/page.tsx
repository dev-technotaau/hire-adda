import Breadcrumbs from '@/components/common/Breadcrumbs';
import PublicLayout from '@/components/layout/PublicLayout';
import JsonLd from '@/components/seo/JsonLd';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
import Tooltip from '@/components/ui/Tooltip';
import {
  breadcrumbSchema,
  graph,
  itemListSchema,
  siteNavigationSchema,
  webPageSchema,
} from '@/lib/json-ld';
import {
  Briefcase,
  Building2,
  FileText,
  Gauge,
  Globe,
  Home,
  Info,
  KeyRound,
  LifeBuoy,
  Lock,
  LogIn,
  Mail,
  Map,
  Megaphone,
  Newspaper,
  Radio,
  Rss,
  Scale,
  ScrollText,
  Search,
  Settings2,
  ShieldCheck,
  Star,
  Tag,
  Users,
  UserPlus,
} from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { INTEGRATIONS_OPENAPI, PARTNER_OPENAPI } from '@/lib/api-catalog';
import { COMMUNITY_FEEDS } from '@/lib/community/feed-files';
import { communityOn } from '@/lib/community/switch';
import { fetchLandingFeed, landingLabel, type JobLanding } from '@/lib/job-landings';
import { fetchFirstCompanies } from '@/lib/company-landing-list';
import { fetchCompanyLandingLinks, fetchVendorPlaceLinks, type SiteLink } from '@/lib/site-lists';
import { fetchVendorList, VENDOR_PAGE_SIZE } from '@/lib/vendor-public';

export const metadata: Metadata = buildMetadata({
  title: 'Site Map',
  description:
    'Complete site map of Hire Adda — every public page on the site in one place. Browse jobs, companies, reviews, vendors, pricing, legal pages, feeds, and crawler resources.',
  keywords: ['hire adda site map', 'sitemap', 'all pages', 'site index', 'navigation'],
  url: '/site-map',
});

type LinkItem = {
  label: string;
  href: string;
  description: string;
  external?: boolean;
  /**
   * private: a dashboard page (sign-in needed; robots.txt keeps crawlers
   * out), shown as text, not a link (5 Dec 2026: 24 links search engines may
   * not follow). pattern: an address's shape, shown as text too: its example
   * address is no real page (they were links to pages that don't exist,
   * /companies/example-company and the like).
   */
  badge?: 'private' | 'raw' | 'pattern';
  /** A sign-in page: linked for people, `nofollow` for search engines (it isn't indexed) */
  nofollow?: boolean;
};

type Section = {
  icon: typeof Home;
  title: string;
  accent: string;
  description: string;
  links: LinkItem[];
};

const SECTIONS: Section[] = [
  {
    icon: Home,
    title: 'Main',
    accent: 'text-primary bg-primary-light',
    description: 'Core public pages — what the site is and how to reach us.',
    links: [
      { label: 'Home', href: '/', description: 'Landing page and search entry' },
      { label: 'About', href: '/about', description: 'Mission, story, team and values' },
      { label: 'Contact', href: '/contact', description: 'Reach the support team' },
      {
        label: 'Hiring enquiry',
        href: '/hiring-enquiry',
        description: 'Employers: talk to our hiring team',
      },
      { label: 'Help & FAQ', href: '/help', description: 'Answers to common questions' },
    ],
  },
  {
    icon: Search,
    title: 'Browse Jobs',
    accent: 'text-primary bg-primary-light',
    description:
      'Public job board surfaces — open to guests and authenticated candidates alike. Curated landings rank well for "{role} jobs in {city}" queries.',
    links: [
      { label: 'All Jobs', href: '/jobs', description: 'Public job board with filters and search' },
      {
        label: 'Job Posting',
        href: '/jobs/frontend-developer-a1b2c3d4',
        description: 'Pattern: /jobs/{title}-{id} — one job, its details and how to apply',
        badge: 'pattern',
      },
      {
        label: 'In-demand Jobs',
        href: '/jobs/work-from-home',
        description:
          'Pattern: /jobs/{set} — e.g. /jobs/work-from-home, /jobs/remote-jobs, /jobs/internship',
        badge: 'pattern',
      },
      {
        label: 'Jobs by City',
        href: '/jobs/in/bengaluru',
        description: 'Pattern: /jobs/in/{city} — e.g. /jobs/in/bengaluru, /jobs/in/delhi',
        badge: 'pattern',
      },
      {
        label: 'Jobs by Role + City',
        href: '/jobs/software-developer-jobs-in-noida',
        description: 'Pattern: /jobs/{role}-jobs-in-{city} — long-tail SEO landings',
        badge: 'pattern',
      },
      {
        label: 'Jobs by Role + Experience',
        href: '/jobs/data-scientist-jobs-for-5-years-experience',
        description: 'Pattern: /jobs/{role}-jobs-for-{n}-years-experience',
        badge: 'pattern',
      },
      {
        label: 'Jobs by Category',
        href: '/jobs/category/it',
        description: 'Pattern: /jobs/category/{kebab}',
        badge: 'pattern',
      },
      {
        label: 'Jobs by Department',
        href: '/jobs/department/sales',
        description: 'Pattern: /jobs/department/{kebab}',
        badge: 'pattern',
      },
      {
        label: 'Jobs by Qualification',
        href: '/jobs/qualification/btech',
        description: 'Pattern: /jobs/qualification/{kebab}',
        badge: 'pattern',
      },
      {
        label: 'Jobs by Collection',
        href: '/jobs/collection/entry-level-jobs',
        description: 'Pattern: /jobs/collection/{kebab} — curated thematic sets',
        badge: 'pattern',
      },
    ],
  },
  {
    icon: Building2,
    title: 'Browse Companies',
    accent: 'text-secondary bg-secondary-light',
    description:
      'Public company directory — verified employers with open jobs, reviews, and culture pages.',
    links: [
      {
        label: 'All Companies',
        href: '/companies',
        description: 'Public verified-employer index with industry + city filters',
      },
      {
        label: 'Company Profile',
        href: '/companies/example-company',
        description: 'Pattern: /companies/{slug} — full profile + jobs + reviews',
        badge: 'pattern',
      },
      {
        label: 'Companies by City',
        href: '/companies/in/bangalore',
        description: 'Pattern: /companies/in/{city} — geo-segmented company landings',
        badge: 'pattern',
      },
      {
        label: 'Companies by Industry',
        href: '/companies/industry/saas',
        description: 'Pattern: /companies/industry/{kebab} — industry-segmented landings',
        badge: 'pattern',
      },
      {
        label: 'Companies by Category',
        href: '/companies/category/banking',
        description: 'Pattern: /companies/category/{kebab} — curated industry segments',
        badge: 'pattern',
      },
      {
        label: 'Companies by Collection',
        href: '/companies/collection/hiring-now',
        description: 'Pattern: /companies/collection/{kebab} — curated company sets',
        badge: 'pattern',
      },
      {
        label: 'Legacy Company Profile',
        href: '/company/abc123',
        description:
          'Pattern: /company/{id} — pre-slug fallback that adapts to auth state. Public-readable.',
        badge: 'pattern',
      },
    ],
  },
  {
    icon: Star,
    title: 'Reviews & Ratings',
    accent: 'text-warning bg-warning-light',
    description:
      'Anonymous-friendly company reviews. Anyone can rate (single submission per company per user / fingerprint).',
    links: [
      {
        label: 'Company Reviews Page',
        href: '/companies/example-company/reviews',
        description:
          'Pattern: /companies/{slug}/reviews — overall rating, criteria, demographics, filters',
        badge: 'pattern',
      },
      {
        label: 'Write a Review',
        href: '/reviews/write',
        description: 'Standalone form — search any Hire Adda company and rate it',
      },
      {
        label: 'Write Review for Company',
        href: '/companies/example-company/reviews/write',
        description: 'Pattern: /companies/{slug}/reviews/write — pre-filled by slug',
        badge: 'pattern',
      },
    ],
  },
  {
    icon: Globe,
    title: 'Vendors / Recruitment Agencies',
    accent: 'text-info bg-info-light',
    description:
      'Public vendor directory + per-vendor profile pages. Listings come from employers with the Vendor Connect add-on; their tools live in the employer dashboard.',
    links: [
      {
        label: 'Browse Vendors',
        href: '/vendors',
        description: 'Public directory of recruitment agencies and consultancies',
      },
      {
        label: 'Vendor Profile',
        href: '/vendors/example-agency',
        description: 'Pattern: /vendors/{slug} — agency profile with industries + leads',
        badge: 'pattern',
      },
    ],
  },
  {
    icon: Tag,
    title: 'Pricing & Plans',
    accent: 'text-primary bg-primary-light',
    description:
      'All plans for employers and candidates — including the Vendor Connect employer add-on. Start free or pick the plan that fits your stage.',
    links: [
      {
        label: 'All Plans',
        href: '/pricing',
        description: 'Side-by-side comparison across every audience',
      },
      {
        label: 'Employer Pricing',
        href: '/pricing/employer',
        description: 'Job posts, CV database, enterprise & assisted hiring',
      },
      {
        label: 'Candidate Pricing',
        href: '/pricing/candidate',
        description: 'Match Coach, instant alerts, verified badge & top visibility',
      },
      {
        label: 'Per-plan Detail',
        href: '/pricing/employer-standard',
        description: 'Pattern: /pricing/{slug} — full feature breakdown + offer',
        badge: 'pattern',
      },
      {
        label: 'Enterprise Quote — Contact Sales',
        href: '/billing/quote',
        description:
          'Custom CV access plans for 1000+ unlocks, multi-user seats and dedicated support — 24h response',
      },
      {
        label: 'Assisted Hiring Quote',
        href: '/billing/quote/assisted-hiring',
        description:
          'Tell us your roles, vacancies and levels: matched candidates for each, priced to your need — 24h response',
      },
    ],
  },
  {
    icon: LogIn,
    title: 'Get Started',
    accent: 'text-success bg-success-light',
    description: 'Sign in or create an account to unlock the platform.',
    links: [
      {
        label: 'Login (chooser)',
        href: '/auth/login',
        description: 'Pick your role',
        nofollow: true,
      },
      {
        label: 'Candidate Login',
        href: '/auth/login/candidate',
        description: 'Job seekers',
        nofollow: true,
      },
      {
        label: 'Employer Login',
        href: '/auth/login/employer',
        description: 'Companies hiring',
        nofollow: true,
      },
      {
        label: 'Register (chooser)',
        href: '/auth/register',
        description: 'Pick your role',
        nofollow: true,
      },
      {
        label: 'Candidate Register',
        href: '/auth/register/candidate',
        description: 'New job seekers',
        nofollow: true,
      },
      {
        label: 'Employer Register',
        href: '/auth/register/employer',
        description: 'Companies hiring',
        nofollow: true,
      },
      {
        label: 'Forgot Password',
        href: '/auth/forgot-password',
        description: 'Reset via email link',
        nofollow: true,
      },
    ],
  },
  {
    icon: Users,
    title: 'For Candidates',
    accent: 'text-secondary bg-secondary-light',
    description:
      'What a candidate can do once signed in: sign in from Get Started above to open them.',
    links: [
      {
        label: 'Candidate Dashboard',
        href: '/candidate',
        description: 'Overview of applications, saved jobs and recommendations',
        badge: 'private',
      },
      {
        label: 'Job Search',
        href: '/candidate/jobs',
        description: 'Find and apply to jobs with smart filters',
        badge: 'private',
      },
      {
        label: 'Profile',
        href: '/candidate/profile',
        description: 'Edit your professional profile and resume',
        badge: 'private',
      },
      {
        label: 'Resume Builder',
        href: '/candidate/resume-builder',
        description: 'Design your resume from your profile: 15 templates, live preview, PDF',
        badge: 'private',
      },
      {
        label: 'Applications',
        href: '/candidate/applications',
        description: 'Track submitted applications and their status',
        badge: 'private',
      },
      {
        label: 'Following',
        href: '/candidate/following',
        description: 'Companies you follow — new-job alerts + activity feed',
        badge: 'private',
      },
      {
        label: 'My Reviews',
        href: '/candidate/reviews',
        description: 'Your submitted reviews + moderation status',
        badge: 'private',
      },
      {
        label: 'Recommendations',
        href: '/candidate/recommendations',
        description: 'Jobs ranked by how well they match you',
        badge: 'private',
      },
      {
        label: 'Job Alerts',
        href: '/candidate/job-alerts',
        description: 'Saved searches with email/push notifications',
        badge: 'private',
      },
      {
        label: 'Verification',
        href: '/candidate/verification',
        description: 'Document + employment verification',
        badge: 'private',
      },
    ],
  },
  {
    icon: Briefcase,
    title: 'For Employers',
    accent: 'text-accent bg-accent-light',
    description:
      'Public pages for employers, then what an employer can do once signed in: sign in from Get Started above to open them.',
    links: [
      {
        label: 'Job Feeds & Push API',
        href: '/employers/feeds',
        description: 'Send us your jobs as an XML or JSON feed, or through our API',
      },
      {
        label: 'HireAddaBot',
        href: '/bot',
        description: 'How our crawler reads careers pages, and how to opt out',
      },
      {
        label: 'For Developers',
        href: '/developers',
        description: 'Connect your own systems: webhooks and the integrations API',
      },
      {
        label: 'Webhooks',
        href: '/developers/webhooks',
        description: 'Get your company’s events on your own server as they happen',
      },
      {
        label: 'Integrations API',
        href: '/developers/api',
        description: 'Read your jobs and applications from your own systems',
      },
      {
        label: 'Search, Markdown and MCP for AI Agents',
        href: '/developers/agents',
        description: 'The search API for AI agents, every page as Markdown, and our MCP server',
      },
      {
        label: 'Employer Dashboard',
        href: '/employer',
        description: 'Overview of jobs, applicants and team',
        badge: 'private',
      },
      {
        label: 'Post a Job',
        href: '/employer/jobs/new',
        description: 'Create a new job listing',
        badge: 'private',
      },
      {
        label: 'My Jobs',
        href: '/employer/jobs',
        description: 'Manage your active and closed job posts',
        badge: 'private',
      },
      {
        label: 'Candidates',
        href: '/employer/candidates',
        description: 'Shortlist and review applicants',
        badge: 'private',
      },
      {
        label: 'Company Profile',
        href: '/employer/profile',
        description: 'Edit your company page',
        badge: 'private',
      },
      {
        label: 'Followers',
        href: '/employer/followers',
        description: 'Candidates following your company',
        badge: 'private',
      },
      {
        label: 'Reviews',
        href: '/employer/reviews',
        description: 'Track reviews on your company + KPI dashboard',
        badge: 'private',
      },
      {
        label: 'Team',
        href: '/employer/team',
        description: 'Multi-seat employer team management',
        badge: 'private',
      },
      {
        label: 'Vendor Connect Hub',
        href: '/employer/vendor',
        description: 'Vendor Connect add-on home — leads, profile and job board',
        badge: 'private',
      },
      {
        label: 'Vendor Employer Marketplace',
        href: '/employer/vendor/employers',
        description: 'Every employer on Hire Adda, unlocked with employer connects',
        badge: 'private',
      },
      {
        label: 'Vendor Hiring Job Board',
        href: '/employer/vendor/jobs',
        description: 'Browse hiring requirements posted by other employers',
        badge: 'private',
      },
      {
        label: 'Vendor Lead Inbox',
        href: '/employer/vendor/leads',
        description: 'Hiring requirements routed to your agency',
        badge: 'private',
      },
      {
        label: 'Vendor Profile',
        href: '/employer/vendor/profile',
        description: 'Edit your agency page shown in the public directory',
        badge: 'private',
      },
    ],
  },
  {
    icon: Scale,
    title: 'Legal & Policies',
    accent: 'text-info bg-info-light',
    description: 'Terms that govern your use of Hire Adda and explain how we handle your data.',
    links: [
      {
        label: 'Legal & Docs',
        href: '/legal',
        description: 'Every policy and docs page in one place',
      },
      {
        label: 'Privacy Policy',
        href: '/privacy',
        description: 'How we collect, use and protect your data',
      },
      { label: 'Terms of Service', href: '/terms', description: 'Rules of the road' },
      {
        label: 'Cookie Policy',
        href: '/cookie-policy',
        description: 'What cookies we use and why',
      },
      {
        label: 'Refund Policy',
        href: '/refund-policy',
        description: 'When and how refunds are issued',
      },
      {
        label: 'Accessibility',
        href: '/accessibility',
        description: 'Our commitment to WCAG 2.1 AA',
      },
      {
        label: 'Disclaimer',
        href: '/disclaimer',
        description: 'Limitations of content and liability',
      },
      {
        label: 'Security',
        href: '/security',
        description: 'How we protect you, and how to report a vulnerability',
      },
      {
        label: 'Sustainability',
        href: '/sustainability',
        description: 'How the site is hosted, and what it does to use less energy',
      },
      {
        label: 'Community Guidelines',
        href: '/community-guidelines',
        description: 'Spotting fake jobs, reporting, removing your details, and review rules',
      },
    ],
  },
  {
    icon: Rss,
    title: 'Feeds & Subscriptions',
    accent: 'text-primary bg-primary-light',
    description:
      'Machine-readable feeds of the latest 100 public jobs in three formats — pick whichever your reader supports.',
    links: [
      {
        label: 'RSS 2.0 Feed',
        href: '/feed.xml',
        description: 'Latest 100 jobs in RSS 2.0',
        badge: 'raw',
      },
      {
        label: 'Atom 1.0 Feed',
        href: '/feed.atom',
        description: 'Latest 100 jobs in Atom 1.0 (newer reader spec)',
        badge: 'raw',
      },
      {
        label: 'JSON Feed v1.1',
        href: '/feed.json',
        description: 'Latest 100 jobs in JSON Feed (machine-friendly for AI agents)',
        badge: 'raw',
      },
    ],
  },
  {
    icon: Newspaper,
    title: 'Sitemaps & SEO',
    accent: 'text-[var(--text-secondary)] bg-[var(--bg-tertiary)]',
    description: 'XML sitemaps for search engine discovery — sharded by content type.',
    links: [
      {
        label: 'Sitemap Index',
        href: '/sitemap.xml',
        description: 'Top-level sitemap that references all shards',
        badge: 'raw',
      },
      {
        label: 'Sitemap Indexes by List',
        href: '/sitemap-index-core.xml',
        description:
          'The same shards one list at a time (/sitemap-index-jobs.xml, -companies…), each named in robots.txt',
        badge: 'raw',
      },
      {
        label: 'Google News Sitemap',
        href: '/sitemap-news.xml',
        description: 'Google News-eligible content (≤48h old)',
        badge: 'raw',
      },
      {
        label: 'robots.txt',
        href: '/robots.txt',
        description:
          'Crawler rules for search engines and AI crawlers, and what our content may be used for',
        badge: 'raw',
      },
      {
        label: 'OpenSearch Description',
        href: '/opensearch.xml',
        description: 'Add Hire Adda as a browser search engine',
        badge: 'raw',
      },
    ],
  },
  {
    icon: Radio,
    title: 'AI & LLM Resources',
    accent: 'text-info bg-info-light',
    description:
      'Guides for AI assistants (ChatGPT search, Claude, Perplexity, Gemini, etc.) and what our content may be used for.',
    links: [
      {
        label: 'llms.txt — guide for AI assistants',
        href: '/llms.txt',
        description:
          'What Hire Adda offers, its plans and prices, and its main pages, for AI assistants',
        badge: 'raw',
      },
      {
        label: 'llms-full.txt — the full guide',
        href: '/llms-full.txt',
        description:
          'Every feature and plan, every kind of public page, and the structured data our pages carry',
        badge: 'raw',
      },
      {
        label: 'ai.txt — AI use policy',
        href: '/ai.txt',
        description:
          'What AI tools may use our content for, training included (Spawning ai.txt format)',
        badge: 'raw',
      },
      {
        // Pages at their Markdown addresses (9 Dec 2026, lib/agent/markdown-alias.ts)
        label: 'Pages as Markdown',
        href: '/index.html.md',
        description: 'Any page as Markdown: add .md to its address (the home page’s is this one)',
        badge: 'raw',
      },
      {
        // Our MCP server's card (9 Dec 2026, lib/agent/mcp); the server answers POST at /mcp
        label: 'MCP Server Card',
        href: '/mcp/server-card',
        description: 'Our MCP server for AI agents: what it is and where it answers',
        badge: 'raw',
      },
    ],
  },
  {
    icon: ShieldCheck,
    title: 'Well-Known Files',
    accent: 'text-success bg-success-light',
    description: 'RFC 8615 well-known files for security, privacy, and platform integrations.',
    links: [
      {
        label: 'Security Policy',
        href: '/.well-known/security.txt',
        description: 'How to report a vulnerability',
        badge: 'raw',
      },
      {
        label: 'Change Password',
        href: '/.well-known/change-password',
        description: 'Where password managers send you to change your password',
        badge: 'raw',
      },
      {
        // W3C Passkey Endpoints (9 Dec 2026, lib/well-known.ts)
        label: 'Passkey Endpoints',
        href: '/.well-known/passkey-endpoints',
        description: 'Where password managers send you to add or manage a passkey',
        badge: 'raw',
      },
      {
        label: 'MTA-STS Policy',
        href: '/.well-known/mta-sts.txt',
        description: 'Email transport security policy',
        badge: 'raw',
      },
      {
        label: 'Global Privacy Control',
        href: '/.well-known/gpc.json',
        description: 'CCPA / CPRA / VCDPA compliance signal',
        badge: 'raw',
      },
      {
        label: 'DNT Policy',
        href: '/.well-known/dnt-policy.txt',
        description: 'How we honour Do Not Track and Global Privacy Control',
        badge: 'raw',
      },
      {
        // W3C TDMRep (9 Dec 2026, lib/well-known.ts)
        label: 'TDM Reservation (tdmrep.json)',
        href: '/.well-known/tdmrep.json',
        description: 'Text and data mining: allowed on public pages, reserved everywhere else',
        badge: 'raw',
      },
      {
        label: 'Traffic Advice',
        href: '/.well-known/traffic-advice',
        description: 'Private prefetch proxy directives',
        badge: 'raw',
      },
      {
        label: 'Apple Universal Links',
        href: '/.well-known/apple-app-site-association',
        description: 'iOS deep-link configuration',
        badge: 'raw',
      },
      {
        label: 'Android App Links',
        href: '/.well-known/assetlinks.json',
        description: 'Android Digital Asset Links',
        badge: 'raw',
      },
      {
        // The search for AI agents (8 Dec 2026). In a browser it opens
        // the docs page (/developers/agents, listed under For Developers)
        label: 'Agent Search Endpoint',
        href: '/.well-known/search',
        description: 'The search AI agents ask instead of crawling; in a browser, its docs',
        badge: 'raw',
      },
      {
        // RFC 9727 (8 Dec 2026): the search and our other APIs, for machines
        label: 'API Catalog',
        href: '/.well-known/api-catalog',
        description: 'Every public API we offer, with its documentation (RFC 9727)',
        badge: 'raw',
      },
      {
        // MCP server discovery (9 Dec 2026, lib/well-known.ts)
        label: 'AI Catalog',
        href: '/.well-known/ai-catalog.json',
        description: 'Our MCP server, for AI tools that look up a site’s servers',
        badge: 'raw',
      },
    ],
  },
  {
    icon: Settings2,
    title: 'Developer & Platform Resources',
    accent: 'text-[var(--text-secondary)] bg-[var(--bg-tertiary)]',
    description:
      'Additional machine-readable files for engineers, search engines, and PWA tooling.',
    links: [
      {
        label: 'humans.txt',
        href: '/humans.txt',
        description: 'Who makes Hire Adda, and what it’s built with',
        badge: 'raw',
      },
      {
        label: 'ads.txt',
        href: '/ads.txt',
        description: 'IAB Authorized Digital Sellers: we sell no ads (the standard’s placeholder)',
        badge: 'raw',
      },
      {
        label: 'carbon.txt',
        href: '/carbon.txt',
        description: 'How the site is hosted, for sustainability tools (carbontxt.org)',
        badge: 'raw',
      },
      {
        label: 'PWA Manifest',
        href: '/manifest.webmanifest',
        description: 'Install Hire Adda as a Progressive Web App',
        badge: 'raw',
      },
      {
        // The search for AI agents described for machines (8 Dec 2026)
        label: 'Agent Search OpenAPI',
        href: '/developers/agents/openapi.json',
        description: 'The search for AI agents, described in OpenAPI 3.1',
        badge: 'raw',
      },
      {
        // The API host serves these itself, no key needed (9 Dec 2026, backend utils/openapi.ts)
        label: 'Integrations API OpenAPI',
        href: INTEGRATIONS_OPENAPI,
        description: 'The integrations API, described in OpenAPI 3.1',
        badge: 'raw',
        external: true,
      },
      {
        label: 'Partner Push API OpenAPI',
        href: PARTNER_OPENAPI,
        description: 'The partner push API, described in OpenAPI 3.1',
        badge: 'raw',
        external: true,
      },
    ],
  },
];

const BADGE_STYLES: Record<NonNullable<LinkItem['badge']>, { label: string; className: string }> = {
  private: {
    label: 'Login required',
    className: 'bg-[var(--bg-tertiary)] text-[var(--text-secondary)]',
  },
  raw: {
    label: 'Raw file',
    className: 'bg-[var(--bg-tertiary)] text-[var(--text-muted)]',
  },
  pattern: {
    label: 'URL pattern',
    className: 'bg-[var(--info-light)] text-[var(--info-dark)]',
  },
};

/** The community feed's section, only while it's on (docs/community-feed/PLAN.md D17) */
const COMMUNITY_SECTION: Section = {
  icon: Megaphone,
  title: 'Community Feed',
  accent: 'text-primary bg-primary-light',
  description:
    'Hiring requirements, walk-ins and hiring news shared by the Hire Adda team. Nobody needs an account.',
  links: [
    {
      label: 'Community Feed',
      href: '/community',
      description: 'The newest posts, with search and filters',
    },
    {
      label: 'Community Post',
      href: '/community/sales-executive-in-noida-a1b2c3d4',
      description: 'Pattern: /community/{headline}-{id} — one post, with its details and contact',
      badge: 'pattern',
    },
    ...Object.values(COMMUNITY_FEEDS).map(({ path, name }) => ({
      label: `Community Feed (${name})`,
      href: path,
      description: `The newest community posts, as ${name}`,
      badge: 'raw' as const,
    })),
  ],
};

/** After the jobs */
const SECTIONS_WITH_COMMUNITY = SECTIONS.flatMap((section) =>
  section.title === 'Browse Jobs' ? [section, COMMUNITY_SECTION] : [section],
);

export default async function SitemapPage() {
  const sections = (await communityOn()) ? SECTIONS_WITH_COMMUNITY : SECTIONS;
  const totalLinks = sections.reduce((n, s) => n + s.links.length, 0);
  // The biggest job search pages of each kind (lib/job-landings.ts), so the
  // hub reaches every sort from the site; each page then links to its
  // neighbours, and the XML sitemap lists them all.
  const feed = async (
    kinds: ReadonlyArray<JobLanding['kind']>,
    limit: number,
    plain = false,
  ): Promise<JobLanding[]> =>
    (await fetchLandingFeed({ kinds, plain, offset: 0, limit }))?.landings ?? [];
  const [
    states,
    cities,
    districts,
    roles,
    popular,
    experience,
    companies,
    companyLandings,
    companyProfiles,
    vendorPlaces,
    vendorList,
  ] = await Promise.all([
    feed(['state'], 100),
    feed(['city'], 300),
    feed(['district'], 200),
    feed(['role'], 300),
    feed(['role-city'], 150),
    feed(['experience', 'role-experience'], 60, true),
    feed(['company'], 150, true),
    // The company and vendor pages worth indexing (5 Dec 2026): until then
    // only the XML sitemap knew most of them
    fetchCompanyLandingLinks(),
    fetchFirstCompanies({}, 30),
    fetchVendorPlaceLinks(),
    fetchVendorList({ q: '', service: '', location: '', page: 1, limit: VENDOR_PAGE_SIZE }),
  ]);
  const landingLinks = (items: JobLanding[]): SiteLink[] =>
    items.map((landing) => ({ href: landing.path, label: landingLabel(landing.path, landing) }));
  const jobSearchGroups = [
    { title: 'Jobs by state', items: landingLinks(states) },
    { title: 'Jobs by city', items: landingLinks(cities) },
    { title: 'Jobs by district', items: landingLinks(districts) },
    { title: 'Jobs by role', items: landingLinks(roles) },
    { title: 'Popular job searches', items: landingLinks(popular) },
    { title: 'Jobs by experience', items: landingLinks(experience) },
    { title: 'Jobs by company', items: landingLinks(companies) },
  ].filter((group) => group.items.length > 0);
  const companyGroups = [
    { title: 'Companies by place', items: companyLandings?.places.slice(0, 150) ?? [] },
    { title: 'Companies by industry', items: companyLandings?.industries.slice(0, 100) ?? [] },
    {
      title: 'Industries by place',
      items: companyLandings?.industryPlaces.slice(0, 100) ?? [],
    },
    {
      title: 'Company categories and collections by place',
      items: companyLandings?.listingPlaces.slice(0, 100) ?? [],
    },
    {
      title: 'Company profiles',
      items: companyProfiles.map((c) => ({ href: `/companies/${c.slug}`, label: c.companyName })),
    },
  ].filter((group) => group.items.length > 0);
  const vendorGroups = [
    { title: 'Recruitment agencies by place', items: vendorPlaces?.slice(0, 150) ?? [] },
    {
      title: 'Recruitment partner profiles',
      items: (vendorList?.items ?? [])
        .filter((v) => v.slug && v.businessName)
        .map((v) => ({ href: `/vendors/${v.slug}`, label: v.businessName })),
    },
  ].filter((group) => group.items.length > 0);

  // Build the JSON-LD graph: WebPage + Breadcrumb + SiteNavigationElement
  // for every link + a top-level ItemList that mirrors the visible sections.
  // Search engines extract SiteNavigationElement entries to power "sitelinks"
  // and ItemList entries for richer SERP previews.
  const breadcrumb = breadcrumbSchema([
    { name: 'Home', url: '/' },
    { name: 'Site Map', url: '/site-map' },
  ]);
  const allLinkItems = sections.flatMap((s) =>
    s.links
      .filter((l) => l.badge !== 'pattern' && l.badge !== 'private' && !l.nofollow)
      .map((l) => ({ name: l.label, url: l.href, description: l.description })),
  );
  const navSchema = siteNavigationSchema(allLinkItems.map((l) => ({ name: l.name, url: l.url })));
  const itemList = itemListSchema({
    url: '/site-map',
    name: 'Hire Adda — Complete site map',
    items: allLinkItems,
    itemListOrder: 'Unordered',
  });

  const sitemapJsonLd = graph(
    webPageSchema({
      url: '/site-map',
      name: 'Site Map — Hire Adda',
      description:
        'Complete site map of Hire Adda — every public page, account entry point, feed, well-known file, and crawler resource.',
      breadcrumb,
      speakableCssSelectors: ['h1', '[data-speakable]'],
    }),
    breadcrumb,
    navSchema,
    itemList,
  );

  return (
    <PublicLayout>
      <JsonLd id="jsonld-sitemap" data={sitemapJsonLd} />

      {/* Hero */}
      <section className="from-primary-50 under-public-header relative overflow-hidden bg-gradient-to-br via-white to-[var(--accent-light)]">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
          <div className="mx-auto max-w-3xl text-center">
            <div className="bg-primary-light mx-auto mb-6 flex h-14 w-14 items-center justify-center rounded-2xl">
              <Map className="text-primary h-7 w-7" />
            </div>
            <h1 className="text-4xl font-bold tracking-tight text-[var(--text)] sm:text-5xl lg:text-6xl">
              Site <span className="text-primary">Map</span>
            </h1>
            <p
              data-speakable="true"
              className="mx-auto mt-6 max-w-2xl text-lg text-[var(--text-secondary)] sm:text-xl"
            >
              Every page on Hire Adda, organised in one place. {totalLinks} destinations across{' '}
              {sections.length} categories — public pages, role-specific dashboards, feeds, AI
              policy files, well-known endpoints, and crawler resources.
            </p>
            <p className="mt-4 text-sm text-[var(--text-muted)]">
              For machine-readable discovery, see the{' '}
              <Link href="/sitemap.xml" className="text-primary underline">
                XML sitemap index
              </Link>
              .
            </p>
          </div>
        </div>
      </section>

      {/* Sections */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
        {/* grid-cols-1, not the implicit column: that one grows to the
            longest unbroken URL pattern in a card and widened a 280px page */}
        <div className="grid grid-cols-1 gap-8 md:grid-cols-2 lg:gap-10">
          {sections.map((section) => {
            const Icon = section.icon;
            return (
              <div
                key={section.title}
                className="rounded-2xl border border-[var(--border)] bg-white p-6 shadow-sm transition-shadow hover:shadow-md sm:p-8"
              >
                <div className="mb-4 flex items-start gap-4">
                  <div
                    className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${section.accent}`}
                  >
                    <Icon className="h-6 w-6" />
                  </div>
                  <div>
                    <h2 className="text-xl font-semibold text-[var(--text)] sm:text-2xl">
                      {section.title}
                    </h2>
                    <p className="mt-1 text-sm text-[var(--text-muted)]">{section.description}</p>
                  </div>
                </div>

                <ul className="mt-4 space-y-2">
                  {section.links.map((link) => {
                    const badge = link.badge ? BADGE_STYLES[link.badge] : null;
                    const LinkIcon = pickLinkIcon(link.label);
                    const linkContent = (
                      <>
                        <LinkIcon className="h-4 w-4 shrink-0 text-[var(--text-muted)] group-hover:text-[var(--primary)]" />
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-[var(--text)] group-hover:text-[var(--primary)]">
                              {link.label}
                            </span>
                            {badge && (
                              <span
                                className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium tracking-wide uppercase ${badge.className}`}
                              >
                                {badge.label}
                              </span>
                            )}
                          </span>
                          <span className="mt-0.5 block text-xs text-[var(--text-muted)]">
                            {link.description}
                          </span>
                        </span>
                      </>
                    );

                    // An address's shape (its example is no real page) and a
                    // dashboard page (sign-in needed, robots.txt keeps crawlers
                    // out): text, not links
                    if (link.badge === 'pattern' || link.badge === 'private') {
                      return (
                        <li key={link.href}>
                          <div className="flex items-start gap-3 rounded-lg px-3 py-2">
                            {linkContent}
                          </div>
                        </li>
                      );
                    }
                    // Sign-in pages: for people, not search engines
                    const rel = [
                      ...(link.external ? ['noopener', 'noreferrer'] : []),
                      ...(link.nofollow ? ['nofollow'] : []),
                    ].join(' ');
                    return (
                      <li key={link.href}>
                        <Tooltip content={`Open ${link.label}`}>
                          <Link
                            href={link.href}
                            className="group flex items-start gap-3 rounded-lg px-3 py-2 transition-colors hover:bg-[var(--bg-secondary)]"
                            {...(link.external ? { target: '_blank' } : {})}
                            {...(rel ? { rel } : {})}
                          >
                            {linkContent}
                          </Link>
                        </Tooltip>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>

        {/* Job searches: the landing pages worth indexing, by city, role and experience */}
        <LinkGroupsCard
          icon={Briefcase}
          accent="text-primary bg-primary-light"
          title="Job searches"
          description="Every job search page with enough openings, by city, role and experience. Updated every few hours."
          groups={jobSearchGroups}
        />

        {/* Company pages: by place and industry, and the companies themselves (5 Dec 2026) */}
        <LinkGroupsCard
          icon={Building2}
          accent="text-secondary bg-secondary-light"
          title="Company pages"
          description="Companies by place, industry, category and collection, and company profiles. Updated every few hours."
          groups={companyGroups}
        />

        {/* Recruitment partners: by the places they cover, and their pages (5 Dec 2026) */}
        <LinkGroupsCard
          icon={Globe}
          accent="text-info bg-info-light"
          title="Recruitment partners"
          description="Staffing agencies and recruitment consultants by the places they cover, and their profiles."
          groups={vendorGroups}
        />

        {/* Footer note */}
        <div className="mt-12 rounded-2xl border border-dashed border-[var(--border)] bg-[var(--bg-secondary)] p-6 text-center text-sm text-[var(--text-muted)] sm:p-8">
          <p>
            Looking for something you can&apos;t find?{' '}
            <Link href="/contact" className="text-primary underline underline-offset-2">
              Get in touch
            </Link>{' '}
            or explore our{' '}
            <Link href="/help" className="text-primary underline underline-offset-2">
              Help Center
            </Link>
            . Search engines: see{' '}
            <Link href="/sitemap.xml" className="text-primary underline underline-offset-2">
              /sitemap.xml
            </Link>{' '}
            and{' '}
            <Link href="/robots.txt" className="text-primary underline underline-offset-2">
              /robots.txt
            </Link>
            .
          </p>
        </div>
      </section>

      {/* Breadcrumbs — bottom placement. */}
      <div className="border-t border-[var(--border)] bg-white">
        <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 lg:px-8">
          <Breadcrumbs items={[{ name: 'Site Map' }]} withSchema={false} />
        </div>
      </div>
    </PublicLayout>
  );
}

/** A card of link groups, as chips: job searches, company pages, recruitment partners */
function LinkGroupsCard({
  icon: Icon,
  accent,
  title,
  description,
  groups,
}: {
  icon: typeof Home;
  accent: string;
  title: string;
  description: string;
  groups: Array<{ title: string; items: SiteLink[] }>;
}) {
  if (groups.length === 0) return null;
  return (
    <div className="mt-12 rounded-2xl border border-[var(--border)] bg-white p-6 shadow-sm sm:p-8">
      <div className="mb-2 flex items-start gap-4">
        <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${accent}`}>
          <Icon className="h-6 w-6" />
        </div>
        <div>
          <h2 className="text-xl font-semibold text-[var(--text)] sm:text-2xl">{title}</h2>
          <p className="mt-1 text-sm text-[var(--text-muted)]">{description}</p>
        </div>
      </div>
      {groups.map((group) => (
        <div key={group.title} className="mt-6">
          <h3 className="text-base font-semibold text-[var(--text)]">{group.title}</h3>
          <ul className="mt-3 flex flex-wrap gap-2">
            {group.items.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className="inline-flex rounded-full border border-[var(--border)] px-3 py-1 text-sm text-[var(--text-secondary)] transition-colors hover:border-[var(--primary)] hover:text-[var(--primary)] focus-visible:border-[var(--primary)] focus-visible:text-[var(--primary)]"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/**
 * Pick a small icon by label heuristic — keeps the markup visually varied
 * without hand-assigning an icon to every single link.
 */
function pickLinkIcon(label: string) {
  const l = label.toLowerCase();
  if (l.includes('dashboard')) return Gauge;
  if (l.includes('login') || l.includes('password')) return KeyRound;
  if (l.includes('register')) return UserPlus;
  if (l.includes('profile')) return Users;
  if (l.includes('contact') || l.includes('mail')) return Mail;
  if (l.includes('help') || l.includes('support')) return LifeBuoy;
  if (l.includes('home')) return Home;
  if (l.includes('about')) return Info;
  if (l.includes('job')) return Briefcase;
  if (l.includes('compan')) return Building2;
  if (l.includes('vendor')) return Globe;
  if (l.includes('review') || l.includes('rating')) return Star;
  if (l.includes('feed') || l.includes('rss') || l.includes('atom') || l.includes('json'))
    return Rss;
  if (l.includes('news') || l.includes('sitemap')) return Newspaper;
  if (l.includes('llm') || l.includes('ai.txt') || l.includes('llms')) return Radio;
  if (
    l.includes('privacy') ||
    l.includes('security') ||
    l.includes('mta') ||
    l.includes('well-known') ||
    l.includes('gpc') ||
    l.includes('dnt')
  )
    return Lock;
  if (l.includes('terms') || l.includes('policy') || l.includes('disclaimer')) return ScrollText;
  if (l.includes('manifest') || l.includes('opensearch') || l.includes('robots')) return Settings2;
  if (l.includes('plan') || l.includes('pricing')) return Tag;
  return FileText;
}
