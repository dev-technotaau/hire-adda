/**
 * Where a visit came from and what the visitor agreed to, as the browser
 * reports it (conversion tracking, 12 Nov 2026).
 *
 * The browser keeps its ids and the visit's attribution in the first-party
 * `ha_trk` cookie (frontend lib/analytics/attribution.ts), written only with
 * analytics or marketing consent. The BFF passes it on to the API as the
 * `x-ha-trk` header together with the consent choice (`ha_cookie_consent`)
 * and Do Not Track / Global Privacy Control, so a conversion the API records
 * (a sign-up, a payment) carries the visit's source and respects the choice.
 *
 * Everything here is what a browser says about itself: used for counting and
 * attribution only, never to decide what anyone may do. Each value is
 * checked against a strict shape; anything else is dropped.
 */
import type { Request } from 'express';
import { redis } from '../config/redis';
import { CLICK_ID_TYPES } from './click-ids';

export const TRACKING_HEADER = 'x-ha-trk';
/** A signed-in person's last known visit, for conversions recorded outside a request (a payment webhook) */
const USER_CONTEXT_KEY = (userId: string) => `tracking:ctx:${userId}`;
const USER_CONTEXT_TTL_S = 7 * 24 * 60 * 60;
const MAX_HEADER = 2048;

export type TrackingLevel = 'FULL' | 'BASIC' | 'ANONYMOUS';

export interface TrackingContext {
  /** FULL: analytics consent; ANONYMOUS: declined, or not chosen with Do Not Track / GPC; BASIC: not chosen yet */
  level: TrackingLevel;
  /** Marketing consent: the ad platforms may get this visit's conversions */
  marketing: boolean;
  visitorId: string | null;
  sessionId: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmTerm: string | null;
  utmContent: string | null;
  clickIdType: string | null;
  landingPath: string | null;
  /** The referring site's host */
  referrer: string | null;
  /** The page the visitor was on */
  path: string | null;
  /** GA4's client id (`_ga`) and session id (`_ga_<id>`) */
  gaClientId: string | null;
  gaSessionId: string | null;
  /** Meta's browser and click ids (`_fbp`, `_fbc`) */
  fbp: string | null;
  fbc: string | null;
}

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const GA_CLIENT = /^\d{4,12}\.\d{9,11}$/;
const GA_SESSION = /^\d{9,11}$/;
const FBP = /^fb\.\d\.\d{10,14}\.\d{1,20}$/;
const FBC = /^fb\.\d\.\d{10,14}\.[A-Za-z0-9_-]{10,500}$/;
const HOST = /^[a-z0-9.-]{3,253}$/;
const EMAILISH = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const PHONEISH = /^\+?[\d\s().-]{8,20}$/;
/** A path segment that looks like an access token: 20 or more letters and digits, no dashes */
const TOKENISH = /^(?=.*\d)(?=.*[A-Za-z])[A-Za-z0-9_]{20,}$/;
/** Pages whose path carries an access token in its last segment */
const TOKEN_PATHS = [
  '/company-claim/info/',
  '/company-claim/onboard/',
  '/employers/notice/',
  '/employers/opt-out/confirm/',
  '/verify-employment/',
];

/** Free text from a campaign link: trimmed, at most `max`, never an email or a phone number. */
export function cleanText(value: unknown, max = 100): string | null {
  if (typeof value !== 'string') return null;
  const v = value
    // eslint-disable-next-line no-control-regex -- control characters are what it removes
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!v || EMAILISH.test(v) || PHONEISH.test(v)) return null;
  return v.slice(0, max);
}

/**
 * A page's path, without its query, fragment or any access token: what a
 * report may show. Null when it isn't a path on this site.
 */
export function cleanPath(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null;
  let path = value.trim();
  if (!path.startsWith('/')) {
    try {
      path = new URL(path).pathname;
    } catch {
      return null;
    }
  }
  path = path.split(/[?#]/)[0];
  if (TOKEN_PATHS.some((p) => path.startsWith(p))) {
    path = path.slice(0, path.lastIndexOf('/') + 1) + ':token';
  }
  const segments = path
    .split('/')
    .map((s) => (TOKENISH.test(s) ? ':token' : EMAILISH.test(s) ? ':email' : s));
  const clean = segments.join('/').slice(0, 300);
  return clean || '/';
}

/**
 * Sites a visitor passes through without coming from them (the payment page,
 * a sign-in provider's return): never a source, as GA4's unwanted referrals.
 */
const UNWANTED_REFERRERS = ['razorpay.com', 'rzp.io', 'accounts.google.com'];

/**
 * An Android app names itself, not a site: the site each is the app of, so that
 * the reports group both and the channel is right (until 24 Dec 2026 a link in
 * the Gmail app counted as a Google search).
 */
const APP_SITES: Record<string, string> = {
  'com.google.android.gm': 'mail.google.com',
  'com.google.android.googlequicksearchbox': 'google.com',
  'com.google.android.apps.searchlite': 'google.com',
  'com.google.android.apps.bard': 'gemini.google.com',
  'com.google.android.apps.messaging': 'messages.google.com',
  'com.google.android.youtube': 'youtube.com',
  'com.microsoft.office.outlook': 'outlook.live.com',
  'com.microsoft.bing': 'bing.com',
  'com.yahoo.mobile.client.android.mail': 'mail.yahoo.com',
  'com.openai.chatgpt': 'chatgpt.com',
  'ai.perplexity.app.android': 'perplexity.ai',
  'com.whatsapp': 'whatsapp.com',
  'com.whatsapp.w4b': 'whatsapp.com',
  'com.facebook.katana': 'facebook.com',
  'com.facebook.lite': 'facebook.com',
  'com.instagram.android': 'instagram.com',
  'com.linkedin.android': 'linkedin.com',
  'com.twitter.android': 'x.com',
  'com.reddit.frontpage': 'reddit.com',
  'com.pinterest': 'pinterest.com',
  'com.quora.android': 'quora.com',
  'org.telegram.messenger': 't.me',
};

/** The referring site's host, `www.` dropped; null for this site, a pass-through site or nothing. */
export function referrerHost(value: unknown, ownHosts: string[] = []): string | null {
  if (typeof value !== 'string' || !value) return null;
  let host = value.trim().toLowerCase();
  if (host.includes('/')) {
    try {
      host = new URL(host).hostname.toLowerCase();
    } catch {
      return null;
    }
  }
  host = host.replace(/^www\./, '');
  if (!HOST.test(host)) return null;
  if (Object.hasOwn(APP_SITES, host)) return APP_SITES[host];
  if (ownHosts.some((own) => host === own || host.endsWith(`.${own}`))) return null;
  if (UNWANTED_REFERRERS.some((h) => host === h || host.endsWith(`.${h}`))) return null;
  return host;
}

const CLICK_TYPES = new Set<string>(CLICK_ID_TYPES);

/** The click id's kind (gclid, fbclid…); null for anything else */
export function cleanClickType(value: unknown): string | null {
  return typeof value === 'string' && CLICK_TYPES.has(value) ? value : null;
}

const id = (value: string | null, shape: RegExp) => (value && shape.test(value) ? value : null);

/** Read the `x-ha-trk` header; null when there is none or it says nothing. */
export function parseTrackingHeader(raw: string | string[] | undefined): TrackingContext | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value || value.length > MAX_HEADER) return null;
  let q: URLSearchParams;
  try {
    q = new URLSearchParams(value);
  } catch {
    return null;
  }
  const ca = q.get('ca');
  const dnt = q.get('dnt') === '1';
  // An explicit choice wins; Do Not Track / Global Privacy Control decide only
  // when there is none (13 Nov 2026: they used to override an explicit "yes").
  // `ca`/`cm` come only from a choice that stands (frontend tracking-header.ts),
  // or from `ha_trk`, which the browser writes only with one.
  const level: TrackingLevel = ca === '1' ? 'FULL' : dnt || ca === '0' ? 'ANONYMOUS' : 'BASIC';
  const marketing = q.get('cm') === '1';
  const full = level === 'FULL';
  return {
    level,
    marketing,
    visitorId: full ? id(q.get('v'), UUID_V4) : null,
    sessionId: full ? id(q.get('s'), UUID_V4) : null,
    utmSource: cleanText(q.get('us')),
    utmMedium: cleanText(q.get('um')),
    utmCampaign: cleanText(q.get('uc'), 150),
    utmTerm: cleanText(q.get('ut')),
    utmContent: cleanText(q.get('uo')),
    clickIdType: cleanClickType(q.get('k')),
    landingPath: cleanPath(q.get('lp')),
    referrer: referrerHost(q.get('r')),
    path: cleanPath(q.get('p')),
    gaClientId: full ? id(q.get('g'), GA_CLIENT) : null,
    gaSessionId: full ? id(q.get('gs'), GA_SESSION) : null,
    fbp: marketing ? id(q.get('fbp'), FBP) : null,
    fbc: marketing ? id(q.get('fbc'), FBC) : null,
  };
}

/**
 * The request's tracking context, when the browser sent one: the BFF's
 * header, else (a request straight to the API, like a Google or LinkedIn
 * sign-in's return) the `ha_trk` cookie itself (base64url of the same query),
 * which the browser writes on the site's domain, with the browser's Do Not
 * Track / Global Privacy Control.
 */
export function requestTrackingContext(req: Request | undefined): TrackingContext | null {
  if (!req) return null;
  const header = parseTrackingHeader(req.headers[TRACKING_HEADER]);
  if (header) return header;
  const cookie = (req.cookies as Record<string, unknown> | undefined)?.ha_trk;
  if (typeof cookie !== 'string' || !/^[A-Za-z0-9_-]{1,1800}$/.test(cookie)) return null;
  const query = Buffer.from(cookie, 'base64url').toString('utf8');
  const dnt = req.get('dnt') === '1' || req.get('sec-gpc') === '1';
  return parseTrackingHeader(dnt ? `dnt=1&${query}` : query);
}

/** Remember a signed-in person's visit (a week), for conversions recorded without a request. */
export function rememberUserContext(userId: string, ctx: TrackingContext): void {
  if (ctx.level === 'ANONYMOUS') {
    redis.del(USER_CONTEXT_KEY(userId)).catch(() => undefined);
    return;
  }
  redis
    .set(USER_CONTEXT_KEY(userId), JSON.stringify(ctx), 'EX', USER_CONTEXT_TTL_S)
    .catch(() => undefined);
}

/** A signed-in person's last known visit; null when none is kept. */
export async function recallUserContext(userId: string): Promise<TrackingContext | null> {
  try {
    const raw = await redis.get(USER_CONTEXT_KEY(userId));
    return raw ? (JSON.parse(raw) as TrackingContext) : null;
  } catch {
    return null;
  }
}

/** Mobile, tablet or desktop, from the user agent */
export function deviceOf(userAgent: string | null | undefined): string | null {
  if (!userAgent) return null;
  if (/ipad|tablet|kindle|silk|playbook|(android(?!.*mobile))/i.test(userAgent)) return 'tablet';
  if (/mobi|iphone|ipod|android|blackberry|opera mini|iemobile|wpdesktop/i.test(userAgent)) {
    return 'mobile';
  }
  return 'desktop';
}

export const BOT_AGENT =
  /bot|crawl|spider|slurp|facebookexternalhit|embedly|preview|headless|lighthouse|pingdom|monitor/i;
