/**
 * The /.well-known files made by code (9 Dec 2026), answered from proxy.ts
 * (lib/well-known-response.ts): a route under the dot-folder isn't one
 * Next.js can be relied on to serve (lib/api-catalog.ts says the same).
 *
 * - security.txt (RFC 9116): our security contacts. Its Expires renews
 *   itself, always SECURITY_TXT_DAYS from today (the RFC wants less than a
 *   year). It was a file in public/ that someone had to diary: it would have
 *   gone stale on 11 Apr 2027.
 * - tdmrep.json (W3C TDMRep): text and data mining is allowed on the public
 *   pages while AI_TRAINING_ALLOWED (lib/agent/site.ts), and reserved in the
 *   private areas robots.txt closes to every crawler (lib/crawl-policy.ts).
 *   Off the live site, reserved everywhere.
 * - passkey-endpoints (W3C Passkey Endpoints): where password managers send
 *   someone to add or manage a passkey. /settings/security opens the
 *   signed-in role's own Security tab (lib/account-links.ts).
 * - ai-catalog.json: where our MCP server's card is (MCP server discovery,
 *   lib/agent/mcp).
 *
 * The rest of /.well-known is files in public/.well-known (mta-sts.txt,
 * gpc.json, dnt-policy.txt, assetlinks.json, apple-app-site-association,
 * traffic-advice); change-password is a redirect (next.config.ts); search
 * and api-catalog are lib/agent/search and lib/api-catalog.ts. Pure: the
 * tests and the /legal page read these too.
 */
import { AI_TRAINING_ALLOWED, siteOrigin } from '@/lib/agent/site';
import { MCP_SERVER_CARD_PATH, MCP_SERVER_ID } from '@/lib/agent/mcp/protocol';
import { isLiveSite, PRIVATE_DISALLOW_PATHS } from '@/lib/crawl-policy';

export const SECURITY_TXT_PATH = '/.well-known/security.txt';
export const TDMREP_PATH = '/.well-known/tdmrep.json';
export const PASSKEY_ENDPOINTS_PATH = '/.well-known/passkey-endpoints';
export const AI_CATALOG_PATH = '/.well-known/ai-catalog.json';

/** How far ahead security.txt's Expires is: under the RFC's year, renewed every day */
export const SECURITY_TXT_DAYS = 180;

/** The live site, and the hosts that send their security.txt to it */
const LIVE_ORIGIN = 'https://hireadda.in';
/** www.hireadda.in: every address redirects (308) to the same one on hireadda.in */
const WWW_ORIGIN = 'https://www.hireadda.in';
/** The API's host: its own /.well-known/security.txt redirects to ours (backend well-known.controller.ts) */
export const API_ORIGIN = 'https://api.hireadda.in';

/** Where a signed-in person adds and manages passkeys (the role's own Security tab) */
export const PASSKEYS_PATH = '/settings/security';

const DAY_MS = 24 * 60 * 60 * 1000;

/** The start of `now`'s day (UTC) plus SECURITY_TXT_DAYS, as RFC 9116 writes a date */
export function securityTxtExpires(now: Date = new Date()): string {
  const today = Math.floor(now.getTime() / DAY_MS) * DAY_MS;
  return new Date(today + SECURITY_TXT_DAYS * DAY_MS).toISOString();
}

/**
 * The hosts whose /.well-known/security.txt is this file: the site, www
 * (redirects to the site) and the API (redirects here). RFC 9116 asks a
 * researcher not to trust a file whose Canonical doesn't name the address
 * they fetched it from.
 */
function canonicalOrigins(origin: string): string[] {
  // Those hosts are the live site's: a copy elsewhere (staging, a laptop) names only itself
  return origin === LIVE_ORIGIN ? [LIVE_ORIGIN, WWW_ORIGIN, API_ORIGIN] : [origin];
}

/** security.txt (RFC 9116): every field the earlier hand-kept file had, Expires made fresh */
export function securityTxt(origin: string = siteOrigin(), now: Date = new Date()): string {
  return [
    '# Hire Adda: security contacts (RFC 9116, https://securitytxt.org/).',
    '# Made by code (frontend lib/well-known.ts): Expires renews itself, always',
    `# ${SECURITY_TXT_DAYS} days ahead.`,
    '#',
    '# Policy is our vulnerability disclosure policy: how to report, what is in',
    '# scope, the rules, response times and safe harbour. Acknowledgments thanks',
    '# the researchers who reported to us.',
    '',
    'Contact: mailto:security@hireadda.in',
    'Contact: mailto:admin@hireadda.in',
    `Expires: ${securityTxtExpires(now)}`,
    'Preferred-Languages: en, hi',
    ...canonicalOrigins(origin).map((o) => `Canonical: ${o}${SECURITY_TXT_PATH}`),
    `Policy: ${origin}/security#disclosure`,
    `Acknowledgments: ${origin}/security#acknowledgements`,
    '',
    '# We are a job site, so this is more than boilerplate: security roles are',
    '# posted on the job board alongside everything else.',
    `Hiring: ${origin}/jobs`,
    '',
  ].join('\n');
}

/** One TDMRep rule: where it applies, and whether text and data mining rights are reserved */
export interface TdmRule {
  location: string;
  'tdm-reservation': 0 | 1;
}

/**
 * tdmrep.json (W3C TDMRep, CG Final Report 2024): the first rule that
 * matches is the one that counts, so the private areas come first. Their
 * paths are robots.txt's, read the same way (a prefix; * and $ as there).
 */
export function tdmRep(live: boolean = isLiveSite()): TdmRule[] {
  if (!live) return [{ location: '/', 'tdm-reservation': 1 }];
  return [
    ...PRIVATE_DISALLOW_PATHS.map((location): TdmRule => ({ location, 'tdm-reservation': 1 })),
    { location: '/', 'tdm-reservation': AI_TRAINING_ALLOWED ? 0 : 1 },
  ];
}

/** passkey-endpoints (W3C Passkey Endpoints): where to add a passkey, and where to manage them */
export function passkeyEndpoints(origin: string = siteOrigin()): {
  enroll: string;
  manage: string;
} {
  return { enroll: `${origin}${PASSKEYS_PATH}`, manage: `${origin}${PASSKEYS_PATH}` };
}

/** ai-catalog.json: our MCP server's card, for clients that look a domain's servers up */
export function aiCatalog(origin: string = siteOrigin()) {
  const host = new URL(origin).host;
  return {
    specVersion: '1.0',
    entries: [
      {
        identifier: `urn:air:${host}:mcp:${MCP_SERVER_ID}`,
        type: 'application/mcp-server-card+json',
        url: `${origin}${MCP_SERVER_CARD_PATH}`,
      },
    ],
  };
}
