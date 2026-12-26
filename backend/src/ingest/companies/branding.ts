import type { ExternalJobLink, JobSource, JobSourceBoard } from '@prisma/client';
import { CompanyClaimStatus, CompanyOrigin, JobSourceKind, Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { AppError } from '../../middleware/error';
import { SEARCH_TAGS, bumpTags, companySlugTag } from '../../services/cache-tags';
import { acquireLock, releaseLock } from '../../utils/distributed-lock';
import { outsideFetch } from '../../utils/egress-proxy';
import { detectJobBoard } from '../discovery/ats-fingerprints';
import { extractJobPostingNodes } from '../extract/jobposting-jsonld';
import { ingestHttp } from '../http/client';
import { crawlAs, crawlContext } from '../http/crawl-context';
import { isHeld } from '../http/held';
import type { NormalisedJob } from '../types';
import {
  afterCareersLogo,
  careersLogoOf,
  defaultIconCandidates,
  imageUrlOf,
  isWebsiteIcon,
  largestIconFrame,
  logoCandidatesFrom,
  lookOnWhite,
  pageNamesOf,
  siteBelongsTo,
  type LogoLook,
  type WebsiteLogoCandidate,
  type WebsiteLogoHow,
} from './website-logo';

/**
 * Logos and covers for the company profiles the engine creates (owner
 * decision, 29 Oct 2026).
 *
 * The logo is the employer's own, as its careers stack publishes it: in the
 * job's data (careers sites' JSON-LD, partner and employer feeds), Workable's
 * account API, or the JobPosting JSON-LD on the job's page (Greenhouse,
 * Lever, Ashby, Breezy and most others put `hiringOrganization.logo` there for
 * search engines). Only where the source's licence and field policy allow
 * logos (`allowLogo`, `fields.logo`). The engine's own client fetches it
 * (robots and the safe-host rule on every hop); Cloudinary converts it to PNG,
 * SVG included, and pads the square sizes, so no third-party image is decoded
 * here (sharp's SVG and HEIF libraries have open advisories).
 *
 * When none of that gives a logo, the employer's own website does (owner
 * decision, 1 Nov 2026; website-logo.ts): the logo its home page declares or
 * shows, then the logo its careers site names (a Workday job page's `og:image`),
 * then the site's icons. Same licence gate, same client, and each image is tried
 * out first, since a home page can offer a white logo that wouldn't show on our
 * white cards. Existing companies without a logo are looked up the same way by
 * the hourly upkeep; a logo in place is never put at risk by any of this. A look
 * the engine holds back (a stop, a daily limit) changes nothing: the company
 * stays due.
 *
 * The cover is never copied: it is drawn here from the logo's colours, or
 * from the company name when there is no logo.
 *
 * `externalBranding` records where each part came from (for takedowns) and
 * which parts a super-admin removed or replaced, which upkeep then leaves
 * alone. Claimed and native profiles are never touched; an opt-out clears
 * both images.
 */

const FOLDER = 'hire_adda/companies/external';
/** Square logo sizes (thumbnail, small, medium), padded on white */
const LOGO_SIZES = [100, 200, 400] as const;
/** Cover sizes (thumbnail, small, medium) below the 1920×640 original */
const COVER_SIZES = [
  [480, 160],
  [960, 320],
  [1440, 480],
] as const;
const COVER_WIDTH = 1920;
const COVER_HEIGHT = 640;
/** Smaller than this is a favicon or a tracking pixel, not a logo */
const MIN_LOGO_PX = 32;
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const MAX_PAGE_BYTES = 3 * 1024 * 1024;
/** Records looked at for a logo (each a distinct source and board) */
const MAX_CANDIDATES = 3;
const DAY_MS = 24 * 60 * 60 * 1000;
/** A found logo is checked again monthly; a miss weekly; an error the next day */
const RECHECK_FOUND_MS = 30 * DAY_MS;
const RECHECK_MISSING_MS = 7 * DAY_MS;
const RECHECK_ERROR_MS = DAY_MS;
/** Companies branded per hourly upkeep run */
export const BRANDING_BATCH = 25;
/** A wide logo may be this short: 150×30 is a fine wordmark, 32×16 a stray graphic */
const MIN_WIDE_LOGO_WIDTH = 64;
const MIN_WIDE_LOGO_HEIGHT = 16;
/** Addresses tried for an employer's website (many answer only on www, or only without) */
const MAX_WEBSITE_ADDRESSES = 4;
/** Images tried out for a logo, across the website and the careers site */
const MAX_WEBSITE_IMAGES = 6;
/** A white logo on a dark tile beats a smaller icon than this */
const GOOD_ICON_PX = 96;
/** The tile behind a white logo that would vanish on white */
const DARK_TILE = 'rgb:1f2937';
/** A record's page that is gone says nothing: another of the board's records is tried */
const RECORDS_PER_BOARD = 2;
/** The whole look at an employer's website: no more addresses or images after this */
const WEBSITE_BUDGET_MS = 90_000;
/** An upkeep run starts no new company after this */
const BRANDING_RUN_MS = 20 * 60_000;
/** A request begun just before the look's deadline still gets this long */
const REQUEST_GRACE_MS = 30_000;
/** How long "Fetch again" waits before telling the super-admin it is still working */
const REFETCH_WAIT_MS = 25_000;

type LogoVia = 'feed' | 'workable-account' | 'job-page' | 'website' | 'admin' | 'existing';
type LockKind = 'removed' | 'replaced' | 'opt-out';
/** How a look at the employer's website went */
export type WebsiteOutcome =
  | 'found'
  | 'no-website'
  | 'not-this-company'
  | 'refused'
  | 'unreachable'
  | 'no-image'
  | 'skipped';

interface PartLock {
  kind: LockKind;
  by: string | null;
  at: string;
}

export interface BrandingState {
  version: 1;
  logo: {
    via: LogoVia;
    sourceKey?: string | null;
    boardKey?: string | null;
    recordId?: string | null;
    /** The page or API the logo's URL was read from */
    pageUrl?: string | null;
    /** The image as the employer publishes it */
    imageUrl?: string | null;
    /** Where on the employer's website, or its careers site's named logo */
    how?: WebsiteLogoHow | 'careers-site';
    /** A white logo: its sizes are on a dark tile, not on white */
    tile?: 'dark';
    format?: string | null;
    width?: number | null;
    height?: number | null;
    colour?: string | null;
    publicId?: string | null;
    fetchedAt: string;
  } | null;
  cover: {
    kind: 'generated' | 'admin';
    from?: 'logo' | 'name';
    colour?: string | null;
    publicId?: string | null;
    madeAt: string;
  } | null;
  website?: { value: string; via: LogoVia; at: string };
  /** Parts a super-admin removed or replaced, or an opt-out cleared: upkeep leaves them */
  locked?: { logo?: PartLock; cover?: PartLock };
  /** The last look at the employer's website. Upkeep looks once for any company without one */
  websiteCheck?: { at: string; outcome: WebsiteOutcome; url?: string | null };
  checkedAt?: string;
  nextCheckAt?: string;
  lastOutcome?: string;
  lastError?: string | null;
}

export type BrandingPart = 'logo' | 'cover';

/** A record to look for the company's logo in */
export type BrandingCandidate = Pick<
  ExternalJobLink,
  'id' | 'sourceId' | 'boardId' | 'sourceUrl' | 'normalised'
>;
type Candidate = BrandingCandidate;

interface FoundLogo {
  imageUrl: string;
  via: Extract<LogoVia, 'feed' | 'workable-account' | 'job-page'>;
  pageUrl: string | null;
  website: string | null;
  sourceKey: string;
  boardKey: string | null;
  recordId: string;
}

/** What one of a company's records says about its logo and website. */
interface LogoLookup {
  found: FoundLogo | null;
  /** The logo its careers site's pages name: after the employer's website, before its icons */
  careersLogo: FoundLogo | null;
  /** The employer's website as its careers stack gives it, logo or no logo */
  website: { value: string; via: FoundLogo['via'] } | null;
  /** The record's page could not be read: it may be gone, so another record can be tried */
  pageFailed?: boolean;
}

interface UploadedImage {
  url: string;
  variants: { thumbnail: string; small: string; medium: string; original: string };
  publicId: string;
  width: number;
  height: number;
  colour: string | null;
}

const COMPANY_SELECT = {
  id: true,
  slug: true,
  companyName: true,
  origin: true,
  claimStatus: true,
  userId: true,
  mergedIntoId: true,
  publicSearchable: true,
  logo: true,
  coverImage: true,
  website: true,
  primaryDomain: true,
  externalBranding: true,
} satisfies Prisma.CompanyProfileSelect;

type BrandableCompany = Prisma.CompanyProfileGetPayload<{ select: typeof COMPANY_SELECT }>;

// ── State ───────────────────────────────────────────────────────────────

function stateOf(value: unknown): BrandingState {
  const v = value && typeof value === 'object' ? (value as Partial<BrandingState>) : {};
  return {
    version: 1,
    logo: v.logo ?? null,
    cover: v.cover ?? null,
    ...(v.website ? { website: v.website } : {}),
    ...(v.locked ? { locked: v.locked } : {}),
    ...(v.websiteCheck ? { websiteCheck: v.websiteCheck } : {}),
    ...(v.checkedAt ? { checkedAt: v.checkedAt } : {}),
    ...(v.nextCheckAt ? { nextCheckAt: v.nextCheckAt } : {}),
    ...(v.lastOutcome ? { lastOutcome: v.lastOutcome } : {}),
    ...(v.lastError ? { lastError: v.lastError } : {}),
  };
}

function isManaged(
  c: Pick<BrandableCompany, 'origin' | 'claimStatus' | 'userId' | 'mergedIntoId'>
) {
  return (
    c.origin === CompanyOrigin.EXTERNAL &&
    c.claimStatus === CompanyClaimStatus.UNCLAIMED &&
    !c.userId &&
    !c.mergedIntoId
  );
}

async function bumpCompany(slug: string | null): Promise<void> {
  await bumpTags([SEARCH_TAGS.employers, ...(slug ? [companySlugTag(slug)] : [])]).catch(() => {});
}

// ── Finding the logo ────────────────────────────────────────────────────

function httpUrl(value: string, base?: string | null): string | null {
  try {
    const url = new URL(value.trim(), base ?? undefined);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function stringsOf(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

const NOT_A_COMPANY_SITE =
  /(^|\.)(linkedin|facebook|twitter|x|instagram|youtube|wikipedia|glassdoor|crunchbase|naukri|indeed)\.(com|org|in)$/i;

/** An applicant-tracking platform's own host: where the jobs are, never the employer's website. */
const ATS_HOST =
  /(^|\.)(workable\.com|lever\.co|greenhouse\.io|ashbyhq\.com|smartrecruiters\.com|myworkdayjobs\.com|myworkdaysite\.com|oraclecloud\.com|breezy\.hr|bamboohr\.com|teamtailor\.com|recruitee\.com|applytojob\.com|personio\.(de|com)|icims\.com|taleo\.net|successfactors\.(com|eu)|jobs2web\.com|jobvite\.com|zohorecruit\.(com|in)|darwinbox\.(in|com)|keka\.com|freshteam\.com)$/i;

/** The employer's own website from a `sameAs`/`url` value: never an ATS or a social profile. */
function companySiteOf(values: string[], base: string | null): string | null {
  for (const raw of values) {
    const url = httpUrl(raw, base);
    if (!url) continue;
    const { origin, hostname } = new URL(url);
    if (detectJobBoard(url) || ATS_HOST.test(hostname) || NOT_A_COMPANY_SITE.test(hostname)) {
      continue;
    }
    return origin;
  }
  return null;
}

/** The company's logo and website, as one of its records' sources publishes them. */
async function findLogo(
  candidate: Candidate,
  source: JobSource,
  board: Pick<JobSourceBoard, 'boardKey'> | null
): Promise<LogoLookup> {
  const base = {
    sourceKey: source.key,
    boardKey: board?.boardKey ?? null,
    recordId: candidate.id,
  };
  const job = candidate.normalised as unknown as Partial<NormalisedJob> | null;
  const jobSite = job?.companyWebsite ? companySiteOf([job.companyWebsite], null) : null;
  const siteOnly = (site: string | null, via: FoundLogo['via']): LogoLookup => ({
    found: null,
    careersLogo: null,
    website: site ? { value: site, via } : null,
  });
  // The job's own data: careers sites' JSON-LD, partner and employer feeds.
  const fromFeed = job?.companyLogoUrl ? httpUrl(job.companyLogoUrl, candidate.sourceUrl) : null;
  if (fromFeed) {
    return {
      ...siteOnly(jobSite, 'feed'),
      found: {
        ...base,
        imageUrl: fromFeed,
        via: 'feed',
        pageUrl: candidate.sourceUrl,
        website: jobSite,
      },
    };
  }
  // Workable's job pages carry no JSON-LD; its account API has the logo.
  if (source.kind === JobSourceKind.WORKABLE_FEED && board?.boardKey) {
    const apiUrl = `https://apply.workable.com/api/v1/accounts/${encodeURIComponent(board.boardKey)}`;
    const { res, data } = await ingestHttp.getJson<{ logo?: unknown; url?: unknown }>(apiUrl, {
      maxBytes: 1024 * 1024,
      timeoutMs: 20_000,
      retries: 1,
    });
    const logo = res.outcome === 'ok' ? imageUrlOf(data?.logo) : null;
    const imageUrl = logo ? httpUrl(logo, apiUrl) : null;
    const site = companySiteOf(stringsOf(data?.url), null);
    const lookup = siteOnly(site ?? jobSite, 'workable-account');
    if (!imageUrl) return lookup;
    return {
      ...lookup,
      found: {
        ...base,
        imageUrl,
        via: 'workable-account',
        pageUrl: apiUrl,
        website: site,
      },
    };
  }
  // The job's page: the JobPosting JSON-LD's hiringOrganization.
  const pageUrl = httpUrl(candidate.sourceUrl);
  if (!pageUrl) return siteOnly(jobSite, 'feed');
  const res = await ingestHttp.request(pageUrl, {
    accept: 'text/html,application/xhtml+xml',
    maxBytes: MAX_PAGE_BYTES,
    timeoutMs: 30_000,
    retries: 1,
  });
  if (res.outcome !== 'ok') return { ...siteOnly(jobSite, 'feed'), pageFailed: true };
  let pageSite: string | null = null;
  for (const node of extractJobPostingNodes(res.body)) {
    const raw = (node as Record<string, unknown>).hiringOrganization;
    const org = (Array.isArray(raw) ? raw[0] : raw) as Record<string, unknown> | undefined;
    if (!org || typeof org !== 'object') continue;
    const site = companySiteOf([...stringsOf(org.sameAs), ...stringsOf(org.url)], res.url);
    pageSite ??= site;
    const logo = imageUrlOf(org.logo);
    const imageUrl = logo ? httpUrl(logo, res.url) : null;
    if (!imageUrl) continue;
    return {
      ...siteOnly(site ?? jobSite, 'job-page'),
      found: {
        ...base,
        imageUrl,
        via: 'job-page',
        pageUrl: res.url,
        website: site,
      },
    };
  }
  // No JSON-LD logo: the logo the page names for sharing, kept for after the website.
  const careersImage = careersLogoOf(res.body, res.url);
  return {
    ...siteOnly(pageSite ?? jobSite, 'job-page'),
    careersLogo: careersImage
      ? {
          ...base,
          imageUrl: careersImage,
          via: 'job-page',
          pageUrl: res.url,
          website: pageSite ?? jobSite,
        }
      : null,
  };
}

// ── Images ──────────────────────────────────────────────────────────────

type ImageKind = 'png' | 'jpeg' | 'gif' | 'webp' | 'svg';

/** What the bytes are; null for anything that isn't a plain logo format. */
export function sniffImage(buf: Buffer): ImageKind | null {
  if (buf.length >= 8 && buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') return 'png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.length >= 6 && /^GIF8[79]a$/.test(buf.toString('ascii', 0, 6))) return 'gif';
  if (
    buf.length >= 12 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'webp';
  }
  const head = buf
    .toString('utf8', 0, Math.min(buf.length, 4096))
    .replace(/^\uFEFF/, '')
    .trimStart();
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(head)) {
    return 'svg';
  }
  return null;
}

/** The eager sizes' URLs, in the order they were asked for (the SDK's type leaves `eager` out). */
function eagerUrls(result: object): string[] {
  const eager = (result as { eager?: Array<{ secure_url?: string }> }).eager;
  return (eager ?? []).map((e) => e.secure_url ?? '');
}

const LOGO_FORMATS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'ico'];

/** The size rule for a logo: a wide wordmark may be shorter, where the caller allows it. */
function bigEnough(width: number, height: number, wideOk: boolean): boolean {
  if (width >= MIN_LOGO_PX && height >= MIN_LOGO_PX) return true;
  return wideOk && width >= MIN_WIDE_LOGO_WIDTH && height >= MIN_WIDE_LOGO_HEIGHT;
}

/** Upload a logo: PNG, at most 512 px, with padded square sizes. Null if it is too small. */
async function uploadLogo(
  companyId: string,
  bytes: Buffer,
  kind: ImageKind | 'ico',
  opts: { wideOk?: boolean; background?: string } = {}
): Promise<UploadedImage | null> {
  const { uploadImage, deleteImage } = await import('../../config/cloudinary');
  const result = await uploadImage(bytes, {
    folder: FOLDER,
    public_id: `${companyId}-logo`,
    overwrite: true,
    invalidate: true,
    resource_type: 'image',
    format: 'png',
    colors: true,
    allowed_formats: LOGO_FORMATS,
    // A vector logo is drawn at full size; a bitmap is only ever shrunk.
    transformation: [{ width: 512, height: 512, crop: kind === 'svg' ? 'fit' : 'limit' }],
    eager: LOGO_SIZES.map((size) => ({
      width: size,
      height: size,
      crop: 'pad',
      background: opts.background ?? 'white',
      format: 'png',
    })),
  });
  if (!bigEnough(result.width ?? 0, result.height ?? 0, opts.wideOk ?? false)) {
    await deleteImage(result.public_id).catch(() => {});
    return null;
  }
  const [thumbnail, small, medium] = eagerUrls(result);
  return {
    url: medium || result.secure_url,
    variants: {
      thumbnail: thumbnail || result.secure_url,
      small: small || result.secure_url,
      medium: medium || result.secure_url,
      // A white logo's own file is white on nothing: only its tile shows it.
      original: opts.background ? medium || result.secure_url : result.secure_url,
    },
    publicId: result.public_id,
    width: result.width,
    height: result.height,
    colour: brandColourOf(result.colors),
  };
}

/** Upload a cover (generated, or a super-admin's file): 1920×640 PNG with smaller sizes. */
async function uploadCover(
  companyId: string,
  bytes: Buffer,
  fromFile = false
): Promise<UploadedImage> {
  const { uploadImage } = await import('../../config/cloudinary');
  const result = await uploadImage(bytes, {
    folder: FOLDER,
    public_id: `${companyId}-cover`,
    overwrite: true,
    invalidate: true,
    resource_type: 'image',
    format: 'png',
    allowed_formats: ['png', 'jpg', 'jpeg', 'webp'],
    ...(fromFile
      ? {
          transformation: [
            { width: COVER_WIDTH, height: COVER_HEIGHT, crop: 'fill', gravity: 'auto' },
          ],
        }
      : {}),
    eager: COVER_SIZES.map(([width, height]) => ({ width, height, crop: 'fill', format: 'png' })),
  });
  const [thumbnail, small, medium] = eagerUrls(result);
  return {
    url: result.secure_url,
    variants: {
      thumbnail: thumbnail || result.secure_url,
      small: small || result.secure_url,
      medium: medium || result.secure_url,
      original: result.secure_url,
    },
    publicId: result.public_id,
    width: result.width,
    height: result.height,
    colour: null,
  };
}

async function deleteAsset(publicId: string | null | undefined): Promise<void> {
  if (!publicId) return;
  try {
    const { deleteImage } = await import('../../config/cloudinary');
    await deleteImage(publicId);
  } catch (err) {
    logger.warn('Branding asset not deleted', {
      publicId,
      err: err instanceof Error ? err.message : err,
    });
  }
}

// ── Colours and the generated cover ─────────────────────────────────────

interface Hsl {
  h: number;
  s: number;
  l: number;
}

function hexToHsl(hex: string): Hsl | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(hex.trim());
  if (!m) return null;
  const full =
    m[1].length === 3
      ? m[1]
          .split('')
          .map((c) => c + c)
          .join('')
      : m[1];
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { h: h * 60, s, l };
}

function hslToHex({ h, s, l }: Hsl): string {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return `#${[f(0), f(8), f(4)]
    .map((x) =>
      Math.round(x * 255)
        .toString(16)
        .padStart(2, '0')
    )
    .join('')}`;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * The logo's brand colour from Cloudinary's `colors` ([hex, share] pairs,
 * largest first): the biggest vivid one, else the biggest that isn't near
 * white or black (the background).
 */
export function brandColourOf(colors: unknown): string | null {
  if (!Array.isArray(colors)) return null;
  const parsed = colors
    .filter((c): c is [string, number] => Array.isArray(c) && typeof c[0] === 'string')
    .map(([hex]) => ({ hex, hsl: hexToHsl(hex) }))
    .filter((c): c is { hex: string; hsl: Hsl } => c.hsl !== null);
  const midTone = (c: { hsl: Hsl }) => c.hsl.l >= 0.12 && c.hsl.l <= 0.85;
  const vivid = parsed.find((c) => midTone(c) && c.hsl.s >= 0.25);
  return (vivid ?? parsed.find(midTone))?.hex.slice(0, 7).toLowerCase() ?? null;
}

/** Calm hues for companies without a logo, picked by the name. */
const NAME_HUES = [214, 262, 330, 4, 24, 44, 142, 172, 192, 238];

function nameHsl(seed: string): Hsl {
  let hash = 0;
  for (const ch of seed.toLowerCase()) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return { h: NAME_HUES[hash % NAME_HUES.length], s: 0.62, l: 0.42 };
}

/** A 1920×640 banner: a diagonal gradient in the brand's hue, with soft shapes. */
export function coverSvg(colour: string | null, seed: string): string {
  const base = (colour ? hexToHsl(colour) : null) ?? nameHsl(seed);
  const grey = base.s < 0.08;
  const h = grey ? 215 : base.h;
  const s = grey ? 0.16 : clamp(base.s, 0.35, 0.8);
  const from = hslToHex({ h, s, l: clamp(base.l, 0.34, 0.46) });
  const to = hslToHex({ h: (h + 24) % 360, s, l: clamp(base.l - 0.16, 0.16, 0.3) });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${COVER_WIDTH}" height="${COVER_HEIGHT}" viewBox="0 0 ${COVER_WIDTH} ${COVER_HEIGHT}">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${from}"/>
      <stop offset="1" stop-color="${to}"/>
    </linearGradient>
    <pattern id="p" width="56" height="56" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
      <rect width="2" height="56" fill="#ffffff" fill-opacity="0.05"/>
    </pattern>
  </defs>
  <rect width="${COVER_WIDTH}" height="${COVER_HEIGHT}" fill="url(#g)"/>
  <rect width="${COVER_WIDTH}" height="${COVER_HEIGHT}" fill="url(#p)"/>
  <circle cx="1640" cy="110" r="330" fill="#ffffff" fill-opacity="0.07"/>
  <circle cx="1830" cy="590" r="230" fill="#ffffff" fill-opacity="0.05"/>
  <circle cx="160" cy="640" r="260" fill="#000000" fill-opacity="0.06"/>
</svg>`;
}

async function renderCover(colour: string | null, seed: string): Promise<Buffer> {
  // Our own SVG, never a third party's.
  const sharp = (await import('sharp')).default;
  return sharp(Buffer.from(coverSvg(colour, seed)))
    .png({ compressionLevel: 9 })
    .toBuffer();
}

// ── Branding a company ──────────────────────────────────────────────────

export interface BrandingResult {
  companyId: string;
  outcome:
    | 'branded'
    | 'unchanged'
    | 'no-logo'
    | 'cover-only'
    | 'skipped'
    | 'busy'
    | 'error'
    /** "Fetch again" stopped waiting; the look carries on */
    | 'working';
  logo: boolean;
  cover: boolean;
  website: boolean;
  reason?: string;
}

const boardOf = (link: Pick<Candidate, 'sourceId' | 'boardId'>) =>
  `${link.sourceId}:${link.boardId ?? ''}`;

/**
 * The company's records to look for a logo in: the newest, one per source and board, and
 * one more per board in case the newest's page has gone (logoFromCandidates only reads
 * that one then).
 */
async function candidatesFor(companyId: string): Promise<Candidate[]> {
  const links = await prisma.externalJobLink.findMany({
    where: { companyId },
    orderBy: { lastSeenAt: 'desc' },
    take: 50,
    select: { id: true, sourceId: true, boardId: true, sourceUrl: true, normalised: true },
  });
  const perBoard = new Map<string, number>();
  const out: Candidate[] = [];
  for (const link of links) {
    const key = boardOf(link);
    const taken = perBoard.get(key) ?? 0;
    if (taken === 0 && perBoard.size >= MAX_CANDIDATES) continue;
    if (taken >= RECORDS_PER_BOARD) continue;
    perBoard.set(key, taken + 1);
    out.push(link);
  }
  return out;
}

/**
 * The logo from the first record whose source allows logos and publishes one.
 * `logoAllowed` is the caller's own licence decision for these records (the
 * run publishing them); otherwise each record's source policy decides.
 */
async function logoFromCandidates(
  candidates: Candidate[],
  logoAllowed?: boolean
): Promise<{
  found: FoundLogo | null;
  allowed: boolean;
  careersLogo: FoundLogo | null;
  website: LogoLookup['website'];
}> {
  const { loadSource, policiesFor } = await import('../runner/context');
  let allowed = false;
  let careersLogo: FoundLogo | null = null;
  let website: LogoLookup['website'] = null;
  const read = new Set<string>();
  const pageGone = new Set<string>();
  for (const candidate of candidates) {
    const boardKey = boardOf(candidate);
    // A board's second record only stands in for a first whose page has gone.
    if (read.has(boardKey) && !pageGone.has(boardKey)) continue;
    pageGone.delete(boardKey);
    const source = await loadSource(candidate.sourceId);
    if (!source) continue;
    const board = candidate.boardId
      ? await prisma.jobSourceBoard.findUnique({
          where: { id: candidate.boardId },
          select: { boardKey: true, legalBasis: true },
        })
      : null;
    if (logoAllowed === false) continue;
    if (logoAllowed === undefined) {
      const { policy, fields } = await policiesFor(source, board);
      if (!policy.permissions.allowLogo || !fields.logo) continue;
    }
    allowed = true;
    try {
      read.add(boardKey);
      const lookup = await findLogo(candidate, source, board);
      if (lookup.pageFailed) pageGone.add(boardKey);
      website ??= lookup.website;
      if (lookup.found) return { found: lookup.found, allowed, careersLogo, website };
      careersLogo ??= lookup.careersLogo;
    } catch (err) {
      if (isHeld(err)) throw err;
      logger.debug('Logo lookup failed', {
        recordId: candidate.id,
        err: err instanceof Error ? err.message : err,
      });
    }
  }
  return { found: null, allowed, careersLogo, website };
}

// ── The employer's own website ──────────────────────────────────────────

const WEBSITE_REASON: Record<Exclude<WebsiteOutcome, 'found' | 'skipped'>, string> = {
  'no-website': 'no website is known for this company',
  'not-this-company': "the website doesn't look like this company's",
  refused: 'the website refuses the crawler (robots.txt or a challenge page)',
  unreachable: "the website couldn't be reached",
  'no-image': 'no usable image on the website',
};

/**
 * The client waits out a site's Crawl-delay before each request (Concentrix asks for a
 * minute), as it should, but the look doesn't wait past its deadline for that. The request
 * finishes on its own; its answer just isn't used.
 */
async function beforeDeadline<T>(request: Promise<T>, deadline: number): Promise<T | null> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), Math.max(deadline - Date.now(), 0) + REQUEST_GRACE_MS);
  });
  try {
    return await Promise.race([request, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** The addresses a website may answer on. Many answer on only one of www and the bare name. */
function websiteAddresses(values: string[]): string[] {
  const out: string[] = [];
  for (const value of values) {
    const site = companySiteOf([value], null);
    if (!site) continue;
    const { hostname } = new URL(site);
    const bare = hostname.replace(/^www\./, '');
    for (const address of [`https://${hostname}`, `https://www.${bare}`, `https://${bare}`]) {
      if (!out.includes(address)) out.push(address);
    }
  }
  return out;
}

/**
 * The employer's home page: the images it offers as a logo, and how the look went.
 * A page that answers but can't be read (403, too big) still has its usual icons.
 */
async function readWebsite(
  companyName: string,
  addresses: string[],
  deadline: number
): Promise<{
  outcome: WebsiteOutcome;
  url: string | null;
  images: WebsiteLogoCandidate[];
}> {
  if (addresses.length === 0) return { outcome: 'no-website', url: null, images: [] };
  let outcome: WebsiteOutcome = 'unreachable';
  let answered: string | null = null;
  for (const address of addresses.slice(0, MAX_WEBSITE_ADDRESSES)) {
    if (Date.now() > deadline) break;
    const res = await beforeDeadline(
      ingestHttp.request(address, {
        accept: 'text/html,application/xhtml+xml',
        maxBytes: MAX_PAGE_BYTES,
        maxRedirects: 5,
        timeoutMs: 25_000,
        headersTimeoutMs: 15_000,
        retries: 0,
      }),
      deadline
    );
    if (!res) break;
    if (res.outcome === 'ok' && res.body) {
      if (siteBelongsTo(companyName, res.url, pageNamesOf(res.body))) {
        return {
          outcome: 'no-image',
          url: res.url,
          images: logoCandidatesFrom(res.body, res.url, companyName),
        };
      }
      outcome = 'not-this-company';
    } else if (
      ['challenge', 'robots_disallowed', 'circuit_open', 'rate_limited'].includes(res.outcome)
    ) {
      if (outcome !== 'not-this-company') outcome = 'refused';
    } else if (res.outcome === 'http_error' || res.outcome === 'too_large') {
      answered ??= res.url;
    }
  }
  if (answered && siteBelongsTo(companyName, answered)) {
    return { outcome: 'no-image', url: answered, images: defaultIconCandidates(answered) };
  }
  return { outcome, url: addresses[0], images: [] };
}

/**
 * Try an image under a name of its own first, so that what is live isn't touched until
 * it passes: big enough, and able to show on a white page. What is judged is Cloudinary's
 * own PNG of it, never the third party's bytes (see the note on sharp at the top).
 */
async function tryOutLogo(
  companyId: string,
  bytes: Buffer,
  kind: ImageKind | 'ico'
): Promise<{ look: LogoLook | 'too-small'; width: number; height: number }> {
  const { uploadImage, deleteImage } = await import('../../config/cloudinary');
  const trial = await uploadImage(bytes, {
    folder: FOLDER,
    public_id: `${companyId}-logo-trial`,
    overwrite: true,
    resource_type: 'image',
    format: 'png',
    allowed_formats: LOGO_FORMATS,
    transformation: [{ width: 512, height: 512, crop: kind === 'svg' ? 'fit' : 'limit' }],
  });
  const size = { width: trial.width ?? 0, height: trial.height ?? 0 };
  try {
    if (!bigEnough(size.width, size.height, true)) return { look: 'too-small', ...size };
    const res = await outsideFetch(trial.secure_url, { signal: AbortSignal.timeout(20_000) });
    // Cloudinary not answering says nothing about the logo.
    if (!res.ok) return { look: 'ok', ...size };
    const sharp = (await import('sharp')).default;
    const { data, info } = await sharp(Buffer.from(await res.arrayBuffer()))
      .resize(200, 200, { fit: 'inside', withoutEnlargement: true })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    return { look: lookOnWhite(data, info.width, info.height), ...size };
  } finally {
    await deleteImage(trial.public_id).catch(() => {});
  }
}

interface LogoFound {
  uploaded: UploadedImage;
  kind: ImageKind | 'ico';
  how: WebsiteLogoHow | 'careers-site';
  onDark: boolean;
  imageUrl: string;
  pageUrl: string | null;
  careers: FoundLogo | null;
}

interface LogoFromWebsite {
  outcome: WebsiteOutcome;
  url: string | null;
  logo?: LogoFound;
}

/**
 * The employer's logo from its own website: what the home page declares or shows, then
 * the logo its careers site names, then the site's icons, a blurry last resort. The
 * first image that passes is uploaded under the company's logo name. A white logo waits
 * for anything better, then goes on a dark tile: the way its own site shows it.
 */
async function logoFromWebsite(
  company: Pick<BrandableCompany, 'id' | 'companyName' | 'website' | 'primaryDomain'>,
  hints: string[],
  careersLogo: FoundLogo | null
): Promise<LogoFromWebsite> {
  const deadline = Date.now() + WEBSITE_BUDGET_MS;
  const addresses = websiteAddresses(
    [
      company.website,
      company.primaryDomain ? `https://${company.primaryDomain}` : null,
      ...hints,
    ].filter((v): v is string => Boolean(v))
  );
  const site = await readWebsite(company.companyName, addresses, deadline);

  type Attempt = Omit<WebsiteLogoCandidate, 'how'> & { how: LogoFound['how'] };
  const attempts: Attempt[] = [...site.images];
  if (careersLogo) {
    const next = site.images.findIndex(afterCareersLogo);
    const entry: Attempt = { how: 'careers-site', url: careersLogo.imageUrl };
    attempts.splice(next === -1 ? attempts.length : next, 0, entry);
  }

  const found = (
    attempt: Attempt,
    image: { kind: ImageKind | 'ico' },
    uploaded: UploadedImage,
    onDark: boolean
  ): LogoFromWebsite => {
    const careers = attempt.how === 'careers-site' ? careersLogo : null;
    return {
      outcome: careers ? site.outcome : 'found',
      url: site.url,
      logo: {
        uploaded,
        kind: image.kind,
        how: attempt.how,
        onDark,
        imageUrl: attempt.url,
        pageUrl: careers ? careers.pageUrl : site.url,
        careers,
      },
    };
  };

  let light: { attempt: Attempt; image: { bytes: Buffer; kind: ImageKind | 'ico' } } | null = null;
  let triedOut = 0;
  let judged = 0;
  let failure: unknown = null;
  for (const attempt of attempts) {
    if (triedOut >= MAX_WEBSITE_IMAGES) break;
    // A slow website has had its time, but the careers site is another host: it still gets a turn.
    const careersTurn = attempt.how === 'careers-site';
    if (Date.now() > deadline && !careersTurn) continue;
    try {
      let bytes = attempt.bytes;
      if (!bytes) {
        const res = await beforeDeadline(
          ingestHttp.request(attempt.url, {
            accept: 'image/png,image/svg+xml,image/webp,image/jpeg,image/gif;q=0.9,*/*;q=0.5',
            binary: true,
            maxBytes: MAX_IMAGE_BYTES,
            timeoutMs: 20_000,
            retries: 0,
          }),
          careersTurn ? Date.now() : deadline
        );
        if (res?.outcome !== 'ok' || !res.data) continue;
        bytes = res.data;
      }
      // A favicon file: only its biggest picture, which may well be a PNG.
      const frame = largestIconFrame(bytes);
      const kind = frame ? frame.kind : sniffImage(bytes);
      if (!kind) continue;
      const image = { bytes: frame ? frame.bytes : bytes, kind };
      triedOut++;
      const trial = await tryOutLogo(company.id, image.bytes, image.kind);
      judged++;
      if (trial.look === 'light') {
        light ??= { attempt, image };
        continue;
      }
      if (trial.look !== 'ok') continue;
      if (light && isWebsiteIcon(attempt) && Math.max(trial.width, trial.height) < GOOD_ICON_PX) {
        break;
      }
      const uploaded = await uploadLogo(company.id, image.bytes, image.kind, { wideOk: true });
      if (uploaded) return found(attempt, image, uploaded, false);
    } catch (err) {
      if (isHeld(err)) throw err;
      // A broken image: Cloudinary refuses it. The next one may be fine.
      failure = err;
      logger.debug('Website logo attempt failed', {
        companyId: company.id,
        url: attempt.url,
        err: err instanceof Error ? err.message : err,
      });
    }
  }
  // Not one image could be judged: Cloudinary is down, so try again tomorrow, not next week.
  if (failure && judged === 0) throw failure;
  if (light) {
    const uploaded = await uploadLogo(company.id, light.image.bytes, light.image.kind, {
      wideOk: true,
      background: DARK_TILE,
    });
    if (uploaded) return found(light.attempt, light.image, uploaded, true);
  }
  return { outcome: site.outcome, url: site.url };
}

/**
 * Brand one unclaimed company: its logo (where a source allows one), a
 * missing website, and its generated cover. `force` re-uploads a logo even
 * when the employer's image hasn't changed. `candidates` are the records to
 * look in when the company has none yet (the one that created it), and
 * `logoAllowed` the licence decision of the run that has them. Throws a
 * CrawlHeldError, with nothing saved, when the engine holds a request back.
 */
export function brandCompany(
  companyId: string,
  opts: { force?: boolean; candidates?: Candidate[]; logoAllowed?: boolean } = {}
): Promise<BrandingResult> {
  return crawlAs({ ...crawlContext(), purpose: 'logo' }, () => brand(companyId, opts));
}

async function brand(
  companyId: string,
  opts: { force?: boolean; candidates?: Candidate[]; logoAllowed?: boolean }
): Promise<BrandingResult> {
  const result: BrandingResult = {
    companyId,
    outcome: 'skipped',
    logo: false,
    cover: false,
    website: false,
  };
  const lockKey = `lock:company-branding:${companyId}`;
  // Long enough for the job pages, the employer's website and the uploads.
  const token = await acquireLock(lockKey, 360);
  if (!token) return { ...result, outcome: 'busy' };
  try {
    const company = await prisma.companyProfile.findUnique({
      where: { id: companyId },
      select: COMPANY_SELECT,
    });
    if (!company) return { ...result, reason: 'not found' };
    if (!isManaged(company)) return { ...result, reason: 'claimed, native or merged' };
    if (!company.publicSearchable) return { ...result, reason: 'hidden' };

    const state = stateOf(company.externalBranding);
    const now = new Date();
    const data: Prisma.CompanyProfileUpdateInput = {};
    let recheckMs = RECHECK_MISSING_MS;
    let colour: string | null = state.logo?.colour ?? null;
    let coverFrom: 'logo' | 'name' = colour ? 'logo' : 'name';
    let logoChanged = false;

    try {
      if (!state.locked?.logo) {
        const candidates = opts.candidates ?? (await candidatesFor(companyId));
        const { found, allowed, careersLogo, website } = await logoFromCandidates(
          candidates,
          opts.candidates ? opts.logoAllowed : undefined
        );
        if (found) {
          const same = state.logo?.imageUrl === found.imageUrl && Boolean(company.logo);
          if (same && !opts.force) {
            recheckMs = RECHECK_FOUND_MS;
            result.outcome = 'unchanged';
          } else {
            const res = await ingestHttp.request(found.imageUrl, {
              accept: 'image/png,image/svg+xml,image/webp,image/jpeg,image/gif;q=0.9,*/*;q=0.5',
              binary: true,
              maxBytes: MAX_IMAGE_BYTES,
              timeoutMs: 30_000,
              retries: 1,
            });
            const kind = res.outcome === 'ok' && res.data ? sniffImage(res.data) : null;
            const uploaded = kind && res.data ? await uploadLogo(companyId, res.data, kind) : null;
            if (uploaded) {
              data.logo = uploaded.url;
              data.logoVariants = uploaded.variants;
              state.logo = {
                via: found.via,
                sourceKey: found.sourceKey,
                boardKey: found.boardKey,
                recordId: found.recordId,
                pageUrl: found.pageUrl,
                imageUrl: found.imageUrl,
                format: kind,
                width: uploaded.width,
                height: uploaded.height,
                colour: uploaded.colour,
                publicId: uploaded.publicId,
                fetchedAt: now.toISOString(),
              };
              colour = uploaded.colour;
              coverFrom = colour ? 'logo' : 'name';
              logoChanged = true;
              recheckMs = RECHECK_FOUND_MS;
              result.logo = true;
            } else {
              result.reason =
                res.outcome !== 'ok'
                  ? `the logo could not be fetched (${res.outcome})`
                  : 'the image is not a usable logo';
            }
          }
          if (!company.website && found.website) {
            data.website = found.website;
            state.website = { value: found.website, via: found.via, at: now.toISOString() };
            result.website = true;
          }
        } else if (company.logo && !state.logo) {
          // A logo from before branding (set when the company was created): kept.
          state.logo = { via: 'existing', imageUrl: company.logo, fetchedAt: now.toISOString() };
        } else if (!allowed) {
          result.reason = "no record's source allows logos";
        }

        // The careers stack gave no logo: the employer's own website, under the same licence
        // gate. A logo in place stays out of this, unless "Fetch again" asks for one found
        // here (or uploaded) to be looked up again.
        const lookAgain = opts.force && (Boolean(state.logo?.how) || state.logo?.via === 'admin');
        if (allowed && !result.logo && (!company.logo || lookAgain)) {
          // A careers site on the employer's own host is its website too: about.puma.com.
          const hints = [
            ...(website ? [website.value] : []),
            ...(found?.website ? [found.website] : []),
            ...candidates.map((c) => c.sourceUrl),
          ];
          const site = await logoFromWebsite(company, hints, careersLogo);
          state.websiteCheck = { at: now.toISOString(), outcome: site.outcome, url: site.url };
          if (site.logo) {
            const { uploaded, careers } = site.logo;
            data.logo = uploaded.url;
            data.logoVariants = uploaded.variants;
            state.logo = {
              via: careers ? 'job-page' : 'website',
              how: site.logo.how,
              ...(site.logo.onDark ? { tile: 'dark' as const } : {}),
              sourceKey: careers?.sourceKey ?? null,
              boardKey: careers?.boardKey ?? null,
              recordId: careers?.recordId ?? null,
              pageUrl: site.logo.pageUrl,
              imageUrl: site.logo.imageUrl,
              format: site.logo.kind,
              width: uploaded.width,
              height: uploaded.height,
              colour: uploaded.colour,
              publicId: uploaded.publicId,
              fetchedAt: now.toISOString(),
            };
            colour = uploaded.colour;
            coverFrom = colour ? 'logo' : 'name';
            logoChanged = true;
            recheckMs = RECHECK_FOUND_MS;
            result.logo = true;
            result.reason = undefined;
          } else if (site.outcome !== 'found' && site.outcome !== 'skipped') {
            result.reason ??= WEBSITE_REASON[site.outcome];
          }
        }

        // The employer's website, once known: the careers stack can name it with or without a logo.
        if (!company.website && !data.website && website) {
          data.website = website.value;
          state.website = { value: website.value, via: website.via, at: now.toISOString() };
          result.website = true;
        }
      }

      // The cover: drawn again when the logo (its colours) changed, or when there is none.
      const coverDue =
        !state.locked?.cover &&
        (!company.coverImage ||
          (state.cover?.kind === 'generated' &&
            (logoChanged ||
              state.cover.from !== coverFrom ||
              (state.cover.colour ?? null) !== colour)));
      if (coverDue) {
        const uploaded = await uploadCover(
          companyId,
          await renderCover(colour, company.companyName)
        );
        data.coverImage = uploaded.url;
        data.coverVariants = uploaded.variants;
        state.cover = {
          kind: 'generated',
          from: coverFrom,
          colour,
          publicId: uploaded.publicId,
          madeAt: now.toISOString(),
        };
        result.cover = true;
      }

      state.lastError = null;
      state.lastOutcome = result.logo
        ? 'logo'
        : result.outcome === 'unchanged'
          ? 'unchanged'
          : state.logo
            ? 'kept'
            : 'no-logo';
      result.outcome = result.logo
        ? 'branded'
        : result.outcome === 'unchanged'
          ? 'unchanged'
          : result.cover
            ? 'cover-only'
            : 'no-logo';
    } catch (err) {
      if (isHeld(err)) throw err;
      const message = err instanceof Error ? err.message : String(err);
      state.lastError = message.slice(0, 300);
      state.lastOutcome = 'error';
      recheckMs = RECHECK_ERROR_MS;
      result.outcome = 'error';
      result.reason = message;
      logger.warn('Company branding failed', { companyId, err: message });
    }

    // Whatever happened above, this company has had its turn: see brandDueCompanies.
    state.websiteCheck ??= { at: now.toISOString(), outcome: 'skipped' };
    state.checkedAt = now.toISOString();
    state.nextCheckAt = new Date(now.getTime() + recheckMs).toISOString();
    data.externalBranding = state as unknown as Prisma.InputJsonValue;
    await prisma.companyProfile.update({ where: { id: companyId }, data });
    if (result.logo || result.cover || result.website) await bumpCompany(company.slug);
    return result;
  } finally {
    await releaseLock(lockKey, token);
  }
}

/**
 * Brand a company the engine has just created, from the record that created
 * it, within a time budget: the publish goes on either way, and upkeep picks
 * up whatever this didn't finish. `logoAllowed` is the publishing run's
 * licence decision; without it the record's source policy decides.
 */
export async function brandNewCompany(
  companyId: string,
  candidate: Candidate,
  opts: { logoAllowed?: boolean; budgetMs?: number } = {}
): Promise<void> {
  const budgetMs = opts.budgetMs ?? 25_000;
  const work = brandCompany(companyId, {
    candidates: [candidate],
    logoAllowed: opts.logoAllowed,
  }).catch((err) => {
    // Held back: the hourly upkeep looks again
    if (isHeld(err)) return;
    logger.warn('New company branding failed', {
      companyId,
      err: err instanceof Error ? err.message : err,
    });
  });
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([
    work,
    new Promise((resolve) => {
      timer = setTimeout(resolve, budgetMs);
    }),
  ]);
  clearTimeout(timer);
}

/**
 * Upkeep (hourly): unclaimed companies never branded, or due a check, and any company
 * without a logo that has never had a look at its website. That last one is what
 * brings the companies from before the website step in, at the upkeep's pace, covers
 * and all, whenever their next check would have been. The first one the engine
 * holds back ends the round: it, and those after it, stay due.
 */
export async function brandDueCompanies(batch = BRANDING_BATCH): Promise<{
  checked: number;
  branded: number;
  covers: number;
  errors: number;
  held?: string;
}> {
  const now = new Date().toISOString();
  const due = await prisma.companyProfile.findMany({
    where: {
      origin: CompanyOrigin.EXTERNAL,
      claimStatus: CompanyClaimStatus.UNCLAIMED,
      userId: null,
      mergedIntoId: null,
      publicSearchable: true,
      OR: [
        { externalBranding: { equals: Prisma.DbNull } },
        { externalBranding: { path: ['nextCheckAt'], lt: now } },
        { logo: null, externalBranding: { path: ['websiteCheck', 'at'], equals: Prisma.AnyNull } },
      ],
    },
    orderBy: { createdAt: 'asc' },
    take: batch,
    select: { id: true },
  });
  const out = { checked: 0, branded: 0, covers: 0, errors: 0 };
  const stopAt = Date.now() + BRANDING_RUN_MS;
  for (const { id } of due) {
    // Slow websites shouldn't hold a housekeeping slot for an hour: the rest stay due.
    if (Date.now() > stopAt) break;
    let r: BrandingResult;
    try {
      r = await brandCompany(id);
    } catch (err) {
      if (!isHeld(err)) throw err;
      return { ...out, held: err.message };
    }
    out.checked++;
    if (r.logo) out.branded++;
    if (r.cover) out.covers++;
    if (r.outcome === 'error') out.errors++;
  }
  return out;
}

// ── Opt-outs and the console ────────────────────────────────────────────

/** An opt-out (or takedown): both images cleared, their assets deleted, upkeep stopped. */
export async function clearCompanyBranding(
  companyIds: string[],
  kind: LockKind,
  actorId: string | null = null
): Promise<number> {
  if (companyIds.length === 0) return 0;
  const companies = await prisma.companyProfile.findMany({
    where: { id: { in: companyIds }, origin: CompanyOrigin.EXTERNAL, userId: null },
    select: { id: true, slug: true, logo: true, coverImage: true, externalBranding: true },
  });
  const { extractPublicId } = await import('../../config/cloudinary');
  const at = new Date().toISOString();
  for (const c of companies) {
    if (!c.externalBranding && !c.logo && !c.coverImage) continue;
    const state = stateOf(c.externalBranding);
    // A logo from before branding (set when the company was created) has no recorded asset.
    const cloudinaryId = (url: string | null) =>
      url && url.includes('res.cloudinary.com') ? extractPublicId(url) : null;
    await deleteAsset(state.logo?.publicId ?? cloudinaryId(c.logo));
    await deleteAsset(state.cover?.publicId ?? cloudinaryId(c.coverImage));
    await deleteAsset(`${FOLDER}/${c.id}-logo-trial`);
    const lock: PartLock = { kind, by: actorId, at };
    const next: BrandingState = {
      ...state,
      logo: null,
      cover: null,
      locked: { logo: lock, cover: lock },
    };
    await prisma.companyProfile.update({
      where: { id: c.id },
      data: {
        logo: null,
        logoVariants: Prisma.DbNull,
        coverImage: null,
        coverVariants: Prisma.DbNull,
        externalBranding: next as unknown as Prisma.InputJsonValue,
      },
    });
    await bumpCompany(c.slug);
  }
  return companies.length;
}

async function managedCompany(companyId: string): Promise<BrandableCompany> {
  const company = await prisma.companyProfile.findUnique({
    where: { id: companyId },
    select: COMPANY_SELECT,
  });
  if (!company) throw new AppError('Company not found', 404);
  if (!isManaged(company)) {
    throw new AppError('Only an unclaimed profile the engine created is managed here', 409);
  }
  return company;
}

/** What the console shows of a company's images. */
async function brandingView(companyId: string) {
  return prisma.companyProfile.findUniqueOrThrow({
    where: { id: companyId },
    select: {
      logo: true,
      logoVariants: true,
      coverImage: true,
      coverVariants: true,
      website: true,
      externalBranding: true,
    },
  });
}

/** Fetch again: a super-admin's removals and replacements are undone, and both parts re-made. */
export async function refetchCompanyBranding(companyId: string) {
  const company = await managedCompany(companyId);
  const state = stateOf(company.externalBranding);
  delete state.locked;
  // A generated cover is re-drawn; a replaced one goes back to generated.
  if (state.cover?.kind === 'admin') state.cover = { ...state.cover, kind: 'generated' };
  await prisma.companyProfile.update({
    where: { id: companyId },
    data: { externalBranding: state as unknown as Prisma.InputJsonValue },
  });
  // A slow website can take longer than a browser request waits: the look carries on.
  // Someone pressed the button, so it goes whatever the engine's state.
  let held: string | null = null;
  const work = crawlAs({ purpose: 'logo', person: true }, () =>
    brandCompany(companyId, { force: true })
  ).catch((err): BrandingResult => {
    if (isHeld(err)) held = err.message;
    else {
      logger.warn('Company branding failed', {
        companyId,
        err: err instanceof Error ? err.message : err,
      });
    }
    return { companyId, outcome: 'error', logo: false, cover: false, website: false };
  });
  let timer: NodeJS.Timeout | undefined;
  const waiting = new Promise<BrandingResult>((resolve) => {
    timer = setTimeout(
      () => resolve({ companyId, outcome: 'working', logo: false, cover: false, website: false }),
      REFETCH_WAIT_MS
    );
  });
  const result = await Promise.race([work, waiting]);
  clearTimeout(timer);
  if (held) throw new AppError(held, 409, 'CRAWL_HELD');
  if (result.outcome === 'busy') {
    throw new AppError('The company is being branded right now; try again in a minute', 409);
  }
  return { result, ...(await brandingView(companyId)) };
}

/** Remove the logo or the cover; upkeep leaves the part alone until "Fetch again". */
export async function removeCompanyBranding(
  companyId: string,
  part: BrandingPart,
  actorId: string
) {
  const company = await managedCompany(companyId);
  const state = stateOf(company.externalBranding);
  const lock: PartLock = { kind: 'removed', by: actorId, at: new Date().toISOString() };
  const data: Prisma.CompanyProfileUpdateInput = {};
  if (part === 'logo') {
    await deleteAsset(state.logo?.publicId);
    state.logo = null;
    data.logo = null;
    data.logoVariants = Prisma.DbNull;
  } else {
    await deleteAsset(state.cover?.publicId);
    state.cover = null;
    data.coverImage = null;
    data.coverVariants = Prisma.DbNull;
  }
  state.locked = { ...state.locked, [part]: lock };
  // Upkeep still looks after the other part (and a missing website).
  state.nextCheckAt ??= new Date().toISOString();
  data.externalBranding = state as unknown as Prisma.InputJsonValue;
  await prisma.companyProfile.update({ where: { id: companyId }, data });
  await bumpCompany(company.slug);
  return brandingView(companyId);
}

/** Replace the logo or the cover with a super-admin's file; upkeep leaves the part alone. */
export async function replaceCompanyBranding(
  companyId: string,
  part: BrandingPart,
  file: { buffer: Buffer },
  actorId: string
) {
  const company = await managedCompany(companyId);
  const kind = sniffImage(file.buffer);
  if (!kind || (part === 'cover' && (kind === 'svg' || kind === 'gif'))) {
    throw new AppError(
      part === 'logo'
        ? 'Upload a PNG, JPEG, WebP, GIF or SVG image'
        : 'Upload a PNG, JPEG or WebP image',
      400
    );
  }
  const state = stateOf(company.externalBranding);
  const now = new Date().toISOString();
  const lock: PartLock = { kind: 'replaced', by: actorId, at: now };
  const data: Prisma.CompanyProfileUpdateInput = {};
  if (part === 'logo') {
    const uploaded = await uploadLogo(companyId, file.buffer, kind);
    if (!uploaded) throw new AppError(`The logo must be at least ${MIN_LOGO_PX} px each way`, 400);
    data.logo = uploaded.url;
    data.logoVariants = uploaded.variants;
    state.logo = {
      via: 'admin',
      format: kind,
      width: uploaded.width,
      height: uploaded.height,
      colour: uploaded.colour,
      publicId: uploaded.publicId,
      fetchedAt: now,
    };
    state.locked = { ...state.locked, logo: lock };
    // A generated cover follows the new logo's colours.
    if (!state.locked?.cover && state.cover?.kind !== 'admin') {
      const cover = await uploadCover(
        companyId,
        await renderCover(uploaded.colour, company.companyName)
      );
      data.coverImage = cover.url;
      data.coverVariants = cover.variants;
      state.cover = {
        kind: 'generated',
        from: uploaded.colour ? 'logo' : 'name',
        colour: uploaded.colour,
        publicId: cover.publicId,
        madeAt: now,
      };
    }
  } else {
    const uploaded = await uploadCover(companyId, file.buffer, true);
    data.coverImage = uploaded.url;
    data.coverVariants = uploaded.variants;
    state.cover = { kind: 'admin', publicId: uploaded.publicId, madeAt: now };
    state.locked = { ...state.locked, cover: lock };
  }
  // Upkeep still looks after the other part (and a missing website).
  state.nextCheckAt ??= now;
  data.externalBranding = state as unknown as Prisma.InputJsonValue;
  await prisma.companyProfile.update({ where: { id: companyId }, data });
  await bumpCompany(company.slug);
  return brandingView(companyId);
}
