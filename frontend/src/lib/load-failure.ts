/**
 * A page that didn't finish loading (3 Dec 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A dropped connection, or a part of the site that a new release has
 * replaced, can stop a page's data or code arriving part-way. React then
 * throws where the missing part is read, and an error screen shows although
 * nothing is wrong with the page: loading it again fixes it. Sentry, 1 Dec
 * 2026 (HIRE-ADDA-WEB-12): an iPhone's connection dropped while a job
 * listing's data was arriving, and the visitor was left on "Application
 * error: a client-side exception has occurred".
 *
 * The error screens load the page again by themselves, once, or as soon as
 * the device is back online (hooks/use-error-screen.ts). Sentry files these
 * as one warning for each kind (instrumentation-client.ts).
 */

export type LoadFailureKind = 'network' | 'chunk';

/** The browsers' words for a request that never finished (without a final full stop) */
const NETWORK_MESSAGES = new Set([
  'load failed', // Safari
  'failed to fetch', // Chrome, Edge
  'networkerror when attempting to fetch resource', // Firefox
  'the network connection was lost', // Safari
  'the internet connection appears to be offline', // Safari
  'network request failed',
]);

/** A script or stylesheet of the site that didn't arrive (webpack's words, then Turbopack's) */
const CHUNK_MESSAGE = /^(loading (css )?chunk \S+ failed|failed to load chunk )/i;

/** Whether an error is a page that didn't finish loading, and which kind */
export function loadFailureKind(error: unknown): LoadFailureKind | null {
  if (!error || typeof error !== 'object') return null;
  const { name, message } = error as { name?: unknown; message?: unknown };
  if (name === 'ChunkLoadError') return 'chunk';
  if (typeof message !== 'string') return null;
  const words = message.trim();
  if (CHUNK_MESSAGE.test(words)) return 'chunk';
  if (name === 'TypeError' && NETWORK_MESSAGES.has(words.replace(/\.$/, '').toLowerCase())) {
    return 'network';
  }
  return null;
}

export const isLoadFailure = (error: unknown): boolean => loadFailureKind(error) !== null;

const RELOADED = 'ha:reloaded-after-load-failure';
/** A failure this soon after a reload for one isn't reloaded again: no loop */
const NOT_AGAIN_WITHIN_MS = 30_000;
/** The longest a reload waits for what comes first (Sentry sending its report) */
const FIRST_WAIT_MS = 2_500;

function reloadedJustNow(href: string): boolean {
  try {
    const last = JSON.parse(sessionStorage.getItem(RELOADED) ?? 'null') as {
      href?: unknown;
      at?: unknown;
    } | null;
    return (
      last?.href === href &&
      typeof last.at === 'number' &&
      Date.now() - last.at < NOT_AGAIN_WITHIN_MS
    );
  } catch {
    return false;
  }
}

/** Remembers a reload. False when it can't: then there's no reload, as a loop couldn't be told */
function noteReload(href: string): boolean {
  try {
    sessionStorage.setItem(RELOADED, JSON.stringify({ href, at: Date.now() }));
    return true;
  } catch {
    return false;
  }
}

/**
 * Loads the page again after a load failure: now, or as soon as the device
 * is back online. Not when the same address was reloaded for one moments
 * ago. It first waits for `first` (Sentry sending its report), at most
 * 2.5 s. Returns what calls it off (the screen has gone).
 */
export function reloadAfterLoadFailure(
  first?: () => PromiseLike<unknown>,
  reloadPage: () => void = () => window.location.reload(),
): () => void {
  if (typeof window === 'undefined') return () => {};
  const href = window.location.href;
  if (reloadedJustNow(href)) return () => {};

  let stopped = false;
  const reload = () => {
    void new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, FIRST_WAIT_MS);
      const done = () => {
        clearTimeout(timer);
        resolve();
      };
      try {
        Promise.resolve(first?.()).then(done, done);
      } catch {
        done();
      }
    }).then(() => {
      if (stopped || !noteReload(href)) return;
      reloadPage();
    });
  };

  if (navigator.onLine === false) {
    window.addEventListener('online', reload, { once: true });
    return () => {
      stopped = true;
      window.removeEventListener('online', reload);
    };
  }
  reload();
  return () => {
    stopped = true;
  };
}
