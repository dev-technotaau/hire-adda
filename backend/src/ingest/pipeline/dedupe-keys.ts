import crypto from 'crypto';
import { normaliseForMatch } from './text';

/**
 * The keys that find copies of one job across sources (master §10.1, free §3.16)
 * ═══════════════════════════════════════════════════════════════════════
 *
 *   ATS identity      (ats, board, job id) from the apply or source URL — exact
 *   canonical URL     host lower-cased, tracking parameters and trailing slash gone — strong
 *   fingerprint       company + normalised title + city, dates within ±14 days — medium
 *   simhash           64-bit description fingerprint, Hamming distance ≤ 3 — medium
 */

const TRACKING_PARAMS =
  /^(utm_[a-z]+|ref|refs|referrer|source|src|gh_src|gh_jid_src|lever-source|lever-origin|lever-via|trk|trkid|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|_hs[a-z]+|iid|icid|cid|campaign|medium|share|sharelink|from|via|jobboard|jb|rx_[a-z_]+|s_kwcid|ga_[a-z]+|_ga|yclid|igshid|tracking|tid|t)$/i;

/** The apply URL with tracking removed, for matching. Null when unparseable. */
export function canonicalApplyUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  const params = [...url.searchParams.entries()]
    .filter(([k]) => !TRACKING_PARAMS.test(k))
    .sort(([a], [b]) => a.localeCompare(b));
  const query = params.length ? `?${new URLSearchParams(params).toString()}` : '';
  let path = url.pathname.replace(/\/{2,}/g, '/');
  if (path.length > 1) path = path.replace(/\/+$/, '');
  // The apply form of a posting is the same job as the posting.
  path = path.replace(/\/(apply|application)$/i, '');
  return `${host}${path}${query}`.slice(0, 1000);
}

/** "ATS|board|jobId" for a job URL on an ATS, or null. */
export function atsJobIdentity(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  const segs = url.pathname
    .split('/')
    .filter(Boolean)
    .map((s) => decodeURIComponentSafe(s));
  const id = (ats: string, board: string | undefined, jobId: string | undefined) =>
    jobId ? `${ats}|${(board ?? '*').toLowerCase()}|${jobId.toLowerCase()}` : null;

  if (host === 'jobs.lever.co' || host === 'jobs.eu.lever.co') return id('LEVER', segs[0], segs[1]);
  if (/^(boards|job-boards)(\.eu)?\.greenhouse\.io$/.test(host)) {
    const jobsIdx = segs.indexOf('jobs');
    const ghJid = url.searchParams.get('gh_jid') ?? url.searchParams.get('token');
    return id('GREENHOUSE', segs[0], jobsIdx >= 0 ? segs[jobsIdx + 1] : (ghJid ?? undefined));
  }
  if (host === 'jobs.ashbyhq.com') return id('ASHBY', segs[0], segs[1]);
  if (host === 'apply.workable.com') {
    // apply.workable.com/{account}/j/{code} or /j/{code}: codes are global.
    const j = segs.indexOf('j');
    return j >= 0 ? id('WORKABLE', '*', segs[j + 1]) : null;
  }
  if (host === 'jobs.smartrecruiters.com' || host === 'careers.smartrecruiters.com') {
    return id('SMARTRECRUITERS', segs[0], segs[1]?.match(/^(\d+)/)?.[1]);
  }
  // {tenant}.wdN.myworkdayjobs.com, or {tenant}.myworkdayjobs.com where Workday
  // has moved a site (13 Nov 2026): one job either way, by tenant and requisition
  const wd = host.match(/^([a-z0-9-]+)(?:\.(wd\d+))?\.(myworkdayjobs|myworkdaysite)\.com$/);
  if (wd) {
    const last = segs[segs.length - 1] ?? '';
    const req = last.match(/_([A-Za-z0-9-]+)$/)?.[1];
    return id('WORKDAY', wd[1], req);
  }
  if (/\.jobs\.personio\.(de|com)$/.test(host)) {
    const j = segs.indexOf('job');
    return id('PERSONIO', host.split('.')[0], j >= 0 ? segs[j + 1] : undefined);
  }
  if (host.endsWith('.breezy.hr')) {
    const p = segs.indexOf('p');
    return id('BREEZY', host.split('.')[0], p >= 0 ? segs[p + 1]?.split('-')[0] : undefined);
  }
  if (host.endsWith('.bamboohr.com')) {
    const c = segs.indexOf('careers');
    return id('BAMBOOHR', host.split('.')[0], c >= 0 ? segs[c + 1] : undefined);
  }
  if (host.endsWith('.teamtailor.com')) {
    const j = segs.indexOf('jobs');
    return id('TEAMTAILOR', host.split('.')[0], j >= 0 ? segs[j + 1]?.split('-')[0] : undefined);
  }
  if (host.endsWith('.recruitee.com')) {
    const o = segs.indexOf('o');
    return id('RECRUITEE', host.split('.')[0], o >= 0 ? segs[o + 1] : undefined);
  }
  if (host.endsWith('.icims.com')) {
    const j = segs.indexOf('jobs');
    return id('ICIMS', host.split('.')[0], j >= 0 ? segs[j + 1] : undefined);
  }
  return null;
}

function decodeURIComponentSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** Seniority words stay: "Senior Engineer" and "Engineer" are different jobs. */
export function normaliseTitle(title: string): string {
  return normaliseForMatch(title)
    .replace(/\b(m|f|d|w)\s*\/\s*(f|m|d|w)(\s*\/\s*(d|x|m|f))?\b/g, ' ')
    .replace(/\b(urgent|hiring|immediate joiners?|wfh|remote)\b/g, ' ')
    .replace(/[^a-z0-9+# ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Company + normalised title + city. */
export function jobFingerprint(companyKey: string, title: string, city: string | null): string {
  return crypto
    .createHash('sha1')
    .update(`${companyKey}|${normaliseTitle(title)}|${normaliseForMatch(city ?? '')}`)
    .digest('hex');
}

/**
 * A description's exact words (spacing aside), for telling a posting repeated
 * word for word from an employer's template filled in for another vacancy.
 */
export function descriptionKey(text: string): string {
  return crypto.createHash('sha1').update(text.replace(/\s+/g, ' ').trim()).digest('hex');
}

/** A company key for fingerprints before (or without) a resolved company id. */
export function companyNameKey(name: string): string {
  return `name:${normaliseCompanyName(name)}`;
}

const COMPANY_SUFFIXES =
  /\b(private|pvt|limited|ltd|llp|llc|inc|incorporated|corporation|corp|co|company|plc|gmbh|ag|sa|bv|pte|pty|technologies|technology|tech|solutions|services|india|the)\b/g;

/** Lower-cased, legal and generic suffixes removed: "Acme Pvt. Ltd." → "acme". */
export function normaliseCompanyName(name: string): string {
  const base = normaliseForMatch(name).replace(/&/g, ' and ');
  const stripped = base
    .replace(COMPANY_SUFFIXES, ' ')
    // The dots a removed suffix leaves behind ("acme . ." from "Acme Pvt. Ltd.")
    .replace(/(^|\s)\.+(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return stripped || base;
}

// ── simhash ───────────────────────────────────────────────────────────

const MASK64 = (1n << 64n) - 1n;

function fnv1a64(text: string): bigint {
  let hash = 0xcbf29ce484222325n;
  for (let i = 0; i < text.length; i++) {
    hash ^= BigInt(text.charCodeAt(i));
    hash = (hash * 0x100000001b3n) & MASK64;
  }
  return hash;
}

/** 64-bit simhash of a text's word 3-shingles; null for texts too short to compare. */
export function simhash(text: string): bigint | null {
  const words = normaliseForMatch(text)
    .split(' ')
    .filter((w) => w.length > 1);
  if (words.length < 12) return null;
  const counts = new Array<number>(64).fill(0);
  for (let i = 0; i + 3 <= words.length; i++) {
    const h = fnv1a64(`${words[i]} ${words[i + 1]} ${words[i + 2]}`);
    for (let bit = 0; bit < 64; bit++) {
      counts[bit] += (h >> BigInt(bit)) & 1n ? 1 : -1;
    }
  }
  let out = 0n;
  for (let bit = 0; bit < 64; bit++) {
    if (counts[bit] > 0) out |= 1n << BigInt(bit);
  }
  // Stored in a signed BIGINT column.
  return BigInt.asIntN(64, out);
}

/** The four 16-bit bands of a simhash ("0:ab12"…): within distance 3, at least one band matches. */
export function simhashBands(hash: bigint | null): string[] {
  if (hash === null) return [];
  const unsigned = BigInt.asUintN(64, hash);
  return [0, 1, 2, 3].map(
    (band) => `${band}:${((unsigned >> BigInt(band * 16)) & 0xffffn).toString(16).padStart(4, '0')}`
  );
}

export function hammingDistance(a: bigint, b: bigint): number {
  let x = BigInt.asUintN(64, a ^ b);
  let count = 0;
  while (x) {
    x &= x - 1n;
    count++;
  }
  return count;
}
