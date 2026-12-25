/**
 * Hire Adda's own record of funnel steps, forms, clicks and conversions
 * (conversion tracking, 12 Nov 2026), sent to `/api/track` and read at
 * /super-admin/conversions (backend src/tracking).
 *
 * Events wait here and go in batches: after 2 seconds, at 20, or when the
 * page is hidden or left (navigator.sendBeacon, or a keepalive fetch), so a
 * click that leaves the page is still counted. Never throws, never holds the
 * page up. The staff consoles send nothing.
 *
 * Who: the API knows a signed-in person from their cookies; the visit's ids
 * and source come from lib/analytics/attribution.ts as the consent allows.
 * Without consent the batch says so and nothing outlives the page.
 *
 * The visitor analytics' page views and heatmap clicks (lib/analytics/
 * page-tracker.ts, 16 Nov 2026) go in the same batches, beside the events.
 */
import { currentVisit, newId, safePath, touchVisit } from './attribution';
import { FIRST_PARTY_EVENTS } from './catalog';
import { consentStatus, hasAnalyticsConsent, hasMarketingConsent } from './consent';
import { isHeatmapPreview } from './no-track-path';
import { trackingConfig } from './tracking-config';

const ENDPOINT = '/api/track';
const FLUSH_MS = 2000;
const BATCH_MAX = 20;
const QUEUE_MAX = 200;
const TAG_CHECK_MS = 6000;
/** The staff consoles and the staff sign-in (/portal): never counted */
const STAFF_PREFIXES = ['/super-admin', '/admin', '/portal'];

export interface FirstPartyEvent {
  name: string;
  subject?: string;
  step?: string;
  stepIndex?: number;
  value?: number;
  currency?: string;
  props?: Record<string, unknown>;
  /** A conversion's id (a retried send is kept once) */
  id?: string;
}

interface Queued extends FirstPartyEvent {
  path: string;
}

/** A page view's beacon (backend tracking/visits/ingest.ts pageViewSchema) */
export interface PageViewBeacon {
  id: string;
  /** The visit it showed in (its own, even after the visit runs out) */
  sid?: string;
  t: 'start' | 'leave';
  path: string;
  seq?: number;
  entry?: boolean;
  from?: string;
  via?: { cta?: string; label?: string; place?: string };
  vw?: number;
  status?: number;
  age?: number;
  active?: number;
  dur?: number;
  scroll?: number;
  docH?: number;
  clicks?: number;
  acted?: boolean;
  rage?: number;
  dead?: number;
  errors?: number;
  vitals?: { lcp?: number; inp?: number; cls?: number; ttfb?: number; fcp?: number };
  next?: string;
  exit?: 'next' | 'outbound' | 'hidden';
}

/** A click for the heatmaps (backend tracking/visits/ingest.ts pageClickSchema) */
export interface PageClickPoint {
  pv?: string;
  path: string;
  x: number;
  y: number;
  vw: number;
  docH?: number;
  k?: 'click' | 'rage' | 'dead';
  el?: string;
  label?: string;
  cta?: string;
}

const VIEWS_PER_BATCH = 10;
const CLICKS_PER_BATCH = 40;
const VIEW_QUEUE_MAX = 60;
const CLICK_QUEUE_MAX = 200;

const queue: Queued[] = [];
const viewQueue: PageViewBeacon[] = [];
const clickQueue: PageClickPoint[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let listening = false;
let tagCheckScheduled = false;

const isBrowser = () => typeof window !== 'undefined';
const isStaffPath = (path: string) =>
  STAFF_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`));

/**
 * The visit's consent as the reports name it: unset (not chosen, or asked
 * again after a policy change), signal (not chosen, the browser sends Do Not
 * Track or Global Privacy Control), all, analytics, marketing or none.
 */
function consentLabel(): string {
  return consentStatus();
}

function send(events: Queued[], views: PageViewBeacon[] = [], clicks: PageClickPoint[] = []): void {
  if (events.length === 0 && views.length === 0 && clicks.length === 0) return;
  try {
    const visit = currentVisit();
    const body = JSON.stringify({
      ctx: {
        ...(visit.vid ? { vid: visit.vid } : {}),
        ...(visit.sid ? { sid: visit.sid } : {}),
        level: visit.level,
        ...(visit.ref ? { ref: visit.ref } : {}),
        ...(visit.lp ? { lp: visit.lp } : {}),
        ...(visit.utm ? { utm: visit.utm } : {}),
        ...(visit.click ? { click: visit.click } : {}),
      },
      events,
      ...(views.length ? { views } : {}),
      ...(clicks.length ? { clicks } : {}),
    });
    const blob = new Blob([body], { type: 'application/json' });
    if (typeof navigator !== 'undefined' && navigator.sendBeacon?.(ENDPOINT, blob)) return;
    void fetch(ENDPOINT, {
      method: 'POST',
      body,
      keepalive: true,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
    }).catch(() => undefined);
  } catch {
    // Tracking never fails the page
  }
}

/** Send what is waiting */
export function flushFirstParty(): void {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  while (queue.length > 0 || viewQueue.length > 0 || clickQueue.length > 0) {
    send(
      queue.splice(0, BATCH_MAX),
      viewQueue.splice(0, VIEWS_PER_BATCH),
      clickQueue.splice(0, CLICKS_PER_BATCH),
    );
  }
}

/** First-party recording is on for this page (never on staff consoles or a heatmap preview) */
export function firstPartyAllowed(): boolean {
  if (!isBrowser()) return false;
  if (trackingConfig()?.firstParty === false) return false;
  if (isStaffPath(window.location.pathname) || isHeatmapPreview()) return false;
  return true;
}

function schedule(full: boolean): void {
  listen();
  if (full) flushFirstParty();
  else if (!timer) timer = setTimeout(flushFirstParty, FLUSH_MS);
}

/** Queue a page view's beacon (lib/analytics/page-tracker.ts) */
export function queuePageView(beacon: PageViewBeacon, now = false): void {
  try {
    if (!firstPartyAllowed()) return;
    if (viewQueue.length >= VIEW_QUEUE_MAX) viewQueue.shift();
    viewQueue.push(beacon);
    schedule(now || viewQueue.length >= VIEWS_PER_BATCH);
  } catch {
    // never user-facing
  }
}

/** Queue a click for the heatmaps */
export function queuePageClick(point: PageClickPoint): void {
  try {
    if (!firstPartyAllowed()) return;
    if (clickQueue.length >= CLICK_QUEUE_MAX) clickQueue.shift();
    clickQueue.push(point);
    schedule(clickQueue.length >= CLICKS_PER_BATCH);
  } catch {
    // never user-facing
  }
}

function listen(): void {
  if (listening || !isBrowser()) return;
  listening = true;
  const onHide = () => flushFirstParty();
  window.addEventListener('pagehide', onHide);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') onHide();
  });
}

/** Keep one event for Hire Adda's own reports. */
export function sendFirstParty(event: FirstPartyEvent): void {
  if (!isBrowser()) return;
  try {
    if (trackingConfig()?.firstParty === false) return;
    if (!FIRST_PARTY_EVENTS.has(event.name)) return;
    const path = window.location.pathname;
    if (isStaffPath(path) || isHeatmapPreview()) return;
    listen();
    if (queue.length >= QUEUE_MAX) queue.shift();
    queue.push({ ...event, path: safePath(path) });
    if (queue.length >= BATCH_MAX) flushFirstParty();
    else if (!timer) timer = setTimeout(flushFirstParty, FLUSH_MS);
  } catch {
    // never user-facing
  }
}

/**
 * The tags that loaded on this page. Google's tags, Meta's pixel and
 * Cloudflare's beacon are counted only once their script ran (an ad blocker
 * stops them); the others once their loader is on the page.
 */
function loadedTags(): string[] {
  const w = window as unknown as Record<string, unknown>;
  const tags: string[] = [];
  const has = (key: string) => typeof w[key] !== 'undefined';
  const google = w.google_tag_manager;
  const ids = google && typeof google === 'object' ? Object.keys(google) : [];
  if (ids.some((k) => k.startsWith('GTM-'))) tags.push('gtm');
  if (ids.some((k) => k.startsWith('G-'))) tags.push('ga4');
  if (ids.some((k) => k.startsWith('AW-'))) tags.push('google_ads');
  if (has('clarity')) tags.push('clarity');
  if (has('_uxa') && has('CS_CONF')) tags.push('contentsquare');
  if ((w.posthog as { __loaded?: boolean } | undefined)?.__loaded) tags.push('posthog');
  if (has('_satellite')) tags.push('adobe');
  // Cloudflare Web Analytics: its beacon sets this once it has run (12 Nov 2026)
  if (has('__cfBeacon')) tags.push('cloudflare');
  if (typeof (w.fbq as { callMethod?: unknown } | undefined)?.callMethod === 'function') {
    tags.push('meta');
  }
  if (has('lintrk')) tags.push('linkedin');
  if (has('pintrk')) tags.push('pinterest');
  if (has('rdt')) tags.push('reddit');
  if (has('twq')) tags.push('x');
  if (has('ttq')) tags.push('tiktok');
  if (has('qp')) tags.push('quora');
  if (has('uetq')) tags.push('bing');
  if (has('snaptr')) tags.push('snap');
  return tags;
}

/**
 * A page was shown: keep the visit going (or start one). A new visit is
 * recorded once (where it came from, the consent given), and a few seconds
 * in, which tags loaded.
 */
export function firstPartyPageView(pathname: string): void {
  if (!isBrowser() || isStaffPath(pathname) || isHeatmapPreview()) return;
  try {
    const visit = touchVisit(pathname);
    if (!visit.isNewSession) return;
    sendFirstParty({
      name: 'session_start',
      id: newId(),
      props: {
        consent: consentLabel(),
        returning: Boolean(visit.vid) && hasAnalyticsConsent() && document.cookie.includes('_ga='),
      },
    });
    if (!tagCheckScheduled) {
      tagCheckScheduled = true;
      setTimeout(() => {
        sendFirstParty({
          name: 'tag_check',
          props: {
            tags: loadedTags(),
            consent: consentLabel(),
            analytics: hasAnalyticsConsent(),
            marketing: hasMarketingConsent(),
          },
        });
      }, TAG_CHECK_MS);
    }
  } catch {
    // never user-facing
  }
}
