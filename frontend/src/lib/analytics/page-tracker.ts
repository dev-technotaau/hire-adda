/**
 * Page views for Hire Adda's own visitor analytics (16 Nov 2026; read at
 * /super-admin/conversions, backend src/tracking/visits).
 *
 * Every page shown (a full load or a move within the app) is one page view
 * with its own id. It is sent when the page shows (`start`) and again when it
 * is hidden or left (`leave`) with what happened on it:
 *
 *   - its place in the visit (`seq`), whether the visit began on it (`entry`),
 *     the page before (`from`), and what was clicked to get to it (`via`: a
 *     marked call to action, else the link's or button's words, and where on
 *     the page it sat)
 *   - whether the visitor moved the mouse, touched or pressed anything, sent
 *     the first time they do: a robot never does, and most visits are robots'
 *     (24 Dec 2026)
 *   - the time it was in use (in view, with something done in the last 30
 *     seconds) and in all, how far down it was read, the clicks (and rage
 *     clicks: three or more fast on one spot; dead clicks: on something that
 *     looks clickable, with nothing happening), the script errors, its Web
 *     Vitals, and where they went next or how they left (another site, or the
 *     tab hidden or closed)
 *
 * Clicks are also kept as points for the heatmaps: how far across (a share of
 * the window's width) and down (px) the page, on what (the element's kind and
 * marker, and on public pages the words of a link or button), never what was
 * typed, nothing inside \`data-private\`, and no words at all in the signed-in
 * areas.
 *
 * Consent works as for the events (lib/analytics/attribution.ts): with
 * analytics consent a visit spans page loads (its place in the visit carries
 * over in localStorage); without it each page load is its own visit and
 * nothing is kept on the device. Nothing on the staff consoles or in a
 * heatmap preview. Never throws.
 */
import { currentVisit, newId, PRIVATE_PREFIXES, safePath } from './attribution';
import { hasAnalyticsConsent } from './consent';
import { labelOf } from './element-label';
import { stableIdOf } from './stable-id';
import {
  firstPartyAllowed,
  flushFirstParty,
  queuePageClick,
  queuePageView,
  sendFirstParty,
  type PageViewBeacon,
} from './first-party';

const IDLE_MS = 30_000;
const TICK_MS = 1_000;
/** A click this recent led to the page that opened */
const VIA_MS = 4_000;
/** A click before a full page load, read by the next load this soon */
const CARRY_VIA_MS = 10_000;
const RAGE_MS = 1_000;
const RAGE_CLICKS = 3;
const RAGE_RADIUS_PX = 30;
const DEAD_WAIT_MS = 1_000;
const MAX_POINTS = 100;
const MAX_ERROR_EVENTS = 3;
const CARRY_KEY = 'ha_pv';

const EMAILISH = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const CTA_NAME = /^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,63}$/;
const ACTIONABLE =
  'a[href], button, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="option"], [data-track-cta], summary, input[type="submit"], input[type="button"], input[type="checkbox"], input[type="radio"], select, label';
const FIELD =
  'input:not([type="submit"]):not([type="button"]):not([type="checkbox"]):not([type="radio"]), textarea, select, [contenteditable="true"]';

interface Via {
  cta?: string;
  label?: string;
  place?: string;
}

interface View {
  id: string;
  path: string;
  sid: string;
  seq: number;
  entry: boolean;
  from?: string;
  via?: Via;
  status?: number;
  shownAt: number;
  shownWall: number;
  active: number;
  scroll: number;
  docH: number;
  clicks: number;
  /** Someone moved, touched or pressed something */
  acted: boolean;
  rage: number;
  dead: number;
  errors: number;
  errorEvents: number;
  points: number;
  vitals: NonNullable<PageViewBeacon['vitals']>;
  exit?: 'outbound';
  ended: boolean;
}

let current: View | null = null;
/** The first page view of this page load: the load's own vitals (LCP, FCP, TTFB) are its */
let loadView: View | null = null;
let started = false;
let lastInput = 0;
let lastTick = 0;
let pendingVia: (Via & { at: number }) | null = null;
let pendingStatus: { path: string; status: number } | null = null;
let recentClicks: Array<{ t: number; x: number; y: number }> = [];
let rageUntil = 0;
let deadWatch = false;

const isBrowser = () => typeof window !== 'undefined' && typeof document !== 'undefined';
const now = () => performance.now();

// ═══════════════════════════════════════════════════════════════════════
// What a click was on
// ═══════════════════════════════════════════════════════════════════════

const inPrivateArea = (path: string) =>
  PRIVATE_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`));

/** Where on the page: the closest landmark, or its marked area */
export function placeOf(el: Element): string {
  const region = el.closest(
    'header, footer, nav, aside, main, dialog, [role="dialog"], [data-track-area]',
  );
  if (!region) return 'page';
  const marked = region.getAttribute('data-track-area');
  if (marked) return marked.slice(0, 40);
  return region.getAttribute('role') === 'dialog' ? 'dialog' : region.tagName.toLowerCase();
}

/** The element as the heatmap lists it: its kind and markers, never its words */
export function describeElement(el: Element, privateArea: boolean): string {
  let d = el.tagName.toLowerCase();
  const id = stableIdOf(el);
  // Ids made by the page mean nothing across visits: those with digits or
  // colons, and React's own, which can be letters only ("_r_a_")
  if (id && /^[A-Za-z][A-Za-z_-]{0,40}$/.test(id) && !/_r_/i.test(id)) d += `#${id}`;
  const cta = el.closest('[data-track-cta]')?.getAttribute('data-track-cta');
  if (cta && CTA_NAME.test(cta)) d += `[cta=${cta}]`;
  const role = el.getAttribute('role');
  if (role) d += `[role=${role.slice(0, 20)}]`;
  if (el instanceof HTMLInputElement) d += `[type=${el.type}]`;
  if (!privateArea && el instanceof HTMLAnchorElement) {
    const href = el.getAttribute('href') ?? '';
    if (href.startsWith('/') && !href.startsWith('//')) {
      d += `[href=${safePath(href.split(/[?#]/)[0]).slice(0, 80)}]`;
    } else if (/^https?:/i.test(href)) {
      try {
        d += `[href=${new URL(href).hostname.replace(/^www\./, '')}]`;
      } catch {
        // not a link we can read
      }
    } else if (/^(tel|mailto):/i.test(href)) {
      d += `[href=${href.slice(0, href.indexOf(':'))}]`;
    }
  }
  return d.slice(0, 160);
}

function viaOf(el: Element, privateArea: boolean): Via {
  const cta = el.closest('[data-track-cta]')?.getAttribute('data-track-cta');
  const label = privateArea ? undefined : labelOf(el);
  return {
    ...(cta && CTA_NAME.test(cta) ? { cta } : {}),
    ...(label ? { label } : {}),
    place: placeOf(el),
  };
}

// ═══════════════════════════════════════════════════════════════════════
// The visit carried across page loads (analytics consent only)
// ═══════════════════════════════════════════════════════════════════════

interface Carry {
  sid: string;
  seq: number;
  path: string;
  via?: Via & { at: number };
}

function readCarry(): Carry | null {
  try {
    if (!hasAnalyticsConsent()) return null;
    const raw = window.localStorage.getItem(CARRY_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as Carry;
    return typeof c?.sid === 'string' && Number.isInteger(c.seq) && typeof c.path === 'string'
      ? c
      : null;
  } catch {
    return null;
  }
}

function writeCarry(c: Carry): void {
  try {
    if (hasAnalyticsConsent()) window.localStorage.setItem(CARRY_KEY, JSON.stringify(c));
    else window.localStorage.removeItem(CARRY_KEY);
  } catch {
    // storage off: the next page load starts afresh
  }
}

/** Analytics was just allowed: a page loaded in full from here goes on with this visit */
export function keepVisit(): void {
  if (current && !current.ended) {
    writeCarry({ sid: current.sid, seq: current.seq, path: current.path });
  }
}

/** The page before, when the browser came from this site */
function referrerPath(): string | undefined {
  try {
    if (!document.referrer) return undefined;
    const ref = new URL(document.referrer);
    return ref.origin === window.location.origin ? safePath(ref.pathname) : undefined;
  } catch {
    return undefined;
  }
}

// ═══════════════════════════════════════════════════════════════════════
// Beacons
// ═══════════════════════════════════════════════════════════════════════

const round = (n: number) => Math.max(0, Math.round(n));

function docHeight(): number {
  return Math.max(
    document.documentElement?.scrollHeight ?? 0,
    document.body?.scrollHeight ?? 0,
    window.innerHeight,
  );
}

function measureScroll(): void {
  if (!current) return;
  const h = docHeight();
  current.docH = h;
  const pct = Math.min(100, Math.round(((window.scrollY + window.innerHeight) / h) * 100));
  if (pct > current.scroll) current.scroll = pct;
}

function common(v: View): PageViewBeacon {
  return {
    id: v.id,
    ...(v.sid ? { sid: v.sid } : {}),
    t: 'start',
    path: v.path,
    seq: v.seq,
    entry: v.entry,
    ...(v.from ? { from: v.from } : {}),
    ...(v.via && (v.via.cta || v.via.label || v.via.place) ? { via: v.via } : {}),
    vw: round(window.innerWidth),
    ...(v.status ? { status: v.status } : {}),
  };
}

function leaveBeacon(
  v: View,
  extra: { next?: string; exit?: PageViewBeacon['exit'] } = {},
): PageViewBeacon {
  const t = now();
  const vitals = Object.fromEntries(
    Object.entries(v.vitals).filter(([, x]) => typeof x === 'number' && Number.isFinite(x)),
  );
  return {
    ...common(v),
    t: 'leave',
    age: round(t - v.shownAt),
    active: round(v.active),
    dur: round(t - v.shownAt),
    scroll: Math.min(100, round(v.scroll)),
    ...(v.docH ? { docH: round(v.docH) } : {}),
    clicks: v.clicks,
    acted: v.acted,
    rage: v.rage,
    dead: v.dead,
    errors: v.errors,
    ...(Object.keys(vitals).length ? { vitals } : {}),
    ...extra,
  };
}

/** The page was left for another page of the site */
function endView(next: string): void {
  if (!current || current.ended) return;
  tick();
  measureScroll();
  current.ended = true;
  queuePageView(leaveBeacon(current, { next, exit: 'next' }));
}

/** The tab was hidden or closed: what the page did so far (it may come back) */
function onHidden(): void {
  if (!current || current.ended) return;
  tick();
  measureScroll();
  queuePageView(leaveBeacon(current, { exit: current.exit ?? 'hidden' }), true);
  flushFirstParty();
}

// ═══════════════════════════════════════════════════════════════════════
// Time in use, scrolling, clicks, errors
// ═══════════════════════════════════════════════════════════════════════

function tick(): void {
  const t = now();
  const dt = Math.min(t - lastTick, 2 * TICK_MS);
  lastTick = t;
  if (!current || current.ended) return;
  if (document.visibilityState === 'visible' && t - lastInput < IDLE_MS) current.active += dt;
}

let scrollQueued = false;
function onScroll(): void {
  lastInput = now();
  if (scrollQueued) return;
  scrollQueued = true;
  requestAnimationFrame(() => {
    scrollQueued = false;
    measureScroll();
  });
}

/** The mouse, a key, the wheel or a finger: someone is there */
const onInput = (e: Event) => {
  lastInput = now();
  if (!current || current.ended || current.acted || !e.isTrusted) return;
  current.acted = true;
  // Said now: the message a page sends as it closes can be lost
  queuePageView({ ...common(current), acted: true });
};

function addPoint(e: MouseEvent, target: Element, kind: 'click' | 'rage' | 'dead'): void {
  const v = current;
  if (!v || v.ended || v.points >= MAX_POINTS) return;
  if (target.closest('[data-private]')) return;
  const privateArea = inPrivateArea(v.path);
  const actionable = target.closest(ACTIONABLE);
  const el = actionable ?? target;
  const cta = el.closest('[data-track-cta]')?.getAttribute('data-track-cta');
  const label =
    !privateArea && actionable && !actionable.matches(FIELD) ? labelOf(actionable) : undefined;
  v.points += 1;
  queuePageClick({
    pv: v.id,
    path: v.path,
    x: Math.round(Math.min(100, Math.max(0, (e.clientX / window.innerWidth) * 100)) * 10) / 10,
    y: round(e.clientY + window.scrollY),
    vw: round(window.innerWidth),
    docH: round(docHeight()),
    ...(kind !== 'click' ? { k: kind } : {}),
    el: describeElement(el, privateArea),
    ...(label ? { label } : {}),
    ...(cta && CTA_NAME.test(cta) ? { cta } : {}),
  });
}

/** Something that looks clickable and does nothing for a second: a dead click */
function watchForDeadClick(e: MouseEvent, target: Element): void {
  if (deadWatch || !current) return;
  const view = current;
  const before = window.location.href;
  let changed = false;
  const mark = () => {
    changed = true;
  };
  let observer: MutationObserver | null = null;
  try {
    observer = new MutationObserver(mark);
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
  } catch {
    return;
  }
  deadWatch = true;
  window.addEventListener('scroll', mark, { passive: true });
  window.addEventListener('blur', mark);
  window.setTimeout(() => {
    observer?.disconnect();
    window.removeEventListener('scroll', mark);
    window.removeEventListener('blur', mark);
    deadWatch = false;
    if (changed || window.location.href !== before || current !== view || view.ended) return;
    view.dead += 1;
    addPoint(e, target, 'dead');
  }, DEAD_WAIT_MS);
}

function looksClickable(target: Element): boolean {
  if (target.closest(ACTIONABLE)) return true;
  try {
    return getComputedStyle(target).cursor === 'pointer';
  } catch {
    return false;
  }
}

function onClick(e: MouseEvent): void {
  try {
    if (!current || current.ended || !e.isTrusted) return;
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;
    const t = now();
    lastInput = t;
    current.clicks += 1;
    const privateArea = inPrivateArea(current.path);
    const actionable = target.closest(ACTIONABLE);

    // What a click on a link or button leads to: the next page's `via`
    if (actionable && !actionable.matches(FIELD)) {
      pendingVia = { ...viaOf(actionable, privateArea), at: t };
      const href = actionable instanceof HTMLAnchorElement ? actionable.href : '';
      if (href) {
        try {
          const url = new URL(href);
          if (/^https?:$/.test(url.protocol) && url.origin !== window.location.origin) {
            current.exit = 'outbound';
          } else if (url.origin === window.location.origin) {
            // A full page load (a plain link): the next load reads where it came from
            const view = current;
            writeCarry({
              sid: view.sid,
              seq: view.seq,
              path: view.path,
              via: pendingVia,
            });
          }
        } catch {
          // not a link we can read
        }
      }
    }

    addPoint(e, target, 'click');

    // Rage: three or more clicks on one spot within a second (not selecting text)
    recentClicks = recentClicks.filter((c) => t - c.t < RAGE_MS);
    recentClicks.push({ t, x: e.clientX, y: e.clientY });
    const near = recentClicks.filter(
      (c) => Math.hypot(c.x - e.clientX, c.y - e.clientY) <= RAGE_RADIUS_PX,
    );
    const selecting = (window.getSelection?.()?.toString().length ?? 0) > 0;
    if (near.length >= RAGE_CLICKS && t > rageUntil && !selecting && !target.closest(FIELD)) {
      current.rage += 1;
      rageUntil = t + RAGE_MS;
      addPoint(e, target, 'rage');
    }

    // Dead: looks clickable, and nothing happens
    if (
      !target.closest(FIELD) &&
      !target.closest('[data-track-dead="off"]') &&
      looksClickable(target)
    ) {
      watchForDeadClick(e, target);
    }
  } catch {
    // never user-facing
  }
}

/** A script error's first words: no addresses, query strings, numbers or emails */
export function cleanErrorMessage(message: string): string {
  return message
    .replace(/https?:\/\/[^\s'")]+/g, (url) => {
      try {
        const u = new URL(url);
        return `${u.hostname}${u.pathname}`;
      } catch {
        return '(address)';
      }
    })
    .replace(EMAILISH, '(email)')
    .replace(/\d{5,}/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

function sourceOf(filename: string | undefined): string | undefined {
  if (!filename) return undefined;
  try {
    const u = new URL(filename);
    const file = u.pathname.split('/').pop() ?? '';
    return `${u.hostname === window.location.hostname ? '' : `${u.hostname}/`}${file}`.slice(0, 80);
  } catch {
    return undefined;
  }
}

function noteError(message: string, filename?: string, line?: number): void {
  const v = current;
  if (!v || v.ended) return;
  // Extensions and the browser's own noise are not the site's
  if (filename && /^(chrome|moz|safari)(-web)?-extension:/.test(filename)) return;
  if (!message || message === 'Script error.' || /ResizeObserver loop/.test(message)) return;
  v.errors += 1;
  if (v.errorEvents >= MAX_ERROR_EVENTS) return;
  v.errorEvents += 1;
  const source = sourceOf(filename);
  sendFirstParty({
    name: 'js_error',
    id: newId(),
    props: {
      message: cleanErrorMessage(message),
      ...(source ? { source } : {}),
      ...(line ? { line } : {}),
    },
  });
}

function onError(e: Event): void {
  try {
    if (!(e instanceof ErrorEvent)) return;
    noteError(e.message, e.filename, e.lineno);
  } catch {
    // never user-facing
  }
}

function onRejection(e: PromiseRejectionEvent): void {
  try {
    const reason = e.reason as { message?: unknown } | undefined;
    const message =
      typeof reason?.message === 'string'
        ? reason.message
        : typeof e.reason === 'string'
          ? e.reason
          : 'Unhandled rejection';
    noteError(`Unhandled: ${message}`);
  } catch {
    // never user-facing
  }
}

function startListening(): void {
  if (started) return;
  started = true;
  lastTick = now();
  lastInput = now();
  window.setInterval(tick, TICK_MS);
  window.addEventListener('scroll', onScroll, { passive: true });
  for (const name of ['pointerdown', 'keydown', 'wheel', 'touchstart', 'mousemove'] as const) {
    window.addEventListener(name, onInput, { passive: true, capture: true });
  }
  document.addEventListener('click', onClick, true);
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') onHidden();
    else lastInput = now();
  });
  window.addEventListener('pagehide', onHidden);
}

// ═══════════════════════════════════════════════════════════════════════
// The page shown
// ═══════════════════════════════════════════════════════════════════════

/** A page was shown (a full load, or a move within the app). */
export function pageShown(pathname: string): void {
  if (!isBrowser()) return;
  try {
    if (!firstPartyAllowed()) return;
    const path = safePath(pathname);
    if (current && !current.ended && current.path === path) return;
    startListening();
    const visit = currentVisit();
    const sid = visit.sid;
    const t = now();
    const previous = current;
    if (previous) endView(path);

    let seq = 1;
    let entry = true;
    let from: string | undefined;
    let via: Via | undefined;
    if (previous && previous.sid === sid) {
      // A move within the app, in the same visit
      seq = previous.seq + 1;
      entry = false;
      from = previous.path;
      if (pendingVia && t - pendingVia.at <= VIA_MS) via = stripAt(pendingVia);
    } else if (!previous) {
      // A full page load: the visit goes on only where it was carried (analytics consent)
      const carry = readCarry();
      if (carry && carry.sid === sid) {
        seq = carry.seq + 1;
        entry = false;
        from = referrerPath() ?? carry.path;
        if (carry.via && Date.now() - carry.via.at <= CARRY_VIA_MS) via = stripAt(carry.via);
      }
    }
    pendingVia = null;

    const view: View = {
      id: newId(),
      path,
      sid,
      seq,
      entry,
      ...(from ? { from } : {}),
      ...(via ? { via } : {}),
      shownAt: t,
      shownWall: Date.now(),
      active: 0,
      scroll: 0,
      docH: 0,
      clicks: 0,
      acted: false,
      rage: 0,
      dead: 0,
      errors: 0,
      errorEvents: 0,
      points: 0,
      vitals: {},
      ended: false,
    };
    if (pendingStatus && pendingStatus.path === path) {
      view.status = pendingStatus.status;
      pendingStatus = null;
    }
    current = view;
    if (!loadView) loadView = view;
    lastInput = t;
    writeCarry({ sid, seq, path });
    measureScroll();
    // The fold, once the page has laid out
    window.setTimeout(measureScroll, 1500);
    queuePageView(common(view));
  } catch {
    // never user-facing
  }
}

function stripAt(v: Via & { at?: number }): Via {
  return {
    ...(v.cta ? { cta: v.cta } : {}),
    ...(v.label ? { label: v.label } : {}),
    ...(v.place ? { place: v.place } : {}),
  };
}

/** The page shown is an error page: 404 (not found) or 500 */
export function notePageStatus(status: number): void {
  if (!isBrowser()) return;
  try {
    const path = safePath(window.location.pathname);
    if (current && !current.ended && current.path === path) {
      current.status = status;
      queuePageView(common(current));
    } else {
      // The page view starts after the error page's own effect: it takes this then
      pendingStatus = { path, status };
    }
  } catch {
    // never user-facing
  }
}

/**
 * A Web Vital measured (components/common/WebVitals.tsx). The load's own
 * (largest paint, first paint, first byte) belong to the page the load
 * showed; responsiveness and layout shift to the page in view.
 */
export function notePageVital(name: string, value: number): void {
  if (!isBrowser() || !Number.isFinite(value)) return;
  try {
    const key = ({ LCP: 'lcp', FCP: 'fcp', TTFB: 'ttfb', INP: 'inp', CLS: 'cls' } as const)[
      name as 'LCP' | 'FCP' | 'TTFB' | 'INP' | 'CLS'
    ];
    if (!key) return;
    const ofLoad = key === 'lcp' || key === 'fcp' || key === 'ttfb';
    const view = ofLoad ? loadView : current;
    if (!view) return;
    const v = key === 'cls' ? Math.round(value * 1000) / 1000 : Math.round(value);
    view.vitals[key] = key === 'inp' ? Math.max(view.vitals.inp ?? 0, v) : v;
    // A page already left gets them on its own (the row takes them in)
    if (view.ended) queuePageView({ ...common(view), vitals: { [key]: v } });
  } catch {
    // never user-facing
  }
}

/** What was clicked just now (for a window opened by it: modal_open) */
export function recentClickVia(maxAgeMs = 2_000): Via | null {
  if (!pendingVia || now() - pendingVia.at > maxAgeMs) return null;
  return stripAt(pendingVia);
}

const WINDOW_NAME = /^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,63}$/;

/**
 * A window (dialog) opened: a contact or enquiry form, a sign-in prompt…
 * (components/ui/Modal.tsx `trackOpen`), with what was clicked to open it.
 * Hire Adda's own record only (/super-admin/conversions → Entry points).
 */
export function noteWindowOpened(name: string): void {
  if (!isBrowser() || !WINDOW_NAME.test(name)) return;
  try {
    const via = recentClickVia();
    sendFirstParty({
      name: 'modal_open',
      subject: name,
      id: newId(),
      props: {
        modal: name,
        ...(via?.cta ? { cta: via.cta } : {}),
        ...(via?.label ? { via: via.label } : {}),
        ...(via?.place ? { place: via.place } : {}),
      },
    });
  } catch {
    // never user-facing
  }
}
