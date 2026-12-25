/**
 * The visit: who (a visitor and session id), where it came from (campaign
 * tags, ad click ids, the referring site, the landing page), for Hire Adda's
 * own conversion tracking (lib/analytics/first-party.ts, backend
 * src/tracking).
 *
 * What is kept depends on the consent choice (lib/analytics/consent.ts):
 * - Analytics consent: a visitor id (localStorage, `ha_vid`) and a session
 *   that ends after 30 minutes idle or with a new campaign, in the `ha_trk`
 *   cookie with the visit's source.
 * - Marketing consent only: the `ha_trk` cookie with the source and Meta's
 *   browser ids, no visitor or session id.
 * - No choice yet, declined, or Do Not Track: nothing is stored; the page
 *   keeps an id in memory, so one page's steps join up and nothing more. Once
 *   analytics is allowed, the visit goes on under that id.
 *
 * `ha_trk` is base64url of a query string, on the site's domain so the API
 * reads it too (a Google sign-in returns to api.hireadda.in); the BFF passes
 * it to the backend as `x-ha-trk` (app/api/auth/_lib/tracking-header.ts).
 * Never holds a name, email, phone number or an ad click's id itself.
 */
import Cookies from 'js-cookie';
import { hasAnalyticsConsent, hasMarketingConsent, trackingLevel } from './consent';

const VID_KEY = 'ha_vid';
const COOKIE = 'ha_trk';
const SESSION_IDLE_S = 30 * 60;
const CLICK_IDS = [
  'gclid',
  'gbraid',
  'wbraid',
  'fbclid',
  'msclkid',
  'ttclid',
  'li_fat_id',
  'twclid',
  'rdt_cid',
  'ScCid',
  'epik',
  'qclid',
] as const;
const UTM = ['source', 'medium', 'campaign', 'term', 'content'] as const;
type Utm = Partial<Record<(typeof UTM)[number], string>>;

/** Query keys a third-party tag may see in a page address (all others are dropped) */
export const SAFE_QUERY_KEYS = new Set<string>([
  ...UTM.map((k) => `utm_${k}`),
  ...CLICK_IDS,
  'utm_id',
  'q',
  'query',
  'keyword',
  'location',
  'category',
  'page',
  'sort',
  'type',
  'ref',
]);
/** Private areas: their addresses keep only the campaign keys (and their clicks no words: page-tracker.ts) */
export const PRIVATE_PREFIXES = [
  '/candidate',
  '/employer',
  '/vendor',
  '/dashboard',
  '/billing',
  '/settings',
  '/messages',
  '/notifications',
  '/account',
];
const EMAILISH = /[^\s@/]+@[^\s@/]+\.[^\s@/]+/;
const PHONEISH = /^\+?[\d\s().-]{8,20}$/;
const TOKENISH = /^(?=.*\d)(?=.*[A-Za-z])[A-Za-z0-9_]{20,}$/;
/**
 * Sites a visitor passes through without coming from them: the payment page
 * (Razorpay) and a sign-in provider returning to the site. Arriving from one
 * is not a source (GA4's "unwanted referrals"; set the same in GA4's admin).
 */
const UNWANTED_REFERRERS = ['razorpay.com', 'rzp.io', 'accounts.google.com'];
const unwantedReferrer = (host: string) =>
  UNWANTED_REFERRERS.some((h) => host === h || host.endsWith(`.${h}`));

const TOKEN_PATHS = [
  '/company-claim/info/',
  '/company-claim/onboard/',
  '/employers/notice/',
  '/employers/opt-out/confirm/',
  '/verify-employment/',
];

const isBrowser = () => typeof window !== 'undefined';

export function newId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  } catch {
    return '00000000-0000-4000-8000-000000000000';
  }
}

// ═══════════════════════════════════════════════════════════════════════
// Safe addresses
// ═══════════════════════════════════════════════════════════════════════

/** A path without access tokens or email addresses */
export function safePath(pathname: string): string {
  let path = pathname || '/';
  if (TOKEN_PATHS.some((p) => path.startsWith(p))) {
    path = `${path.slice(0, path.lastIndexOf('/') + 1)}:token`;
  }
  return path
    .split('/')
    .map((s) => (TOKENISH.test(s) ? ':token' : EMAILISH.test(decodeSafe(s)) ? ':email' : s))
    .join('/');
}

function decodeSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/**
 * The page's address as a third-party tag may see it: no access token, no
 * email or phone number, only the query keys that are campaign or search
 * terms (and in private areas only the campaign ones).
 */
export function safeLocation(href?: string): string {
  if (!isBrowser()) return '';
  try {
    const url = new URL(href ?? window.location.href);
    const priv = PRIVATE_PREFIXES.some(
      (p) => url.pathname === p || url.pathname.startsWith(`${p}/`),
    );
    const kept = new URLSearchParams();
    url.searchParams.forEach((value, key) => {
      if (!SAFE_QUERY_KEYS.has(key)) return;
      if (priv && !key.startsWith('utm_') && !(CLICK_IDS as readonly string[]).includes(key))
        return;
      if (EMAILISH.test(value) || PHONEISH.test(value)) return;
      kept.append(key, value.slice(0, 200));
    });
    const query = kept.toString();
    return `${url.origin}${safePath(url.pathname)}${query ? `?${query}` : ''}`;
  } catch {
    return '';
  }
}

// ═══════════════════════════════════════════════════════════════════════
// The visit's source
// ═══════════════════════════════════════════════════════════════════════

interface Source {
  utm: Utm;
  click: string | null;
  /** fbclid, to make Meta's _fbc when the pixel hasn't */
  fbclid: string | null;
  referrer: string | null;
  landing: string;
}

/** Read once per page load: the address the visitor arrived at */
let landingSource: Source | null = null;
/** Without consent: this page load's ids */
const pageVisit = { sid: '', isNew: true };

function cleanTag(value: string | null): string | undefined {
  if (!value) return undefined;
  const v = value.trim().slice(0, 150);
  if (!v || EMAILISH.test(v) || PHONEISH.test(v)) return undefined;
  return v;
}

function readLanding(): Source {
  if (landingSource) return landingSource;
  const url = new URL(window.location.href);
  const utm: Utm = {};
  for (const k of UTM) {
    const v = cleanTag(url.searchParams.get(`utm_${k}`));
    if (v) utm[k] = v;
  }
  const click = CLICK_IDS.find((k) => url.searchParams.get(k)) ?? null;
  let referrer: string | null = null;
  try {
    // A sign-in provider's return (/auth/callback) isn't where the visit came from
    if (document.referrer && !url.pathname.startsWith('/auth/callback')) {
      const host = new URL(document.referrer).hostname.replace(/^www\./, '');
      if (host && host !== url.hostname.replace(/^www\./, '') && !unwantedReferrer(host)) {
        referrer = host;
      }
    }
  } catch {
    // no referrer
  }
  landingSource = {
    utm,
    click,
    fbclid: url.searchParams.get('fbclid'),
    referrer,
    landing: safePath(url.pathname),
  };
  return landingSource;
}

/** The arrival brought a campaign or ad click (starts a new session, as GA does) */
const isCampaignArrival = (s: Source) => Boolean(s.click || s.utm.source || s.utm.campaign);

// ═══════════════════════════════════════════════════════════════════════
// The cookie
// ═══════════════════════════════════════════════════════════════════════

type Stored = Record<string, string>;

function readCookie(): Stored | null {
  try {
    const raw = Cookies.get(COOKIE);
    if (!raw || !/^[A-Za-z0-9_-]+$/.test(raw)) return null;
    const padded = raw.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4));
    const text = new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
    return Object.fromEntries(new URLSearchParams(text));
  } catch {
    return null;
  }
}

function cookieDomain(): string | undefined {
  const host = window.location.hostname;
  return host === 'hireadda.in' || host.endsWith('.hireadda.in') ? '.hireadda.in' : undefined;
}

function writeCookie(values: Stored): void {
  try {
    const query = new URLSearchParams(
      Object.entries(values).filter(([, v]) => v !== undefined && v !== ''),
    ).toString();
    const bytes = new TextEncoder().encode(query);
    const b64 = btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    Cookies.set(COOKIE, b64, {
      expires: SESSION_IDLE_S / 86400,
      path: '/',
      sameSite: 'Lax',
      secure: window.location.protocol === 'https:',
      domain: cookieDomain(),
    });
  } catch {
    // cookies off: the page's beacons still carry the source
  }
}

export function clearTrackingStorage(): void {
  if (!isBrowser()) return;
  try {
    Cookies.remove(COOKIE, { path: '/', domain: cookieDomain() });
    Cookies.remove(COOKIE, { path: '/' });
    window.localStorage.removeItem(VID_KEY);
  } catch {
    // nothing kept
  }
}

function readGa(): { g?: string; gs?: string } {
  const out: { g?: string; gs?: string } = {};
  const ga = Cookies.get('_ga');
  const m = ga?.match(/^GA\d\.\d\.(\d+\.\d+)$/);
  if (m) out.g = m[1];
  const gaId = process.env.NEXT_PUBLIC_GA_ID?.replace(/^G-/, '');
  const session = gaId ? Cookies.get(`_ga_${gaId}`) : undefined;
  if (session) {
    // GS1.1.<session id>.… or GS2.1.s<session id>$o…
    const s1 = session.match(/^GS1\.\d\.(\d{9,11})\./);
    const s2 = session.match(/^GS2\.\d\.s(\d{9,11})\$/);
    const id = s1?.[1] ?? s2?.[1];
    if (id) out.gs = id;
  }
  return out;
}

function readMeta(fbclid: string | null): { fbp?: string; fbc?: string } {
  const fbp = Cookies.get('_fbp');
  let fbc = Cookies.get('_fbc');
  if (!fbc && fbclid && /^[A-Za-z0-9_-]{10,500}$/.test(fbclid)) {
    fbc = `fb.1.${Date.now()}.${fbclid}`;
  }
  return {
    ...(fbp && /^fb\.\d\.\d{10,14}\.\d{1,20}$/.test(fbp) ? { fbp } : {}),
    ...(fbc && /^fb\.\d\.\d{10,14}\.[A-Za-z0-9_-]{10,500}$/.test(fbc) ? { fbc } : {}),
  };
}

// ═══════════════════════════════════════════════════════════════════════
// The visit, as the beacons and the API see it
// ═══════════════════════════════════════════════════════════════════════

export interface VisitContext {
  vid?: string;
  sid: string;
  level: 'FULL' | 'BASIC' | 'ANONYMOUS';
  ref?: string;
  lp?: string;
  utm?: Utm;
  click?: string;
  /** This page load started the session */
  isNewSession: boolean;
}

function visitorId(): string | undefined {
  try {
    let vid = window.localStorage.getItem(VID_KEY);
    if (!vid || !/^[0-9a-f-]{36}$/i.test(vid)) {
      vid = newId();
      window.localStorage.setItem(VID_KEY, vid);
    }
    return vid;
  } catch {
    return undefined;
  }
}

/**
 * Note the page the visitor is on: keeps the session alive (or starts one),
 * rewrites `ha_trk` with what the consent allows, and returns the visit.
 */
export function touchVisit(pathname?: string): VisitContext {
  const level = isBrowser() ? trackingLevel() : 'ANONYMOUS';
  if (!isBrowser()) return { sid: '', level, isNewSession: false };
  const landing = readLanding();
  const analytics = hasAnalyticsConsent();
  const marketing = hasMarketingConsent();

  if (!analytics && !marketing) {
    // Nothing kept: a visit cookie left from a consent that no longer stands
    // (withdrawn, or asked again after a policy change) goes too
    if (Cookies.get(COOKIE)) clearTrackingStorage();
    // One id for this page load
    if (!pageVisit.sid) pageVisit.sid = newId();
    const isNew = pageVisit.isNew;
    pageVisit.isNew = false;
    return {
      sid: pageVisit.sid,
      level,
      ref: landing.referrer ?? undefined,
      lp: landing.landing,
      utm: Object.keys(landing.utm).length ? landing.utm : undefined,
      click: landing.click ?? undefined,
      isNewSession: isNew,
    };
  }

  const stored = readCookie();
  const startNew =
    !stored ||
    (analytics && !stored.s) ||
    (pageVisit.isNew &&
      isCampaignArrival(landing) &&
      (stored.uc ?? '') + (stored.us ?? '') + (stored.k ?? '') !==
        (landing.utm.campaign ?? '') + (landing.utm.source ?? '') + (landing.click ?? ''));

  const source: Stored = startNew
    ? {
        us: landing.utm.source ?? '',
        um: landing.utm.medium ?? '',
        uc: landing.utm.campaign ?? '',
        ut: landing.utm.term ?? '',
        uo: landing.utm.content ?? '',
        k: landing.click ?? '',
        lp: landing.landing,
        r: landing.referrer ?? '',
      }
    : {
        us: stored.us ?? '',
        um: stored.um ?? '',
        uc: stored.uc ?? '',
        ut: stored.ut ?? '',
        uo: stored.uo ?? '',
        k: stored.k ?? '',
        lp: stored.lp ?? '',
        r: stored.r ?? '',
      };

  // Cookies accepted on this page: the visit goes on under the id it had in
  // memory. With a new one, the pages before and after the choice were two
  // visits, and what the first one led to was lost (until 24 Dec 2026)
  const goesOn = analytics && startNew && !pageVisit.isNew ? pageVisit.sid : '';
  const sid = analytics
    ? goesOn || (startNew ? newId() : (stored?.s ?? newId()))
    : pageVisit.sid || newId();
  pageVisit.sid = analytics ? '' : sid;
  const vid = analytics ? visitorId() : undefined;
  const values: Stored = {
    ca: analytics ? '1' : '0',
    cm: marketing ? '1' : '0',
    ...(analytics && vid ? { v: vid } : {}),
    ...(analytics ? { s: sid } : {}),
    ...source,
    p: safePath(pathname ?? window.location.pathname),
    ...(analytics ? readGa() : {}),
    ...(marketing ? readMeta(landing.fbclid) : {}),
  };
  writeCookie(values);
  pageVisit.isNew = false;

  const utm: Utm = {};
  if (source.us) utm.source = source.us;
  if (source.um) utm.medium = source.um;
  if (source.uc) utm.campaign = source.uc;
  if (source.ut) utm.term = source.ut;
  if (source.uo) utm.content = source.uo;
  return {
    vid,
    sid,
    level,
    ref: source.r || undefined,
    lp: source.lp || undefined,
    utm: Object.keys(utm).length ? utm : undefined,
    click: source.k || undefined,
    isNewSession: startNew && !goesOn,
  };
}

/** The visit as it stands, without starting anything (what a beacon carries) */
export function currentVisit(): Omit<VisitContext, 'isNewSession'> {
  if (!isBrowser()) return { sid: '', level: 'ANONYMOUS' };
  const level = trackingLevel();
  const stored = hasAnalyticsConsent() || hasMarketingConsent() ? readCookie() : null;
  if (stored) {
    const utm: Utm = {};
    if (stored.us) utm.source = stored.us;
    if (stored.um) utm.medium = stored.um;
    if (stored.uc) utm.campaign = stored.uc;
    if (stored.ut) utm.term = stored.ut;
    if (stored.uo) utm.content = stored.uo;
    if (!stored.s && !pageVisit.sid) pageVisit.sid = newId();
    return {
      vid: stored.v,
      sid: stored.s || pageVisit.sid,
      level,
      ref: stored.r || undefined,
      lp: stored.lp || undefined,
      utm: Object.keys(utm).length ? utm : undefined,
      click: stored.k || undefined,
    };
  }
  const landing = readLanding();
  if (!pageVisit.sid) pageVisit.sid = newId();
  return {
    sid: pageVisit.sid,
    level,
    ref: landing.referrer ?? undefined,
    lp: landing.landing,
    utm: Object.keys(landing.utm).length ? landing.utm : undefined,
    click: landing.click ?? undefined,
  };
}

/**
 * The address the visitor landed on, as GA4 may see it, while the address
 * bar no longer has its campaign tags (consent given after moving on): GA4
 * reads the source from the first page view's location.
 */
export function landingLocationForGa(): string | null {
  if (!isBrowser()) return null;
  const landing = readLanding();
  if (!isCampaignArrival(landing)) return null;
  const now = new URL(window.location.href);
  if (CLICK_IDS.some((k) => now.searchParams.get(k)) || now.searchParams.get('utm_source'))
    return null;
  const url = new URL(safeLocation());
  for (const k of UTM) {
    const v = landing.utm[k];
    if (v) url.searchParams.set(`utm_${k}`, v);
  }
  return url.toString();
}
