import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { accountLinkTarget, isAccountLink } from '@/lib/account-links';
import { markdownAliasTarget } from '@/lib/agent/markdown-alias';
import {
  answerAsMarkdown,
  answerMarkdownAddress,
  wantsMarkdownPage,
} from '@/lib/agent/markdown-page';
import { mcpResponse } from '@/lib/agent/mcp/handler';
import { MCP_PATH, MCP_SERVER_CARD_PATH } from '@/lib/agent/mcp/protocol';
import { mcpServerCardResponse } from '@/lib/agent/mcp/server-card';
import { agentSearchResponse } from '@/lib/agent/search/handler';
import { AGENT_SEARCH_PATH } from '@/lib/agent/site';
import { discoveryFileAt, recordDiscovery } from '@/lib/agent/traffic';
import { API_CATALOG_PATH } from '@/lib/api-catalog';
import { apiCatalogResponse } from '@/lib/api-catalog-response';
import { wellKnownResponse } from '@/lib/well-known-response';
import { loginPathFor } from '@/lib/login-path';
import { safeRedirectPath } from '@/lib/safe-redirect';
import { answerFromPageCache, isPageCacheFill, PLACEHOLDER_NONCE } from '@/lib/page-cache';

/**
 * Create a NextResponse.next() with CSP nonce headers attached.
 *
 * CSP notes:
 * - script-src uses the canonical "graceful-degradation" pattern recommended
 *   by Google's csp-evaluator + Lighthouse: per-request nonce + 'strict-dynamic'
 *   + 'unsafe-inline' + host allowlist. Modern browsers (CSP3) honor the nonce
 *   and IGNORE 'unsafe-inline' / host allowlists; 'strict-dynamic' then trusts
 *   any further scripts dynamically inserted by nonce'd code (no need to keep
 *   the host allowlist in sync with every third-party CDN they pull in).
 *   Legacy browsers (CSP2-only) fall back to 'unsafe-inline' + the explicit
 *   host allowlist. This sidesteps the "host allowlists can be bypassed"
 *   warning from Lighthouse without breaking older clients.
 * - style-src requires 'unsafe-inline' — Next.js/Tailwind inject non-nonce'd inline styles
 *   at build & runtime. This is a known framework limitation, not removable without breakage.
 * - frame-ancestors 'none' is the modern CSP3 replacement for X-Frame-Options: DENY.
 *   The one exception: a page opened as a heatmap preview (`?ha_heatmap=1`,
 *   the visitor analytics at /super-admin/conversions draws its clicks over
 *   the live page) may be framed by this site itself ('self'), never another
 * - report-to (Reporting API v1) sent alongside deprecated report-uri for forward compat
 * - require-trusted-types-for is intentionally NOT enabled: third-party scripts
 *   (analytics, Razorpay checkout) and parts of React/Next.js still write to
 *   DOM sinks without TT policies. Rolling this out safely needs a long
 *   report-only observation period first.
 */
function nextWithCsp(
  framable = false,
  nonce = Buffer.from(crypto.randomUUID()).toString('base64'),
): NextResponse {
  const response = NextResponse.next();
  for (const [name, value] of Object.entries(securityHeaders(nonce, framable))) {
    response.headers.set(name, value);
  }
  return response;
}

/**
 * The per-response security headers for a nonce: the CSP, the Reporting API
 * endpoints and `x-nonce` (read by the root layout through headers()). The
 * page cache (lib/page-cache) calls this too, so a cached page gets exactly
 * the headers a fresh render would, with its own nonce.
 */
function securityHeaders(nonce: string, framable: boolean): Record<string, string> {
  const apiUrl = process.env.NEXT_PUBLIC_SOCKET_URL || 'http://localhost:5000';
  const reportUri = `${apiUrl}/api/csp-report`;

  // Derive WebSocket URL from API URL (http→ws, https→wss)
  const wsUrl = apiUrl.replace(/^http/, 'ws');

  // WhatsApp attachments past the BFF's body limit go straight from the browser
  // to storage with a signed PUT (R2's S3 endpoint); the browser blocks that
  // upload unless its origin is in connect-src. Unset: nothing is added.
  // The signed URL names the bucket in the HOST
  // (https://<bucket>.<account>.r2.cloudflarestorage.com, the S3 SDK's
  // virtual-hosted style), and a file goes to the public bucket or the private
  // one by its folder (docs/r2-storage/PLAN.md). So whichever form is set (the
  // account endpoint or one bucket's host), every bucket of that account is
  // allowed with it.
  const r2UploadOrigin = (() => {
    try {
      const raw = process.env.NEXT_PUBLIC_R2_UPLOAD_ORIGIN;
      if (!raw) return '';
      const { origin, hostname } = new URL(raw);
      const account = /^(?:[a-z0-9-]+\.)?([a-z0-9]+)\.r2\.cloudflarestorage\.com$/i.exec(
        hostname,
      )?.[1];
      return account ? `${origin} https://*.${account}.r2.cloudflarestorage.com` : origin;
    } catch {
      return '';
    }
  })();

  // Firebase RTDB uses dynamic server hostnames for long-polling (e.g.
  // s-gke-apse1-nssi2-0.asia-southeast1.firebasedatabase.app), so we need a
  // wildcard on the regional subdomain, not just the specific DB hostname.
  const firebaseDbUrl = process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL || '';
  // Build both https:// and wss:// wildcards — Firebase RTDB uses WebSocket
  // for realtime sync and falls back to long-polling (HTTPS) on restricted networks.
  const firebaseDbRegion = firebaseDbUrl
    ? new URL(firebaseDbUrl).hostname.split('.').slice(1).join('.')
    : '';
  const firebaseDbWildcard = firebaseDbRegion
    ? `https://*.${firebaseDbRegion} wss://*.${firebaseDbRegion}`
    : '';

  // ─── Analytics provider allowlist ──────────────────────────────────
  // Each entry is grouped so it's obvious which domains belong to which
  // provider. Updating a provider? Touch the matching block + the
  // corresponding <ProviderPixel> component, never one without the other.
  //
  //   Google Analytics 4 + GTM …… *.google-analytics.com (regional
  //                                collection), *.analytics.google.com,
  //                                *.googletagmanager.com
  //   Google Ads …………………………… googleadservices.com, *.g.doubleclick.net,
  //                                td.doubleclick.net (frame), google.com,
  //                                google.co.in (conversion pings)
  //   Facebook Pixel ……………………… connect.facebook.net, facebook.com (px),
  //                                facebook.com (tr beacon image)
  //   Microsoft Clarity ………………… clarity.ms, c.clarity.ms, c.bing.com
  //   LinkedIn Insight Tag …………… snap.licdn.com (loader),
  //                                *.ads.linkedin.com (beacons: px.,
  //                                and px4. for IPv6 matching)
  //   Contentsquare (ex-Hotjar) … t.contentsquare.net (loader),
  //                                *.contentsquare.net (telemetry +
  //                                heatmap iframe). Contentsquare
  //                                acquired Hotjar in Oct 2023 and
  //                                migrated all accounts onto the
  //                                unified UXA tracker.
  //   Pinterest Tag …………………………… s.pinimg.com (loader),
  //                                ct.pinterest.com (beacon)
  //   Reddit Pixel …………………………… www.redditstatic.com (loader),
  //                                events.redditmedia.com, alb.reddit.com
  //                                (beacons; alb also takes fetch calls)
  //   X / Twitter Pixel ……………… static.ads-twitter.com (loader),
  //                                t.co, analytics.twitter.com (beacon)
  //   TikTok Pixel ……………………… analytics.tiktok.com (loader+beacon),
  //                                *.tiktokcdn.com
  //   Quora Pixel ………………………… a.quora.com (loader),
  //                                q.quora.com (beacon)
  //   Microsoft Bing UET ……… bat.bing.com (loader+beacon)
  //   Snap Pixel ……………………………… sc-static.net (loader),
  //                                *.snapchat.com (beacons on tr. and tr6.,
  //                                and a cookie-matching frame on tr.)
  //   PostHog ……………………………………… *.i.posthog.com, *-assets.i.posthog.com
  //   Cloudflare Web Analytics …  static.cloudflareinsights.com (loader),
  //                                cloudflareinsights.com (beacon)
  //   Adobe Launch ……………………… assets.adobedtm.com (loader),
  //                                *.adobedc.net, *.demdex.net (beacons,
  //                                AAM), *.omtrdc.net (analytics beacon)
  //   Razorpay checkout …………… checkout.razorpay.com, cdn.razorpay.com,
  //                                api.razorpay.com, lumberjack.razorpay.com
  const csp = [
    "default-src 'self'",
    [
      // Order matters for old-browser fallback: nonce first so it's the
      // primary trust anchor, then strict-dynamic (CSP3) so trusted scripts
      // can inject further scripts without rebuilding the allowlist on
      // every third-party CDN bump. 'unsafe-inline' + 'self' + the explicit
      // host allowlist below are the CSP2 fallback path (ignored by modern
      // browsers when nonce is present).
      `script-src 'nonce-${nonce}' 'strict-dynamic' 'unsafe-inline' 'unsafe-eval' 'self'`,
      // GA + GTM
      'https://www.googletagmanager.com https://www.google-analytics.com',
      // Google Ads conversion tracking and remarketing (gtag)
      'https://www.googleadservices.com https://googleads.g.doubleclick.net https://www.google.com',
      // Facebook
      'https://connect.facebook.net',
      // Firebase / Google sign-in
      'https://www.gstatic.com https://apis.google.com',
      // Cloudflare Turnstile + Cloudflare Insights
      'https://challenges.cloudflare.com https://static.cloudflareinsights.com',
      // Vercel live preview
      'https://vercel.live',
      // Razorpay
      'https://checkout.razorpay.com https://cdn.razorpay.com',
      // Microsoft Clarity — loader from www.clarity.ms, the actual
      // tag JS from scripts.clarity.ms, beacons via c.clarity.ms.
      // Wildcard covers all three plus future host changes.
      'https://*.clarity.ms',
      // LinkedIn Insight Tag
      'https://snap.licdn.com',
      // Contentsquare (Hotjar successor)
      'https://t.contentsquare.net',
      // Pinterest
      'https://s.pinimg.com',
      // Reddit
      'https://www.redditstatic.com',
      // X / Twitter
      'https://static.ads-twitter.com',
      // TikTok
      'https://analytics.tiktok.com',
      // Quora
      'https://a.quora.com',
      // Bing UET
      'https://bat.bing.com',
      // Snap
      'https://sc-static.net',
      // PostHog (cloud ingest + asset CDN). The single wildcard
      // matches both `us.i.posthog.com` and `us-assets.i.posthog.com`
      // (CSP host wildcards match any leftmost-label including
      // dashed ones). The previous `*-assets.i.posthog.com` entry
      // was invalid CSP syntax — wildcards can only be the leftmost
      // label, not part of one — and browsers ignored it entirely.
      'https://*.i.posthog.com',
      // Adobe Launch
      'https://assets.adobedtm.com',
      firebaseDbWildcard,
    ]
      .filter(Boolean)
      .join(' '),
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://vercel.live",
    [
      "img-src 'self' data: blob:",
      // Assets
      'https://res.cloudinary.com https://assets.hireadda.in https://lh3.googleusercontent.com',
      // Facebook beacons
      'https://www.facebook.com',
      // GA / GTM image beacons (GA4 also collects on regional hosts:
      // region1.google-analytics.com and the like)
      'https://*.google-analytics.com https://*.googletagmanager.com',
      // Google Ads conversion pings and remarketing (the country domain
      // too: Google sends Indian visitors' pings to google.co.in)
      'https://*.g.doubleclick.net https://www.googleadservices.com https://www.google.com https://www.google.co.in',
      // Vercel live
      'https://vercel.live https://vercel.com',
      // Razorpay
      'https://cdn.razorpay.com',
      // Microsoft Clarity beacons (wildcard covers all clarity.ms
      // hosts: www, c, scripts, plus telemetry to c.bing.com).
      'https://*.clarity.ms https://c.bing.com',
      // LinkedIn pixel beacons: px. and px4. (its IPv6 matching ping,
      // blocked until 6 Dec 2026); the wildcard keeps up with new hosts
      'https://*.ads.linkedin.com',
      // Contentsquare static assets / avatars
      'https://*.contentsquare.net',
      // Pinterest noscript pixel
      'https://ct.pinterest.com',
      // Reddit beacon (events.redditmedia.com is the trackEvent
      // endpoint; alb.reddit.com is the image-pixel beacon the
      // SDK loads on every track call — both are required).
      'https://events.redditmedia.com https://alb.reddit.com',
      // Twitter beacon
      'https://t.co https://analytics.twitter.com',
      // TikTok beacon
      'https://analytics.tiktok.com',
      // Quora noscript pixel
      'https://q.quora.com',
      // Bing UET image beacon
      'https://bat.bing.com',
      // Snap beacon (tr., tr6. and any further tracking host)
      'https://*.snapchat.com',
      // PostHog static assets
      'https://*.i.posthog.com',
      // Adobe AAM
      'https://*.demdex.net https://*.everesttech.net https://*.omtrdc.net',
      // OpenStreetMap map tiles: the job and candidate map views (Leaflet).
      // Without these every tile was blocked and the map area stayed blank.
      // The a/b/c subdomains are OSM's older tile hosts.
      'https://tile.openstreetmap.org https://*.tile.openstreetmap.org',
    ].join(' '),
    "font-src 'self' https://fonts.gstatic.com https://vercel.live",
    // Notification sounds (e.g. the WhatsApp inbox inbound beep) are short
    // base64 `data:` audio URIs; without an explicit media-src they fall back to
    // default-src 'self' and get blocked. blob: covers any object-URL media.
    // The storage address: videos and audio in community posts (30 Nov 2026).
    "media-src 'self' data: blob: https://assets.hireadda.in",
    [
      `connect-src 'self' ${apiUrl} ${wsUrl}`,
      // Direct-to-storage WhatsApp attachment uploads (signed PUT), when set
      r2UploadOrigin,
      // GA + GTM (GA4 collects on regional and analytics.google.com hosts too)
      'https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com',
      // Google Ads conversions, enhanced conversions and remarketing
      'https://*.g.doubleclick.net https://www.googleadservices.com https://www.google.com https://www.google.co.in',
      // Facebook
      'https://connect.facebook.net https://www.facebook.com',
      // Turnstile + Cloudflare Insights
      'https://challenges.cloudflare.com https://cloudflareinsights.com',
      // Vercel
      'https://vercel.live',
      // Firebase
      'https://firebaseinstallations.googleapis.com https://firebaseremoteconfig.googleapis.com https://firestore.googleapis.com https://fcmregistrations.googleapis.com https://fcm.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com',
      // Razorpay
      'https://api.razorpay.com https://lumberjack.razorpay.com https://lumberjack-cx.razorpay.com',
      // Microsoft Clarity telemetry (all *.clarity.ms hosts +
      // c.bing.com for the Bing-side fingerprint relay).
      'https://*.clarity.ms https://c.bing.com',
      // LinkedIn Insight (XHR): px. and px4.
      'https://*.ads.linkedin.com',
      // Contentsquare telemetry (XHR + WebSocket for live replays).
      // The verify-installation auto-check pings
      // tcvsapi.contentsquare.com which is on the .com TLD, NOT
      // .net — both apexes must be allowed.
      'https://*.contentsquare.net wss://*.contentsquare.net https://*.contentsquare.com',
      // Pinterest
      'https://ct.pinterest.com',
      // Reddit (pixel-config XHR fetches conversion-event config
      // before each track call; the pixel sends its events with fetch to
      // alb.reddit.com/rp, alongside the events.redditmedia.com beacon).
      'https://events.redditmedia.com https://pixel-config.reddit.com https://alb.reddit.com',
      // Twitter
      'https://analytics.twitter.com https://t.co',
      // TikTok
      'https://analytics.tiktok.com https://*.tiktok.com',
      // Quora
      'https://q.quora.com https://a.quora.com',
      // Bing UET
      'https://bat.bing.com',
      // Snap: the pixel posts to tr.snapchat.com and tr6.snapchat.com (the
      // second was blocked until 16 Nov 2026, losing events); the wildcard
      // covers both and any further tracking host
      'https://*.snapchat.com',
      // PostHog ingestion
      'https://*.i.posthog.com',
      // Adobe Analytics + AAM
      'https://*.adobedc.net https://*.demdex.net https://*.omtrdc.net https://*.everesttech.net',
      // OpenStreetMap's place names (Nominatim): "Use my location" turns the
      // coordinates into a city, and the candidate search lists nearby ones
      'https://nominatim.openstreetmap.org',
      firebaseDbWildcard,
    ]
      .filter(Boolean)
      .join(' '),
    // `blob:` lets the candidate-onboarding + profile resume flows
    // render a just-picked PDF File via `URL.createObjectURL(file)` in
    // an inline <iframe>. Without it Chrome silently blocks the iframe
    // (you get the broken-PDF placeholder, no console error).
    // `https://assets.hireadda.in` is the R2 public bucket where
    // already-uploaded resumes live — same iframe preview, just from
    // the hosted URL instead of a blob.
    // YouTube (its no-cookie player) and Vimeo: a company page's video
    // plays in their embedded players (lib/video-embed.ts, 12 Nov 2026).
    // *.snapchat.com: the Snap pixel's cookie-matching frame on tr.snapchat.com.
    `frame-src 'self' blob: https://assets.hireadda.in https://www.googletagmanager.com https://td.doubleclick.net https://*.g.doubleclick.net https://challenges.cloudflare.com https://vercel.live https://*.firebaseapp.com https://api.razorpay.com https://checkout.razorpay.com https://*.contentsquare.net https://*.adobedc.net https://*.demdex.net https://*.snapchat.com https://www.youtube-nocookie.com https://www.youtube.com https://player.vimeo.com${firebaseDbRegion ? ` https://*.${firebaseDbRegion}` : ''}`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    framable ? "frame-ancestors 'self'" : "frame-ancestors 'none'",
    `report-uri ${reportUri}`,
    'report-to csp-endpoint',
  ].join('; ');

  // Reporting API v1 endpoint header (modern browsers use this instead of report-uri).
  //
  // All THREE groups are emitted, not just csp-endpoint. next.config.ts:73
  // declares `default`, `csp-endpoint` and `nel-endpoint`, but this runtime
  // `set()` replaces that header wholesale — so emitting only csp-endpoint
  // deleted the `default` group that the NEL header points at
  // (`{"report_to":"default"}`, next.config.ts:90). Network Error Logging then
  // had no v1 group to resolve and survived only via the legacy Report-To
  // header; browsers that have dropped Report-To lost NEL reports entirely.
  //
  // `reportUri` is the API origin (line 31), which is where CSP's own
  // `report-uri`/`report-to` already point — so this also removes the
  // origin mismatch with next.config.ts, which used the app origin.
  return {
    // Readable by the layout via headers()
    'x-nonce': nonce,
    'Content-Security-Policy': csp,
    'Reporting-Endpoints': `default="${reportUri}", csp-endpoint="${reportUri}", nel-endpoint="${reportUri}"`,
  };
}

/**
 * A public page: from the page cache when it can answer (PAGE_CACHE_ENABLED),
 * else rendered as usual. Called only after this file's redirects.
 */
async function page(request: NextRequest, framable: boolean): Promise<NextResponse> {
  const cached = await answerFromPageCache(request, { framable, securityHeaders });
  return cached ?? nextWithCsp(framable);
}

/**
 * A page's answer depends on Accept: an agent that asks for text/markdown
 * gets it as Markdown (lib/agent/markdown-page.ts), so every page says so.
 * Next adds its own Vary values to the response after this one.
 */
function varyAccept(response: NextResponse): NextResponse {
  const vary = response.headers.get('vary');
  if (!vary) response.headers.set('Vary', 'Accept');
  else if (!/(?:^|,)\s*accept\s*(?:,|$)/i.test(vary))
    response.headers.set('Vary', `${vary}, Accept`);
  return response;
}

const publicPaths = [
  '/',
  '/about',
  '/contact',
  '/help',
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
  // For developers, and search, Markdown and MCP for AI agents (8 Dec 2026)
  '/developers',
  '/developers/webhooks',
  '/developers/api',
  '/developers/agents',
  // The community feed, with no sign-in (posts' own pages are public like any other)
  '/community',
  '/community-guidelines',
  // Enterprise "Contact Sales" page — sits under /billing/* but is
  // intentionally guest-accessible (B2B lead capture). The page itself
  // renders DashboardLayout for logged-in users and PublicLayout for
  // guests, so no proxy-level redirect is needed here.
  '/billing/quote',
  // The Assisted Hiring quote (27 Nov 2026): the same, for its own form
  '/billing/quote/assisted-hiring',
];
// Auth paths where authenticated users should be redirected away (no reason to visit)
const guestOnlyPaths = ['/auth/login', '/auth/register', '/auth/forgot-password', '/portal/login'];
// Auth paths accessible regardless of auth state (needed post-login)
const authPaths = [...guestOnlyPaths, '/auth/reset-password', '/auth/verify-email'];

/**
 * `/super-admin` admits ADMIN as well.
 *
 * The admin console is ONE set of pages shared by both roles, unlocked
 * per-item by PBAC grants (see `Sidebar.tsx#adminConsoleStructure`). An
 * admin granted `whatsapp.inbox.view` opens the real
 * `/super-admin/whatsapp` page rather than a duplicate maintained under
 * `/admin`. The path prefix is a legacy URL, not an authorisation claim.
 *
 * Actual authorisation happens in two places that this middleware cannot
 * and should not replicate:
 *   • `DashboardLayout`'s `requiredPermission` gates the render.
 *   • Every API endpoint re-checks via `requirePermission`.
 *
 * This map only answers "does this path need a login, and which roles' pages
 * are these" (another role's signed-in user is sent to their own dashboard),
 * which is why the comment below about client-side enforcement still holds.
 */
const rolePrefixMap: Record<string, string[]> = {
  '/candidate': ['CANDIDATE'],
  '/employer': ['EMPLOYER'],
  '/admin': ['ADMIN', 'SUPER_ADMIN'],
  '/super-admin': ['ADMIN', 'SUPER_ADMIN'],
};

const roleDashboards: Record<string, string> = {
  CANDIDATE: '/candidate',
  EMPLOYER: '/employer',
  ADMIN: '/admin',
  SUPER_ADMIN: '/super-admin',
};

/** Decode JWT payload without verification (Edge-compatible, no crypto needed — just for routing).
 *  Returns null if the token is malformed or expired so the middleware treats it as unauthenticated. */
function getRoleFromToken(token: string): string | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    // base64url → base64 → decode
    const payload = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = atob(payload);
    const data = JSON.parse(json) as { role?: string; exp?: number };
    // Treat expired tokens as unauthenticated to prevent redirect loops
    if (data.exp && data.exp * 1000 < Date.now()) return null;
    return data.role || null;
  } catch {
    return null;
  }
}

export async function proxy(request: NextRequest) {
  // The app has no server actions, so a request naming one is a scanner probing
  // for the server-action exploit: turn it away before Next tries to decode it.
  if (request.headers.has('next-action')) {
    return new NextResponse(null, { status: 404 });
  }

  // Search for AI agents (lib/agent/search/handler.ts): every method is
  // answered here, the HTTP QUERY method too, which route handlers don't take
  if (request.nextUrl.pathname === AGENT_SEARCH_PATH) {
    return agentSearchResponse(request);
  }
  // The discovery files agents read (the catalogs, tdmrep.json, the MCP server
  // card) are counted for the AI agents dashboard (lib/agent/traffic.ts, 11 Dec 2026)
  const started = Date.now();
  const discovery = (res: NextResponse): NextResponse => {
    const file = discoveryFileAt(request.nextUrl.pathname);
    if (file) recordDiscovery(request.headers, file, request.method, res.status, started);
    return res;
  };
  // Our API catalog (RFC 9727, lib/api-catalog.ts): the APIs we offer, for machines
  if (request.nextUrl.pathname === API_CATALOG_PATH) {
    return discovery(apiCatalogResponse(request));
  }
  // The /.well-known files made by code (lib/well-known.ts): security.txt,
  // tdmrep.json, passkey-endpoints and ai-catalog.json
  const wellKnown = wellKnownResponse(request);
  if (wellKnown) return discovery(wellKnown);
  // Our MCP server and its card (lib/agent/mcp): for agents, never a page
  if (request.nextUrl.pathname === MCP_PATH) return mcpResponse(request);
  if (request.nextUrl.pathname === MCP_SERVER_CARD_PATH) {
    return discovery(mcpServerCardResponse(request));
  }

  // The page cache asking this process for a page to store: render it with
  // the placeholder nonce, which every visitor's copy replaces with their own.
  if (isPageCacheFill(request)) {
    return nextWithCsp(false, PLACEHOLDER_NONCE);
  }

  const { pathname } = request.nextUrl;
  // A heatmap preview (visitor analytics): the console frames the live page.
  // It may be framed by this site only, and shows the page itself even to a
  // signed-in viewer (no redirect to their dashboard)
  const framable = request.nextUrl.searchParams.get('ha_heatmap') === '1';

  // A page at its Markdown address (/about.md, /index.html.md: the llms.txt
  // convention, lib/agent/markdown-alias.ts): its Markdown whatever the
  // Accept, before the file rule below (the address has a dot) and before
  // any sign-in redirect, as for Accept: text/markdown
  const markdownTarget = markdownAliasTarget(pathname);
  if (markdownTarget) return answerMarkdownAddress(request, markdownTarget);

  // The proxy to the API answers with JSON and files, never a page, and sets
  // its own policy (app/api/proxy/[...path]/route.ts): a page policy set here
  // would win over a file's sandbox, since Next keeps the middleware's header
  if (pathname.startsWith('/api/proxy/')) return NextResponse.next();

  // Allow static assets, API routes, etc.
  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/api') ||
    pathname.startsWith('/favicon') ||
    pathname.includes('.')
  ) {
    return nextWithCsp(framable);
  }

  // An AI agent asking for this page as Markdown (lib/agent/markdown-page.ts):
  // the page as a signed-out visitor sees it, whoever asks, so before any
  // sign-in redirect. When it can't be read as Markdown, the HTML page.
  if (wantsMarkdownPage(request)) {
    const markdown = await answerAsMarkdown(request);
    if (markdown) return markdown;
  }

  return varyAccept(await routePage(request, pathname, framable));
}

/** A page request's answer: its redirects and sign-in checks, then the page itself. */
async function routePage(
  request: NextRequest,
  pathname: string,
  framable: boolean,
): Promise<NextResponse> {
  const token = request.cookies.get('ha_access_token')?.value;

  // Homepage: authenticated users go to their dashboard, guests see
  // landing page. Exception: `?stayhome=1` is an explicit opt-out used
  // by the "Visit Homepage" entry in the dashboard account dropdown —
  // the user is already in their dashboard and consciously wants to
  // see the marketing page (e.g. to grab a public link, check copy,
  // demo to a friend). Without this bypass that link bounces straight
  // back to the dashboard. Any OTHER navigation to `/` (typing the URL,
  // following an external link, etc.) still redirects to the dashboard.
  if (pathname === '/') {
    if (token && !framable && request.nextUrl.searchParams.get('stayhome') !== '1') {
      const role = getRoleFromToken(token);
      const dashboard = role && roleDashboards[role];
      if (dashboard) {
        return NextResponse.redirect(new URL(dashboard, request.url));
      }
    }
    return page(request, framable);
  }

  // Other public paths (about, contact, etc.) — no auth check needed
  if (publicPaths.includes(pathname)) {
    return page(request, framable);
  }

  // Auth/portal paths: redirect authenticated users away from login/register pages
  if (authPaths.some((p) => pathname.startsWith(p))) {
    if (token && !framable && guestOnlyPaths.some((p) => pathname.startsWith(p))) {
      const role = getRoleFromToken(token);
      // Only redirect if the token is valid AND not expired.
      // If role is null (expired/invalid JWT), let the user through to the login page
      // so they can re-authenticate. Stale cookies are cleaned up by the BFF on next getMe().
      if (role) {
        // Signed in already (in another tab, say): the page the sign-in was
        // for, not another sign-in page; without one, their dashboard. A page
        // their role can't open sends them on to their dashboard (below).
        const wanted = safeRedirectPath(request.nextUrl.searchParams.get('redirect'));
        const target = wanted && !authPaths.some((p) => wanted.startsWith(p)) ? wanted : null;
        return NextResponse.redirect(new URL(target ?? roleDashboards[role] ?? '/', request.url));
      }
    }
    return nextWithCsp(framable);
  }

  // Role-less account links from emails (/settings/security, /profile, …):
  // straight to the signed-in role's own page. Signed out: sign in, then
  // back here. An expired token passes through to the page at that path,
  // which resolves the role once the session refreshes.
  if (isAccountLink(pathname)) {
    if (!token) {
      const loginUrl = new URL('/auth/login', request.url);
      loginUrl.searchParams.set('redirect', `${pathname}${request.nextUrl.search}`);
      return NextResponse.redirect(loginUrl);
    }
    const role = getRoleFromToken(token);
    const target = role && accountLinkTarget(pathname, role);
    if (target) return NextResponse.redirect(new URL(target, request.url));
    return nextWithCsp(framable);
  }

  // Protected paths: check if the path requires a specific role
  for (const [prefix, roles] of Object.entries(rolePrefixMap)) {
    // A whole path segment: `/employer` guards the employer dashboard, not the
    // public `/employers/*` pages (feeds docs, notice and opt-out links).
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) {
      // If no token, redirect to login
      if (!token) {
        // The section's own sign-in (a candidate's, an employer's, the staff
        // portal), as DashboardLayout's check does; it was the chooser (5 Dec 2026)
        // Back to the whole address, its query with it: `?action=apply`, a
        // search's filters or a tab were dropped before (22 Dec 2026)
        const loginUrl = new URL(loginPathFor(pathname), request.url);
        loginUrl.searchParams.set('redirect', `${pathname}${request.nextUrl.search}`);
        return NextResponse.redirect(loginUrl);
      }
      // Signed in with another role (staff on /candidate/profile): their own
      // dashboard, before the page loads and asks the API for what that role
      // can't have (18 Nov 2026: three refused requests a visit). Only a
      // current token's role decides; an expired one goes on to the page, and
      // DashboardLayout checks once the session refreshes.
      const role = getRoleFromToken(token);
      const dashboard = role && !framable && !roles.includes(role) ? roleDashboards[role] : null;
      if (dashboard) return NextResponse.redirect(new URL(dashboard, request.url));
      // Permissions within the role are enforced client-side by DashboardLayout
      return nextWithCsp(framable);
    }
  }

  // Notifications page requires auth
  if (pathname === '/notifications') {
    if (!token) {
      const loginUrl = new URL('/auth/login', request.url);
      loginUrl.searchParams.set('redirect', `${pathname}${request.nextUrl.search}`);
      return NextResponse.redirect(loginUrl);
    }
  }

  // Everything else: the job, company and other public pages among them
  // (the page cache answers only its own groups, lib/page-cache/policy.ts).
  return page(request, framable);
}

export const config = {
  matcher: [
    // `monitoring` is the Sentry tunnelRoute (next.config.ts). It MUST be
    // excluded here — Sentry's docs warn that if the middleware matches the
    // tunnel route, client-side error reporting fails (the /monitoring 500s).
    '/((?!_next/static|_next/image|favicon.ico|monitoring|\\.well-known|.*\\.(?:svg|png|jpg|jpeg|gif|webp|txt|xml|woff2)$).*)',
    // Search for AI agents and the API catalog: the /.well-known addresses answered
    // here (lib/agent, lib/api-catalog.ts)
    '/.well-known/search',
    '/.well-known/api-catalog',
    // The /.well-known files made by code (lib/well-known.ts). Literals: Next
    // reads the matcher before the code runs (WELL_KNOWN_PATHS lists the same)
    '/.well-known/security.txt',
    '/.well-known/tdmrep.json',
    '/.well-known/passkey-endpoints',
    '/.well-known/ai-catalog.json',
  ],
};
