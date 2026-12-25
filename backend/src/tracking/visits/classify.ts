/**
 * What a page view is, for the visitor analytics (16 Nov 2026): the kind of
 * page its address is (`/jobs/[job]`, a company, a landing page…), the
 * channel its visit came through, the browser and system, and where the
 * visitor is (Cloudflare's headers; no IP address is kept).
 *
 * All pure: the page views keep the results (tracking/visits/ingest.ts), so a
 * report groups by them without parsing anything again.
 */

import { headerText } from '../../utils/header-text';
import { clickIdOf } from '../click-ids';

// ═══════════════════════════════════════════════════════════════════════
// The kind of page
// ═══════════════════════════════════════════════════════════════════════

export type PageType =
  | 'home'
  | 'job_search'
  | 'job_landing'
  | 'job'
  | 'company_search'
  | 'company_landing'
  | 'company'
  | 'company_jobs'
  | 'company_reviews'
  | 'company_claim'
  | 'auth_register'
  | 'auth_login'
  | 'auth'
  | 'pricing'
  | 'checkout'
  | 'enquiry'
  | 'contact'
  | 'vendors'
  | 'community'
  | 'community_post'
  | 'help'
  | 'legal'
  | 'candidate_dashboard'
  | 'employer_dashboard'
  | 'billing'
  | 'other';

export const PAGE_TYPE_LABEL: Record<PageType, string> = {
  home: 'Home page',
  job_search: 'Job search',
  job_landing: 'Job landing pages',
  job: 'Job pages',
  company_search: 'Company search',
  company_landing: 'Company landing pages',
  company: 'Company profiles',
  company_jobs: 'A company’s jobs',
  company_reviews: 'Company reviews',
  company_claim: 'Company claims',
  auth_register: 'Sign-up pages',
  auth_login: 'Sign-in pages',
  auth: 'Other account pages',
  pricing: 'Pricing',
  checkout: 'Checkout',
  enquiry: 'Hiring enquiry',
  contact: 'Contact',
  vendors: 'Vendors',
  community: 'Community feed',
  community_post: 'Community posts',
  help: 'Help and support',
  legal: 'Policies',
  candidate_dashboard: 'Candidate dashboard',
  employer_dashboard: 'Employer dashboard',
  billing: 'Billing',
  other: 'Other pages',
};

/** A job's address: its title's words, then an 8-letter short id (frontend lib/job-slug-resolver.ts) */
const SHORTID_SUFFIX = /-[a-z0-9]{8}$/;
/** A landing whose last word is an 8-letter place reads like a short id: not a job */
const ENDS_IN_CITY =
  /(?:-(?:jobs|vacancies|careers|openings|recruitment|experience)-in-|^hiring-.+-in-|-recruitment-)[a-z]{8}$|-district$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUMERIC = /^\d+$/;
const LEGAL = new Set([
  'privacy',
  'terms',
  'cookie-policy',
  'refund-policy',
  'disclaimer',
  'accessibility',
  'security',
  'legal',
  'community-guidelines',
]);

/** An id-like segment as its placeholder; any other segment as it is */
function generic(segment: string): string {
  if (UUID.test(segment) || NUMERIC.test(segment)) return '[id]';
  if (segment === ':token') return '[token]';
  if (segment === ':email') return '[email]';
  return segment;
}

/** The address's kind ("/jobs/[job]") and the page's type */
export function classifyPath(path: string): { route: string; pageType: PageType } {
  const clean = (path.split(/[?#]/)[0] || '/').replace(/\/+$/, '') || '/';
  const s = clean.split('/').filter(Boolean);
  const [a, b, c, d] = s;
  if (s.length === 0) return { route: '/', pageType: 'home' };

  switch (a) {
    case 'jobs': {
      if (s.length === 1) return { route: '/jobs', pageType: 'job_search' };
      if (b === 'in') return { route: '/jobs/in/[place]', pageType: 'job_landing' };
      if (['category', 'department', 'qualification', 'collection'].includes(b) && c) {
        return { route: `/jobs/${b}/[${b}]`, pageType: 'job_landing' };
      }
      if (s.length === 2 && SHORTID_SUFFIX.test(b) && !ENDS_IN_CITY.test(b)) {
        return { route: '/jobs/[job]', pageType: 'job' };
      }
      return { route: '/jobs/[landing]', pageType: 'job_landing' };
    }
    case 'companies': {
      if (s.length === 1) return { route: '/companies', pageType: 'company_search' };
      if (b === 'in') return { route: '/companies/in/[city]', pageType: 'company_landing' };
      if (['category', 'collection', 'industry'].includes(b) && c) {
        return {
          route: `/companies/${b}/[${b}]${d === 'in' ? '/in/[place]' : ''}`,
          pageType: 'company_landing',
        };
      }
      if (s.length === 2) return { route: '/companies/[slug]', pageType: 'company' };
      if (c === 'jobs') {
        return {
          route:
            d === 'in'
              ? '/companies/[slug]/jobs/in/[place]'
              : d
                ? '/companies/[slug]/jobs/[combo]'
                : '/companies/[slug]/jobs',
          pageType: 'company_jobs',
        };
      }
      if (c === 'reviews') {
        return {
          route: d === 'write' ? '/companies/[slug]/reviews/write' : '/companies/[slug]/reviews',
          pageType: 'company_reviews',
        };
      }
      if (c === 'claim') return { route: '/companies/[slug]/claim', pageType: 'company_claim' };
      return {
        route: `/companies/[slug]/${s.slice(2).map(generic).join('/')}`,
        pageType: 'company',
      };
    }
    case 'company':
      return { route: '/company/[id]', pageType: 'company' };
    case 'auth': {
      if (b === 'register') {
        return { route: `/auth/register${c ? `/${c}` : ''}`, pageType: 'auth_register' };
      }
      if (b === 'login') return { route: `/auth/login${c ? `/${c}` : ''}`, pageType: 'auth_login' };
      return { route: `/auth/${b ?? ''}`.replace(/\/$/, ''), pageType: 'auth' };
    }
    case 'portal':
      return { route: '/portal/login', pageType: 'auth_login' };
    case 'pricing':
      return {
        route:
          b === 'candidate' || b === 'employer'
            ? `/pricing/${b}`
            : b
              ? '/pricing/[slug]'
              : '/pricing',
        pageType: 'pricing',
      };
    case 'billing': {
      const checkout = b === 'checkout' || b === 'upgrade';
      return {
        route: `/${s.map(generic).join('/')}`
          .replace(/\/checkout\/order\/[^/]+$/, '/checkout/order/[orderId]')
          .replace(/\/checkout\/(?!order)[^/]+$/, '/checkout/[code]')
          .replace(/\/upgrade\/[^/]+$/, '/upgrade/[planCode]'),
        pageType: checkout ? 'checkout' : 'billing',
      };
    }
    case 'hiring-enquiry':
      return { route: '/hiring-enquiry', pageType: 'enquiry' };
    case 'contact':
      return { route: '/contact', pageType: 'contact' };
    case 'vendors':
      return {
        route: b === 'in' ? '/vendors/in/[place]' : b ? '/vendors/[slug]' : '/vendors',
        pageType: 'vendors',
      };
    case 'community':
      return b
        ? { route: '/community/[post]', pageType: 'community_post' }
        : { route: '/community', pageType: 'community' };
    case 'help':
    case 'support':
      return { route: `/${s.slice(0, 2).map(generic).join('/')}`, pageType: 'help' };
    case 'candidate':
      return { route: `/${s.map(generic).join('/')}`, pageType: 'candidate_dashboard' };
    case 'employer':
      return { route: `/${s.map(generic).join('/')}`, pageType: 'employer_dashboard' };
    default:
      if (LEGAL.has(a)) return { route: `/${a}`, pageType: 'legal' };
      return { route: `/${s.map(generic).join('/')}`.slice(0, 200), pageType: 'other' };
  }
}

// ═══════════════════════════════════════════════════════════════════════
// The channel
// ═══════════════════════════════════════════════════════════════════════

export const CHANNELS = [
  'Direct',
  'Organic search',
  'Paid search',
  'Organic social',
  'Paid social',
  'Display',
  'Email',
  'WhatsApp & SMS',
  'AI assistants',
  'Affiliates',
  'Referral',
  'Campaign',
] as const;
export type Channel = (typeof CHANNELS)[number];

/** Google's search, and not its other sites or apps: docs.google.com, com.google.android.… */
const SEARCH_HOSTS =
  /^((images|cse)\.)?google\.(com|co|[a-z]{2,3})(\.[a-z]{2})?$|(^|\.)(bing\.com|duckduckgo\.com|yahoo\.[a-z.]+|yandex\.[a-z.]+|baidu\.com|ecosia\.org|search\.brave\.com|startpage\.com|qwant\.com|naver\.com|seznam\.cz|petalsearch\.com)$/;
/** Webmail: a link opened from an email (a search engine's own mail is not its search) */
const MAIL_HOSTS =
  /(^|\.)(mail\.google\.com|mail\.yahoo\.com|outlook\.(live|office|office365)\.com|mail\.zoho\.(com|in)|mail\.rediff\.com|mail\.ru|mail\.proton\.me)$/;
const SOCIAL_HOSTS =
  /(^|\.)(facebook\.com|fb\.com|fb\.me|instagram\.com|linkedin\.com|lnkd\.in|t\.co|twitter\.com|x\.com|youtube\.com|youtu\.be|reddit\.com|pinterest\.[a-z.]+|quora\.com|t\.me|telegram\.org|threads\.net|tiktok\.com|snapchat\.com|sharechat\.com|kooapp\.com|medium\.com)$/;
const MESSAGING_HOSTS = /(^|\.)(whatsapp\.com|wa\.me|messages\.google\.com|messenger\.com)$/;
const AI_HOSTS =
  /(^|\.)(chatgpt\.com|chat\.openai\.com|openai\.com|perplexity\.ai|gemini\.google\.com|bard\.google\.com|copilot\.microsoft\.com|claude\.ai|you\.com|phind\.com|meta\.ai|deepseek\.com|grok\.com)$/;
/** utm_source values that name a social site (Meta's own ads write fb and ig) */
const SOCIAL_SOURCE =
  /facebook|instagram|linkedin|twitter|^(x|fb|ig|meta)$|youtube|reddit|pinterest|quora|telegram|tiktok|snapchat|threads|sharechat/;
const SEARCH_SOURCE = /google|bing|microsoft|yahoo|duckduckgo/;

/** The visit's channel, from its campaign tags, its click tag (tracking/click-ids.ts) and the referring site */
export function channelOf(v: {
  utmSource?: string | null;
  utmMedium?: string | null;
  clickIdType?: string | null;
  referrer?: string | null;
}): Channel {
  const medium = (v.utmMedium ?? '').toLowerCase();
  const source = (v.utmSource ?? '').toLowerCase();
  const ref = (v.referrer ?? '').toLowerCase();
  const tag = clickIdOf(v.clickIdType);
  // Hire Adda opened from its icon (the manifest's start_url): nobody sent it
  if (source === 'pwa') return 'Direct';
  const social =
    SOCIAL_SOURCE.test(source) || SOCIAL_HOSTS.test(ref) || Boolean(tag && tag.medium !== 'cpc');

  // Google's and Microsoft's ad tags, then the social platforms' own
  if (tag?.medium === 'cpc') return 'Paid search';
  if (
    tag?.ad ||
    /^(paid[-_]?social|social[-_]?paid|social[-_]?ads?|cpv|sponsored)$/.test(medium) ||
    // "cpc" and "paid" say paid for, not where: on a social site it is social
    (social && !SEARCH_SOURCE.test(source) && /^(cpc|ppc|cpm|paid|ads?)$/.test(medium))
  ) {
    return 'Paid social';
  }
  if (/^(cpc|ppc|paid|paid[-_]?search|sem|search[-_]?ads?)$/.test(medium)) return 'Paid search';
  if (/^(display|banner|cpm|programmatic|native)$/.test(medium)) return 'Display';
  if (
    /e-?mail|newsletter/.test(medium) ||
    /newsletter|mailchimp|sendgrid|brevo|^email$/.test(source) ||
    MAIL_HOSTS.test(ref)
  ) {
    return 'Email';
  }
  if (
    /whatsapp|sms|push|notification|telegram/.test(medium) ||
    /^(whatsapp|sms)$/.test(source) ||
    MESSAGING_HOSTS.test(ref)
  ) {
    return 'WhatsApp & SMS';
  }
  if (AI_HOSTS.test(ref) || /chatgpt|openai|perplexity|gemini|copilot|claude/.test(source)) {
    return 'AI assistants';
  }
  if (
    /^(social|social[-_]?media|social[-_]?network|sm|organic[-_]?social)$/.test(medium) ||
    social
  ) {
    return 'Organic social';
  }
  if (/affiliate|partner/.test(medium)) return 'Affiliates';
  if (/^(organic|seo)$/.test(medium) || SEARCH_HOSTS.test(ref)) return 'Organic search';
  if (medium === 'referral' || (!source && ref)) return 'Referral';
  if (source || medium || v.clickIdType) return 'Campaign';
  return 'Direct';
}

// ═══════════════════════════════════════════════════════════════════════
// The browser and system
// ═══════════════════════════════════════════════════════════════════════

/** The browser's family, from its user agent (in-app browsers named for their app) */
export function browserOf(ua: string | null | undefined): string | null {
  if (!ua) return null;
  if (/FBAN|FBAV|FB_IAB/.test(ua)) return 'Facebook app';
  if (/Instagram/.test(ua)) return 'Instagram app';
  if (/LinkedInApp/.test(ua)) return 'LinkedIn app';
  if (/WhatsApp/.test(ua)) return 'WhatsApp';
  if (/SamsungBrowser/.test(ua)) return 'Samsung Internet';
  if (/UCBrowser|UCWEB/.test(ua)) return 'UC Browser';
  if (/OPR\/|Opera/.test(ua)) return 'Opera';
  if (/Edg(A|iOS)?\//.test(ua)) return 'Edge';
  if (/Firefox\/|FxiOS/.test(ua)) return 'Firefox';
  if (/CriOS|Chrome\//.test(ua)) return /; wv\)/.test(ua) ? 'Android WebView' : 'Chrome';
  if (/Safari\//.test(ua) && /Version\//.test(ua)) return 'Safari';
  return 'Other';
}

export function osOf(ua: string | null | undefined): string | null {
  if (!ua) return null;
  if (/Android/.test(ua)) return 'Android';
  if (/iPhone|iPad|iPod/.test(ua)) return 'iOS';
  if (/Windows/.test(ua)) return 'Windows';
  if (/CrOS/.test(ua)) return 'ChromeOS';
  if (/Mac OS X|Macintosh/.test(ua)) return 'macOS';
  if (/Linux/.test(ua)) return 'Linux';
  return 'Other';
}

/** A window's width as the heatmaps group it */
export function deviceOfWidth(width: number): 'mobile' | 'tablet' | 'desktop' {
  if (width < 768) return 'mobile';
  if (width < 1024) return 'tablet';
  return 'desktop';
}

// ═══════════════════════════════════════════════════════════════════════
// Where the visitor is
// ═══════════════════════════════════════════════════════════════════════

export interface GeoPlace {
  country: string | null;
  region: string | null;
  city: string | null;
  /** Rounded to a tenth of a degree (about 11 km): a city's area, never an address */
  lat: number | null;
  lon: number | null;
}

type Headers = Record<string, string | string[] | undefined>;

function header(headers: Headers, name: string): string | null {
  const v = headers[name];
  const s = (Array.isArray(v) ? v[0] : v)?.trim();
  // Place names come as UTF-8 that Node read as Latin-1 (utils/header-text)
  return s ? headerText(s).trim().slice(0, 80) || null : null;
}

function coordinate(value: string | null, limit: number): number | null {
  if (!value) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || Math.abs(n) > limit) return null;
  return Math.round(n * 10) / 10;
}

/**
 * Where the request came from, as Cloudflare says: the country always (when it
 * proxies the site), the region, city and their rough position when its
 * "visitor location headers" are switched on. Nothing for a private network.
 */
export function geoOf(headers: Headers): GeoPlace {
  const country = header(headers, 'cf-ipcountry')?.toUpperCase() ?? null;
  const known = country && /^[A-Z]{2}$/.test(country) && country !== 'XX' && country !== 'T1';
  const lat = coordinate(header(headers, 'cf-iplatitude'), 90);
  const lon = coordinate(header(headers, 'cf-iplongitude'), 180);
  return {
    country: known ? country : null,
    region: known ? header(headers, 'cf-region') : null,
    city: known ? header(headers, 'cf-ipcity') : null,
    lat: known && lat !== null && lon !== null ? lat : null,
    lon: known && lat !== null && lon !== null ? lon : null,
  };
}
