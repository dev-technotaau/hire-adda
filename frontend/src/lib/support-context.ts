import type { SupportSubmissionContext } from '@/types/ticket';

/**
 * Where a help desk form was sent from.
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every contact and ticket form attaches this, so the agent sees the page
 * (and the page before it) the person was on, and their browser, without
 * asking (helpdesk-implementation-plan.md D3). Secrets in the query string
 * (reset tokens, codes, signed links) are dropped here and again on the
 * server. The previous page comes from a small in-app history kept in
 * sessionStorage by RouteHistoryTracker: in a single-page app the browser's
 * referrer stops at the first page.
 */

const HISTORY_KEY = 'ha_route_history';
const HISTORY_SIZE = 10;

const SENSITIVE_PARAM =
  /^(t|tk|token|code|otp|key|apikey|api_key|secret|signature|sig|password|pass|pwd|state|session|sessionid|sid|auth|access_token|refresh_token|id_token|jwt|email|phone|mobile)$/i;

/** A URL without credentials, secret parameters or a key=value fragment. */
export function scrubUrl(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  try {
    const url = new URL(
      raw,
      typeof window !== 'undefined' ? window.location.origin : 'https://hireadda.in',
    );
    url.username = '';
    url.password = '';
    for (const name of Array.from(url.searchParams.keys())) {
      if (SENSITIVE_PARAM.test(name)) url.searchParams.delete(name);
    }
    if (url.hash.includes('=')) url.hash = '';
    return url.toString().slice(0, 1000);
  } catch {
    return undefined;
  }
}

function readHistory(): string[] {
  try {
    const raw = sessionStorage.getItem(HISTORY_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

/** Remember an in-app page (RouteHistoryTracker calls this on every navigation). */
export function recordRoute(path: string): void {
  try {
    const history = readHistory();
    if (history[history.length - 1] === path) return;
    history.push(path);
    sessionStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(-HISTORY_SIZE)));
  } catch {
    /* storage unavailable (private mode): no previous page */
  }
}

/** The in-app page before the current one, as a full URL. */
export function previousInAppUrl(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  const current = window.location.pathname + window.location.search;
  const history = readHistory();
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i] !== current) return scrubUrl(window.location.origin + history[i]);
  }
  return undefined;
}

function platformOf(): string | undefined {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string; mobile?: boolean } };
  const p = nav.userAgentData?.platform || navigator.platform;
  return p ? `${p}${nav.userAgentData?.mobile ? ' (mobile)' : ''}`.slice(0, 60) : undefined;
}

/**
 * The context to send with a form. `surface` is the kind of form
 * (contact-page, contact-modal, help-center…), `context` the page it sat
 * on (login-employer, pricing-candidate…), `form` its purpose.
 */
export function captureSupportContext(opts: {
  surface: string;
  context?: string;
  form?: string;
}): SupportSubmissionContext {
  if (typeof window === 'undefined')
    return { surface: opts.surface, context: opts.context, form: opts.form };
  let timezone: string | undefined;
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    timezone = undefined;
  }
  const referrer = document.referrer ? scrubUrl(document.referrer) : undefined;
  return {
    surface: opts.surface,
    context: opts.context,
    form: opts.form,
    pageUrl: scrubUrl(window.location.href),
    pageTitle: document.title?.slice(0, 300) || undefined,
    previousUrl: previousInAppUrl(),
    referrer: referrer && !referrer.startsWith(window.location.origin) ? referrer : undefined,
    client: {
      locale: navigator.language?.slice(0, 40),
      timezone,
      viewport: `${window.innerWidth}x${window.innerHeight}`,
      screen: `${window.screen.width}x${window.screen.height}`,
      platform: platformOf(),
      colorScheme: window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
    },
  };
}
