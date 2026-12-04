/**
 * Job share links (backend services/job-share.service.ts).
 *
 * Every share makes its own 10-character code in the browser and puts it in
 * the link (`/jobs/{slug}?ref={code}`), so each link can be followed: who
 * shared it, where, how often it was opened and what the people who opened
 * it did next. The code is made here, not fetched, so the share sheet and
 * the clipboard run inside the click (Safari refuses both after a wait).
 *
 * Reports go to `/api/job-shares` with navigator.sendBeacon and never hold
 * anything up: a share always works, counted or not.
 *
 * Privacy (lib/analytics/consent trackingLevel):
 * - FULL (accepted analytics cookies): a random token per opened link is
 *   kept here for 30 days, so a sign-up later links to the open.
 * - BASIC (not chosen yet): nothing identifying is kept here; the server
 *   knows signed-in people, and guests by a monthly anonymous id.
 * - ANONYMOUS (declined, or Do Not Track): counted, never identified.
 * The codes of links made in this browser are kept here (60 days) only to
 * tell the sharer's own opens apart; they never leave the browser except as
 * a yes/no with an open.
 */
import { showToast } from '@/components/ui/Toast';
import { trackingLevel } from '@/lib/analytics/consent';

export type JobShareChannel =
  | 'WHATSAPP'
  | 'LINKEDIN'
  | 'X'
  | 'FACEBOOK'
  | 'TELEGRAM'
  | 'EMAIL'
  | 'COPY_LINK'
  | 'NATIVE';

/** Where the share button was (the backend's JOB_SHARE_SURFACES) */
export type JobShareSurface =
  | 'JOB_PAGE'
  | 'CANDIDATE_JOB_PAGE'
  | 'EMPLOYER_JOB_PAGE'
  | 'JOB_CARD'
  | 'CANDIDATE_JOB_CARD'
  | 'HOME'
  | 'COMPANY_PAGE'
  | 'SIMILAR_JOBS'
  | 'SAVED_JOBS'
  | 'RECOMMENDATIONS'
  | 'DASHBOARD'
  | 'JOB_ALERTS'
  | 'MAP'
  | 'VENDOR_JOBS'
  | 'EMPLOYER_JOBS'
  | 'EMPLOYER_PROFILE'
  | 'OTHER';

/** What a share button needs to know about the job (every job payload has these) */
export interface ShareableJob {
  id: string;
  slug?: string | null;
  title: string;
  location?: string | null;
  isConfidential?: boolean | null;
  postingVisibility?: string | null;
  status?: string | null;
  origin?: string | null;
  publicSearchable?: boolean | null;
  company?: { companyName?: string | null } | null;
  /** Some lists carry the company's name flat */
  companyName?: string | null;
  /** The job summary (28 Nov 2026): the share text's second half when there's one */
  summary?: string | null;
}

const ENDPOINT = '/api/job-shares';
export const SHARE_REF_PARAM = 'ref';
const CODE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const CODE_RE = /^[A-Za-z0-9]{10}$/;
const MINE_KEY = 'ha_share_mine';
const MINE_DAYS = 60;
const VISITS_KEY = 'ha_share_visits';
const VISIT_DAYS = 30;
/** A guest's open, for linking it when they sign in (no id: just when) */
const PENDING_KEY = 'ha_share_pending';
const PENDING_MS = 2 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const isBrowser = () => typeof window !== 'undefined';

/**
 * The job's public page, when it has one anyone can open: listed publicly
 * and live (a paused external job keeps its page).
 */
export function shareableJobPath(job: ShareableJob): string | null {
  if (!job.slug) return null;
  if (job.postingVisibility && job.postingVisibility !== 'PUBLIC') return null;
  if (job.publicSearchable === false) return null;
  const live =
    !job.status || job.status === 'OPEN' || (job.status === 'PAUSED' && job.origin === 'EXTERNAL');
  return live ? `/jobs/${job.slug}` : null;
}

/** A card shows its share button only for a job with a public page. */
export const canShareJob = (job: ShareableJob) => shareableJobPath(job) !== null;

/** 10 letters and digits, uniformly random (bytes past 247 are redrawn). */
export function newShareCode(): string {
  let out = '';
  while (out.length < 10) {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    for (const b of bytes) {
      if (b < 248 && out.length < 10) out += CODE_ALPHABET[b % 62];
    }
  }
  return out;
}

function newToken(): string | null {
  try {
    return crypto.randomUUID();
  } catch {
    return null;
  }
}

/**
 * The link to share: the job's public page with this share's code, or (a
 * job page with no public page, as before) the page's own address.
 */
export function shareUrlFor(job: ShareableJob, code: string, allowPageLink = false): string | null {
  if (!isBrowser()) return null;
  const path = shareableJobPath(job);
  if (!path && !allowPageLink) return null;
  const url = path ? new URL(path, window.location.origin) : new URL(window.location.href);
  // A page opened through someone else's link carries their code: replaced
  url.searchParams.set(SHARE_REF_PARAM, code);
  url.hash = '';
  return url.toString();
}

function companyOf(job: ShareableJob): string | null {
  if (job.isConfidential) return null;
  return job.company?.companyName || job.companyName || null;
}

/**
 * "Senior React Developer at Acme (Bengaluru)", and its summary after a colon
 * when it has one (28 Nov 2026, D8), cut at 200 characters
 */
export function shareTextFor(job: ShareableJob): string {
  const company = companyOf(job);
  const head = `${job.title}${company ? ` at ${company}` : ''}${job.location ? ` (${job.location})` : ''}`;
  const summary = job.summary?.replace(/\s+/g, ' ').trim();
  if (!summary) return head;
  return `${head}: ${summary.length > 200 ? `${summary.slice(0, 199).trimEnd()}…` : summary}`;
}

const enc = encodeURIComponent;

/** Where each network's share page takes the link (and words, where it can) */
export function channelHref(
  channel: Exclude<JobShareChannel, 'COPY_LINK' | 'NATIVE'>,
  url: string,
  text: string,
): string {
  switch (channel) {
    case 'WHATSAPP':
      return `https://wa.me/?text=${enc(`${text}\n${url}`)}`;
    case 'LINKEDIN':
      return `https://www.linkedin.com/sharing/share-offsite/?url=${enc(url)}`;
    case 'X':
      return `https://x.com/intent/tweet?text=${enc(text)}&url=${enc(url)}`;
    case 'FACEBOOK':
      return `https://www.facebook.com/sharer/sharer.php?u=${enc(url)}`;
    case 'TELEGRAM':
      return `https://t.me/share/url?url=${enc(url)}&text=${enc(text)}`;
    case 'EMAIL':
      return `mailto:?subject=${enc(`Job: ${text}`)}&body=${enc(
        `I thought you might be interested in this job on Hire Adda:\n\n${text}\n${url}`,
      )}`;
  }
}

// ─── Reports ─────────────────────────────────────────────────────────────

function send(body: Record<string, unknown>): void {
  if (!isBrowser()) return;
  try {
    const json = JSON.stringify(body);
    const blob = new Blob([json], { type: 'application/json' });
    if (typeof navigator !== 'undefined' && navigator.sendBeacon?.(ENDPOINT, blob)) return;
    void fetch(ENDPOINT, {
      method: 'POST',
      body: json,
      keepalive: true,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
    }).catch(() => undefined);
  } catch {
    // Reporting never fails a share
  }
}

// ─── What this browser keeps ─────────────────────────────────────────────

function readJson<T>(storage: Storage | undefined, key: string): T | null {
  try {
    const raw = storage?.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeJson(storage: Storage | undefined, key: string, value: unknown): void {
  try {
    storage?.setItem(key, JSON.stringify(value));
  } catch {
    // Storage off or full: the share still works
  }
}

const local = () => (isBrowser() ? window.localStorage : undefined);
const session = () => (isBrowser() ? window.sessionStorage : undefined);

/** Codes of links made in this browser (to tell the sharer's own opens apart) */
function rememberMine(code: string): void {
  const now = Date.now();
  const mine = readJson<Record<string, number>>(local(), MINE_KEY) ?? {};
  mine[code] = now;
  const kept = Object.entries(mine)
    .filter(([, at]) => now - at < MINE_DAYS * DAY_MS)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 100);
  writeJson(local(), MINE_KEY, Object.fromEntries(kept));
}

function isMine(code: string): boolean {
  const mine = readJson<Record<string, number>>(local(), MINE_KEY);
  return Boolean(mine && typeof mine[code] === 'number');
}

interface Visit {
  token: string;
  at: number;
  /** The account it was linked to, once they signed in */
  claimedBy?: string;
}

function visits(): Record<string, Visit> {
  const all = readJson<Record<string, Visit>>(local(), VISITS_KEY) ?? {};
  const now = Date.now();
  return Object.fromEntries(
    Object.entries(all).filter(([, v]) => v && v.token && now - v.at < VISIT_DAYS * DAY_MS),
  );
}

/** The tokens of shared links this browser opened lately (analytics consent only). */
function recentVisitTokens(): string[] {
  return Object.values(visits())
    .sort((a, b) => b.at - a.at)
    .slice(0, 10)
    .map((v) => v.token);
}

// ─── Sharing ─────────────────────────────────────────────────────────────

/** Copy now (inside the click): the Clipboard API, else the old way. */
export function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      return navigator.clipboard.writeText(text).then(
        () => true,
        () => false,
      );
    }
  } catch {
    // Fall through to the old way
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return Promise.resolve(ok);
  } catch {
    return Promise.resolve(false);
  }
}

export const canUseShareSheet = () =>
  isBrowser() && typeof navigator !== 'undefined' && typeof navigator.share === 'function';

/** A phone or tablet with a share sheet: share straight to it, as people do there. */
export function prefersShareSheet(): boolean {
  if (!canUseShareSheet()) return false;
  try {
    return window.matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
}

export interface ShareOptions {
  /** A job page: share its own address when the job has no public page */
  allowPageLink?: boolean;
}

/**
 * Share a job through one channel: a new code, the link, the channel (in
 * this click), then the report. Resolves whether it was shared.
 */
export function shareJobVia(
  channel: JobShareChannel,
  job: ShareableJob,
  surface: JobShareSurface,
  options: ShareOptions = {},
): Promise<boolean> {
  const code = newShareCode();
  const url = shareUrlFor(job, code, options.allowPageLink);
  if (!url) return Promise.resolve(false);
  const text = shareTextFor(job);
  const report = (cancelled = false, as: JobShareChannel = channel) => {
    if (!cancelled) rememberMine(code);
    const level = trackingLevel();
    send({
      type: 'SHARE',
      code,
      jobId: job.id,
      channel: as,
      surface,
      cancelled,
      tracking: level,
      ...(level === 'FULL' ? { viaTokens: recentVisitTokens() } : {}),
    });
  };

  if (channel === 'COPY_LINK') {
    return copyText(url).then((ok) => {
      if (ok) {
        report();
        showToast.success('Link copied', 'Paste it anywhere to share this job.');
      } else {
        showToast.error('Couldn’t copy the link', url);
      }
      return ok;
    });
  }

  if (channel === 'NATIVE') {
    if (!canUseShareSheet()) return Promise.resolve(false);
    return navigator.share({ title: job.title, text, url }).then(
      () => {
        report();
        return true;
      },
      (error: unknown) => {
        // Closed without sharing: kept as a share sheet opened, not a share
        if ((error as { name?: string })?.name === 'AbortError') {
          report(true);
          return false;
        }
        // The sheet couldn't open: copy the link instead
        return copyText(url).then((ok) => {
          if (ok) {
            report(false, 'COPY_LINK');
            showToast.success('Link copied', 'Paste it anywhere to share this job.');
          } else {
            showToast.error('Couldn’t share the link', url);
          }
          return ok;
        });
      },
    );
  }

  const href = channelHref(channel, url, text);
  if (channel === 'EMAIL') {
    window.location.href = href;
  } else {
    window.open(href, '_blank', 'noopener,noreferrer');
  }
  report();
  return Promise.resolve(true);
}

/** What the share dialog shows (components/jobs/JobShareDialog) */
export interface JobShareRequest {
  job: ShareableJob;
  surface: JobShareSurface;
  options: ShareOptions;
}

type OpenDialog = (request: JobShareRequest) => void;
let openDialog: OpenDialog | null = null;

/** The share dialog registers itself here when it mounts (JobShareDialog). */
export function registerJobShareDialog(open: OpenDialog | null): void {
  openDialog = open;
}

/**
 * The share button's click: a phone's share sheet straight away, else the
 * share dialog (networks, copy link, and the share sheet where there is one).
 */
export function startJobShare(
  job: ShareableJob,
  surface: JobShareSurface,
  options: ShareOptions = {},
): void {
  if (prefersShareSheet() || !openDialog) {
    if (canUseShareSheet()) {
      void shareJobVia('NATIVE', job, surface, options);
      return;
    }
    void shareJobVia('COPY_LINK', job, surface, options);
    return;
  }
  openDialog({ job, surface, options });
}

// ─── A shared link opened, and a sign-in after it ───────────────────────

const handledOpens = new Set<string>();

/**
 * On a page opened through a shared link (`?ref=`): report the open, keep
 * what consent allows, and take the code out of the address (so a reload
 * isn't another open and a copied address isn't someone else's link).
 */
export function reportSharedLinkOpen(): void {
  if (!isBrowser()) return;
  let url: URL;
  try {
    url = new URL(window.location.href);
  } catch {
    return;
  }
  // Community posts have their own links and counts (lib/community/share.ts)
  if (url.pathname === '/community' || url.pathname.startsWith('/community/')) return;
  const code = url.searchParams.get(SHARE_REF_PARAM);
  if (!code) return;
  url.searchParams.delete(SHARE_REF_PARAM);
  try {
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {
    // The address keeps the code; the open is still counted once below
  }
  if (!CODE_RE.test(code) || handledOpens.has(code)) return;
  handledOpens.add(code);

  const level = trackingLevel();
  const now = Date.now();
  let token: string | undefined;
  if (level === 'FULL') {
    const all = visits();
    // One open per link and browser in 30 minutes (a reload, the back button)
    if (all[code] && now - all[code].at < 30 * 60 * 1000) return;
    token = all[code]?.token ?? newToken() ?? undefined;
    if (token) {
      all[code] = { token, at: now };
      writeJson(local(), VISITS_KEY, all);
    }
  } else if (level === 'BASIC') {
    writeJson(session(), PENDING_KEY, { at: now });
  }

  let referrer: string | undefined;
  try {
    const host = document.referrer ? new URL(document.referrer).hostname : '';
    if (host && host !== window.location.hostname) referrer = host;
  } catch {
    // No referrer
  }
  send({
    type: 'OPEN',
    code,
    tracking: level,
    ...(token ? { token } : {}),
    ...(isMine(code) ? { self: true } : {}),
    ...(referrer ? { referrer } : {}),
  });
}

/**
 * Signed in after opening shared links as a guest: those opens become the
 * account's (once per account). With analytics consent the kept tokens say
 * which; otherwise the server matches the guest's anonymous id from the
 * last two hours.
 */
export function linkSharedOpensToAccount(userId: string): void {
  if (!isBrowser() || !userId) return;
  const level = trackingLevel();
  if (level === 'ANONYMOUS') return;
  const all = visits();
  const unclaimed = Object.entries(all).filter(([, v]) => v.claimedBy !== userId);
  const pending = readJson<{ at: number }>(session(), PENDING_KEY);
  const recentGuestOpen = Boolean(pending && Date.now() - pending.at < PENDING_MS);
  if (unclaimed.length === 0 && !recentGuestOpen) return;
  send({
    type: 'CLAIM',
    tracking: level,
    ...(level === 'FULL' && unclaimed.length
      ? { tokens: unclaimed.slice(0, 20).map(([, v]) => v.token) }
      : {}),
  });
  if (unclaimed.length) {
    for (const [code] of unclaimed) all[code] = { ...all[code], claimedBy: userId };
    writeJson(local(), VISITS_KEY, all);
  }
  try {
    session()?.removeItem(PENDING_KEY);
  } catch {
    // Nothing kept
  }
}
