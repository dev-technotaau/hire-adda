/**
 * The server's one Chromium (26 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every PDF and picture the server draws runs in a tab of one shared
 * Chromium: resume PDFs (resume-generator.service) and Premium pictures
 * (resume-raster), invoices (invoice-pdf), Word resumes shown or watermarked
 * as PDFs (resume-watermark.service), and community posts' share pictures
 * (community/share-images). One browser rather than
 * one per job: a launch costs about a second of CPU and its own memory.
 *
 * It is watched, because a long-lived Chromium is the one part of the server
 * that can hang or grow without anything noticing:
 * - started on first use (jobs that come while it starts share the launch);
 * - started again when it crashes (it disconnects), when it stops answering
 *   (a tab timed out, and the browser didn't answer a 5-second check), and
 *   after RECYCLE_TABS tabs or RECYCLE_AFTER_MS. A retiring browser finishes
 *   its open tabs (up to DRAIN_MS) and is then closed; new tabs open in the
 *   new one meanwhile;
 * - counted for Prometheus (pdf-metrics.ts): jobs by kind and outcome, their
 *   time, tabs open, and restarts by reason, with alerts on them.
 *
 * A tab loads nothing from the network: only what the HTML carries (data:
 * URIs), unless the job names hosts it may load from (invoices: their Google
 * Fonts). Before this, the Word converter launched its own Chromium for every
 * file and drew the uploaded file's HTML with the network open.
 */
import puppeteer, { type Browser, type HTTPRequest, type Page } from 'puppeteer';
import logger from '../config/logger';
import {
  chromiumRestartsTotal,
  chromiumTabsOpen,
  countPdfJob,
  pdfJobSeconds,
  type PdfKind,
  type PdfOutcome,
} from './pdf-metrics';

/** Tabs a browser opens before it is replaced */
export const RECYCLE_TABS = 300;
/** How long a browser lives before it is replaced */
export const RECYCLE_AFTER_MS = 6 * 60 * 60 * 1000;
/** How long a retiring browser may take to finish its open tabs */
const DRAIN_MS = 3 * 60 * 1000;
/** How long a browser has to answer after one of its tabs timed out */
const PROBE_MS = 5000;
const LAUNCH_ARGS = ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'];

interface Held {
  browser: Browser;
  startedAt: number;
  /** Tabs opened in it, and open now */
  tabs: number;
  open: number;
  retiring: boolean;
  /** Closed on purpose (not a crash) */
  closing: boolean;
  checking: boolean;
  /** Closes it once its last open tab is done (a retiring browser) */
  onDrained?: () => void;
}

let current: Held | null = null;
let launching: Promise<Held> | null = null;
/** Every browser still running (the current one and any retiring): the tabs gauge */
const running = new Set<Held>();

function countTabs() {
  let open = 0;
  for (const h of running) open += h.open;
  chromiumTabsOpen.set(open);
}

async function launch(): Promise<Held> {
  const browser = await puppeteer.launch({ args: LAUNCH_ARGS, headless: true });
  const held: Held = {
    browser,
    startedAt: Date.now(),
    tabs: 0,
    open: 0,
    retiring: false,
    closing: false,
    checking: false,
  };
  running.add(held);
  browser.on('disconnected', () => {
    running.delete(held);
    countTabs();
    if (current === held) current = null;
    if (!held.closing) {
      chromiumRestartsTotal.inc({ reason: 'crashed' });
      logger.warn('The shared Chromium disconnected; the next job starts a new one');
    }
  });
  return held;
}

/** The browser new tabs open in: the running one, or a new one */
async function browserForNewTab(): Promise<Held> {
  if (current && current.browser.connected && !current.retiring) return current;
  if (!launching) {
    launching = launch()
      .then((h) => {
        current = h;
        return h;
      })
      .finally(() => {
        launching = null;
      });
  }
  return launching;
}

function close(h: Held, kill: boolean) {
  if (h.closing) return;
  h.closing = true;
  running.delete(h);
  countTabs();
  if (kill) h.browser.process()?.kill('SIGKILL');
  void h.browser.close().catch(() => undefined);
}

/**
 * Replaces a browser: new tabs open in a new one. A hung one is killed at
 * once; a recycled one finishes its open tabs first (at most DRAIN_MS).
 */
function retire(h: Held, reason: 'recycled' | 'hung') {
  if (h.retiring) return;
  h.retiring = true;
  if (current === h) current = null;
  chromiumRestartsTotal.inc({ reason });
  if (reason === 'hung') {
    logger.warn('The shared Chromium stopped answering; it was killed and a new one starts');
    close(h, true);
    return;
  }
  if (h.open === 0) {
    close(h, false);
    return;
  }
  h.onDrained = () => close(h, false);
  setTimeout(() => close(h, true), DRAIN_MS).unref();
}

/** After a tab timed out: whether the browser itself still answers */
async function checkAlive(h: Held) {
  if (h.retiring || h.checking) return;
  h.checking = true;
  try {
    const answered = await Promise.race([
      h.browser.version().then(() => true),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), PROBE_MS).unref()),
    ]);
    if (!answered) retire(h, 'hung');
  } catch {
    retire(h, 'hung');
  } finally {
    h.checking = false;
  }
}

/** Whether a tab may load this: only data: URIs, or https from the job's hosts */
export function mayLoad(url: string, allowHosts: readonly string[] = []): boolean {
  if (url.startsWith('data:') || url === 'about:blank') return true;
  if (!allowHosts.length) return false;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && allowHosts.includes(u.hostname);
  } catch {
    return false;
  }
}

const isTimeout = (error: unknown) => error instanceof Error && error.name === 'TimeoutError';

export interface TabOptions {
  /** What it draws, for the metrics */
  kind: PdfKind;
  /** Hosts the page may load from (https only); none: only what the HTML carries */
  allowHosts?: readonly string[];
}

/**
 * Runs `job` in a new tab of the shared Chromium and closes the tab after,
 * whatever happens. Counted (pdf-metrics.ts): its kind, its outcome and its
 * time. A timeout checks that the browser still answers.
 */
export async function withTab<T>(opts: TabOptions, job: (tab: Page) => Promise<T>): Promise<T> {
  const started = process.hrtime.bigint();
  let outcome: PdfOutcome = 'ok';
  let h: Held | undefined;
  let tab: Page | undefined;
  try {
    h = await browserForNewTab();
    h.tabs++;
    h.open++;
    countTabs();
    tab = await h.browser.newPage();
    await tab.setRequestInterception(true);
    tab.on('request', (request: HTTPRequest) => {
      if (mayLoad(request.url(), opts.allowHosts)) void request.continue();
      else void request.abort();
    });
    return await job(tab);
  } catch (error) {
    outcome = isTimeout(error) ? 'timeout' : 'failed';
    if (outcome === 'timeout' && h) void checkAlive(h);
    throw error;
  } finally {
    if (tab) await tab.close().catch(() => undefined);
    countPdfJob(opts.kind, outcome);
    pdfJobSeconds.observe({ kind: opts.kind }, Number(process.hrtime.bigint() - started) / 1e9);
    if (h) {
      h.open--;
      countTabs();
      if (h.retiring) {
        if (h.open === 0) h.onDrained?.();
      } else if (h.tabs >= RECYCLE_TABS || Date.now() - h.startedAt >= RECYCLE_AFTER_MS) {
        retire(h, 'recycled');
      }
    }
  }
}

/** On shutdown: every browser closed */
export async function closeSharedBrowser(): Promise<void> {
  current = null;
  await Promise.all(
    [...running].map(async (h) => {
      h.closing = true;
      running.delete(h);
      await h.browser.close().catch(() => undefined);
    })
  );
  countTabs();
}
