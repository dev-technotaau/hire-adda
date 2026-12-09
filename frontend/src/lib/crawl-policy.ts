/**
 * Where crawlers and AI tools may go on Hire Adda: the one source for
 * /robots.txt (app/robots.txt/route.ts) and /ai.txt (app/ai.txt/route.ts).
 * ai.txt was a hand copy of these lists until 9 Dec 2026 and had drifted: it
 * shut the two public quote forms out and missed seven private prefixes.
 * What the content may be used for is AI_TRAINING_ALLOWED and CONTENT_SIGNAL
 * (lib/agent/site.ts). Pure values: no server-only imports.
 */
import { MCP_PATH } from '@/lib/agent/mcp/protocol';
import { AGENT_DOCS_PATH, AGENT_SEARCH_PATH } from '@/lib/agent/site';
import { API_CATALOG_PATH } from '@/lib/api-catalog';

// What a crawler needs to render the pages (12 Nov 2026): the CSS and JS
// chunks, and the optimised images (company logos go through /_next/image).
// With them blocked Google rendered every page without styles, scripts or
// logos. The rest of /_next/ stays disallowed below: a rule's longest match
// wins, so these two prefixes beat `Disallow: /_next/` and nothing else does.
// Every group that disallows /_next/ allows these.
export const RENDER_ASSET_ALLOW_PATHS = ['/_next/static/', '/_next/image'];

/**
 * Search, Markdown and MCP for AI agents (lib/agent/site.ts): the docs page (its
 * OpenAPI description is under it), the search, our API catalog
 * (lib/api-catalog.ts), which lists the search and our other APIs, and our
 * MCP server with its card under it (lib/agent/mcp, 9 Dec 2026)
 */
export const AGENT_ALLOW_PATHS = [AGENT_DOCS_PATH, AGENT_SEARCH_PATH, API_CATALOG_PATH, MCP_PATH];

/**
 * Every public part of the site, allowed by name in every group of robots.txt
 * that lets a crawler in. `Allow: /` comes first and already lets in anything
 * not disallowed below, so the names matter where a longer Allow beats a
 * Disallow (/billing/quote under /billing/, the render assets under /_next/),
 * and to whoever reads the file. A new public page goes here once.
 */
export const PUBLIC_ALLOW_PATHS = [
  '/',
  '/about',
  '/contact',
  '/hiring-enquiry',
  '/help',
  '/site-map',
  '/reviews/write',
  // Employer-facing: job feeds and the push API, and the HireAddaBot page.
  // The rest of /employers/ is token links (notices, opt-outs), disallowed below.
  '/employers/feeds',
  '/bot',
  // For developers: webhooks and the integrations API docs (11 Nov 2026)
  '/developers',
  // Search, Markdown and MCP for AI agents (8 Dec 2026): its docs, and the search
  // itself (answers say noindex, so search engines list neither the answers
  // nor the address). '/' and '/developers' allow both already; named so
  // whoever reads this file finds them.
  ...AGENT_ALLOW_PATHS,
  // The job board: the list, every job, and every listing page under /jobs/
  // (/jobs/in/{place}, /jobs/{role}-jobs-in-{place}, /jobs/category/{x} …)
  '/jobs',
  '/jobs/',
  // Old company addresses, /company/{id}: each one redirects (301) to the
  // company's page at /companies/{slug}, so crawlers may follow them.
  '/company/',
  // The company directory, every company's page, jobs and reviews, and the
  // listing pages under /companies/ (/companies/in/{place} …)
  '/companies',
  '/companies/',
  // Pricing pages — public landing surfaces for both the catch-all index
  // and the audience-split variants. The trailing-slash form covers the
  // per-plan detail pages at `/pricing/[slug]`.
  '/pricing',
  '/pricing/',
  '/pricing/candidate',
  '/pricing/employer',
  // Enterprise "Contact Sales" quote form. The rest of /billing/* is
  // disallowed below (private user dashboard), but this single URL is
  // a public lead-capture page. More-specific Allow > broader Disallow
  // is honoured by Googlebot, Bingbot, YandexBot, and other modern
  // crawlers — defence-in-depth across all rule tiers.
  '/billing/quote',
  '/billing/quote/',
  // …and the Assisted Hiring quote form (27 Nov 2026)
  '/billing/quote/assisted-hiring',
  // Public vendor directory — `/vendors/*` is the public browse + profile
  // pages (employers holding the VENDOR_CONNECT plan). The `/vendor/*`
  // prefix (no `s`) is legacy-redirect-only and is disallowed below.
  '/vendors',
  '/vendors/',
  '/privacy',
  '/terms',
  '/cookie-policy',
  '/refund-policy',
  '/accessibility',
  '/disclaimer',
  // Security and the vulnerability disclosure policy (security.txt's Policy)
  '/security',
  // How the site is hosted and what it does to use less energy (carbon.txt's disclosure)
  '/sustainability',
  // Legal & Docs: every policy and docs page in one place
  '/legal',
  // The community feed, its posts and its RSS, Atom and JSON feeds. While
  // it's off, its page says noindex. The guidelines page is always there.
  '/community',
  '/community/',
  '/community-guidelines',
  '/auth/login',
  '/auth/login/candidate',
  '/auth/login/employer',
  '/auth/register',
  '/auth/register/candidate',
  '/auth/register/employer',
  ...RENDER_ASSET_ALLOW_PATHS,
];

/** Signed-in areas, personal data and one-off links: closed to every crawler, for every purpose */
export const PRIVATE_DISALLOW_PATHS = [
  '/candidate/',
  '/employer/',
  '/admin/',
  '/super-admin/',
  '/portal/',
  // Legacy `/vendor/*` prefix — the vendor dashboard moved to
  // /employer/vendor (already covered by the `/employer/` disallow above);
  // these URLs are now just 308 redirects and shouldn't be crawled.
  // DO NOT confuse with `/vendors/*` which is the PUBLIC vendor directory;
  // the trailing slash ensures we don't disallow the public prefix.
  '/vendor/',
  // Billing / payment / subscription pages — all auth-required user flows.
  '/billing/',
  // Team-invite acceptance flow — signed-token, single-use URL.
  '/team/',
  '/notifications',
  '/notifications/',
  '/auth/reset-password',
  '/auth/verify-email',
  '/auth/forgot-password',
  '/auth/callback',
  '/verify-employment/', // signed-token employment verification flow
  // Help desk ticket links and the survey page: signed-token URLs.
  '/support/',
  // External jobs' apply redirects: every hit is a logged (often paid) click.
  '/go/',
  // An employer's notice and opt-out confirmation pages: signed-token links.
  '/employers/notice/',
  '/employers/opt-out/',
  '/api/',
  // Next's internals; its CSS, JS and optimised images are allowed above
  // (RENDER_ASSET_ALLOW_PATHS, the longer and so winning match)
  '/_next/',
  '/share',
  '/offline',
  '/404',
  '/500',
];

/** The site's address as these files print it (NEXT_PUBLIC_APP_URL) */
export function crawlBaseUrl(): string {
  return process.env.NEXT_PUBLIC_APP_URL || 'https://hireadda.in';
}

/**
 * Whether this is the live site. Staging, previews and local copies tell
 * every crawler to keep out (robots.txt) and every AI tool not to use them
 * (ai.txt), so their pages reach no search index or training set.
 */
export function isLiveSite(): boolean {
  const base = crawlBaseUrl();
  return (
    process.env.NODE_ENV === 'production' &&
    !base.includes('localhost') &&
    !base.includes('vercel.app')
  );
}
