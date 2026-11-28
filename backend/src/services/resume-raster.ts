/**
 * Pictures of resumes (26 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * What a candidate without Premium sees of a Premium design: an image of
 * their resume (the "Premium preview" mark drawn into it), never the HTML.
 * The live preview used to send the design as HTML under a mark that hid it
 * from printing, and anyone with the browser's developer tools could copy
 * the HTML, take the mark off and print a Premium resume for free. A
 * picture has no HTML to copy; the PDFs (resume-generator.service) always
 * needed Premium.
 *
 * Premium template samples (the made-up candidate) are pictures too for
 * anyone without Premium, for the same reason: the HTML is the template.
 * The gallery shows those samples for the Premium templates (drawing every
 * candidate's resume in 13 templates would cost seconds of CPU per visit);
 * picking one shows the candidate's own resume in it, as a picture. Free
 * templates, and everything for Premium candidates, stay HTML.
 *
 * The server comes first. Each picture is a page drawn by the shared
 * Chromium inside the backend pod, which also answers the API, so pictures
 * are drawn only when the server has room (measured 26 Nov 2026: a sample
 * card about 0.25 s of one core, a whole resume 0.6-1.1 s):
 * - one at a time per server, in a queue of their own (the PDFs' queue
 *   never waits on them), and at most SERVER_PER_MINUTE a minute;
 * - none while the machine is busy: its 1-minute load above
 *   MAX_LOAD_PER_CORE of its cores (other pods' work included);
 * - per candidate, a few a minute and a couple of hundred a day;
 * - the same HTML is drawn once (a small cache); a picture the candidate
 *   stopped waiting for (they changed the design again) is skipped before it
 *   starts; a resume's picture stops after its first pages;
 * - samples are drawn once per server until the next deploy.
 * When there is no room the builder keeps the last picture and says the
 * Premium preview is paused; free designs (HTML) are never affected.
 */
import crypto from 'crypto';
import os from 'os';
import type { Page } from 'puppeteer';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { countPdfJob, pdfQueueWaiting } from '../utils/pdf-metrics';
import { withTab } from '../utils/shared-browser';
import type { ResumePageGeometry } from './resume-styles';

export interface ResumeShot {
  /** The picture, as a data: URI (WebP) */
  src: string;
  /** Its size in CSS pixels (the page at 96 dpi; the picture is sharper) */
  width: number;
  height: number;
  /** The whole sheet's height in CSS pixels (more than `height` when cropped) */
  sheetHeight: number;
}

/** Sharpness of the live preview's picture (pixels per CSS pixel) */
export const SHEET_SCALE = 1.1;
/** A resume's picture shows its first pages only (the rest is the same design) */
export const SHEET_MAX_PAGES = 4;
/** A gallery card: the top of the first page, small */
export const THUMB_SCALE = 0.5;
export const THUMB_CROP = 1000;

/** WebP's largest side is 16383 px: a very long resume is cut there (about ten pages) */
const MAX_PIXELS_HIGH = 16_000;
const QUEUE_TIMEOUT_MS = 15_000;
const RENDER_TIMEOUT_MS = 20_000;
/** Pictures a candidate may ask for in a minute, and in a day (a one-page search counts 4) */
const PER_MINUTE = 10;
const PER_DAY = 200;
/** Pictures one server draws in a minute, for everyone */
const SERVER_PER_MINUTE = 20;
/** No picture starts while the machine's 1-minute load per core is above this */
const MAX_LOAD_PER_CORE = 0.6;
/** What the cache may hold, in characters of the pictures' data: URIs */
const CACHE_BYTES = 24 * 1024 * 1024;
const CACHE_TTL_MS = 15 * 60 * 1000;

const MM = 96 / 25.4;

class SkippedError extends Error {}

/** The picture can't start now (the server's limit or load, or the wait ran out): counted */
const busy = () => {
  countPdfJob('resume_picture', 'busy');
  return new AppError(
    'The Premium preview is paused while the server is busy. Your changes are saved; it will update shortly.',
    503,
    'RESUME_PREVIEW_BUSY'
  );
};

/** One picture at a time; the rest wait their turn (or give up after a while). Counted. */
class Queue {
  private running = false;
  private readonly waiting: Array<() => void> = [];

  private counted() {
    pdfQueueWaiting.set({ queue: 'resume_picture' }, this.waiting.length);
  }

  async run<T>(job: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (this.running) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          const i = this.waiting.indexOf(go);
          if (i !== -1) this.waiting.splice(i, 1);
          this.counted();
          reject(busy());
        }, QUEUE_TIMEOUT_MS);
        const go = () => {
          clearTimeout(timer);
          resolve();
        };
        this.waiting.push(go);
        this.counted();
      });
    }
    this.running = true;
    try {
      // Nobody is waiting for this one any more (a newer design replaced it)
      if (signal?.aborted) throw new SkippedError('skipped');
      return await job();
    } finally {
      this.running = false;
      this.waiting.shift()?.();
      this.counted();
    }
  }
}

const queue = new Queue();
/** Candidates' pictures, least recently used first */
const cache = new Map<string, { shot: ResumeShot; at: number }>();
let cacheBytes = 0;
/** The samples: kept until the server restarts (a deploy brings new templates) */
const pinned = new Map<string, ResumeShot>();
const recent = new Map<string, number[]>();
const daily = new Map<string, { day: string; count: number }>();
/** When this server drew its last pictures (everyone's) */
const drawn: number[] = [];

function cached(key: string): ResumeShot | null {
  const kept = pinned.get(key);
  if (kept) return kept;
  const hit = cache.get(key);
  if (!hit) return null;
  cache.delete(key);
  if (Date.now() - hit.at > CACHE_TTL_MS) {
    cacheBytes -= hit.shot.src.length;
    return null;
  }
  cache.set(key, hit);
  return hit.shot;
}

function remember(key: string, shot: ResumeShot, keep = false) {
  if (keep) {
    pinned.set(key, shot);
    return;
  }
  const old = cache.get(key);
  if (old) cacheBytes -= old.shot.src.length;
  cache.set(key, { shot, at: Date.now() });
  cacheBytes += shot.src.length;
  for (const [k, v] of cache) {
    if (cacheBytes <= CACHE_BYTES) break;
    cache.delete(k);
    cacheBytes -= v.shot.src.length;
  }
}

/** Refuses a candidate who asked for too many pictures this minute or today (429). */
function allow(who: string | undefined, count: number) {
  if (!who) return;
  const now = Date.now();
  const today = new Date(now).toISOString().slice(0, 10);
  const day = daily.get(who);
  const usedToday = day && day.day === today ? day.count : 0;
  if (usedToday + count > PER_DAY) {
    throw new AppError(
      'That’s a lot of Premium previews for one day. Free designs still preview as usual; Premium ones will again tomorrow.',
      429,
      'RESUME_PREVIEW_DAILY_LIMIT'
    );
  }
  const list = (recent.get(who) ?? []).filter((t) => now - t < 60_000);
  if (list.length + count > PER_MINUTE) {
    recent.set(who, list);
    throw new AppError(
      'The Premium preview is updating too often. Give it a few seconds.',
      429,
      'RESUME_PREVIEW_LIMIT'
    );
  }
  for (let i = 0; i < count; i++) list.push(now);
  recent.set(who, list);
  daily.set(who, { day: today, count: usedToday + count });
  // Forget candidates who stopped asking
  if (recent.size > 5000) {
    for (const [k, v] of recent) if (!v.some((t) => now - t < 60_000)) recent.delete(k);
  }
  if (daily.size > 20000) {
    for (const [k, v] of daily) if (v.day !== today) daily.delete(k);
  }
}

/** The machine's load per core (other pods' work included; 0 where the OS has no load average). */
export function loadPerCore(): number {
  const cores = os.cpus().length || 1;
  return os.loadavg()[0] / cores;
}

/** Refuses (503) when this server drew enough this minute, or the machine is busy. */
function serverHasRoom(count: number) {
  const now = Date.now();
  while (drawn.length && now - drawn[0] > 60_000) drawn.shift();
  if (drawn.length + count > SERVER_PER_MINUTE) throw busy();
  if (loadPerCore() > MAX_LOAD_PER_CORE) throw busy();
}

function spend(count: number) {
  const now = Date.now();
  for (let i = 0; i < count; i++) drawn.push(now);
}

export interface ShotRequest {
  html: string;
  page: ResumePageGeometry;
  scale: number;
  /** The top of the sheet only, in CSS pixels (a card, or a resume's first pages) */
  crop?: number;
}

const keyOf = (r: ShotRequest) =>
  crypto
    .createHash('sha256')
    .update(`${r.scale}|${r.crop ?? 0}|${r.page.widthMm}|`)
    .update(r.html)
    .digest('hex');

const sheetWidth = (page: ResumePageGeometry) => Math.round(page.widthMm * MM);
/** A sheet fits one page when it is no taller than the paper (the preview's own test) */
const fitsOnePage = (height: number, page: ResumePageGeometry) => height <= page.heightMm * MM + 2;

/** Lays a sheet out in the tab (nothing drawn yet); returns its height in CSS pixels. */
async function layOut(tab: Page, html: string, page: ResumePageGeometry): Promise<number> {
  await tab.setViewport({
    width: sheetWidth(page),
    height: Math.round(page.heightMm * MM),
    deviceScaleFactor: 1,
  });
  await tab.setContent(html, { waitUntil: 'load', timeout: RENDER_TIMEOUT_MS });
  await Promise.race([
    tab.evaluate(() => document.fonts.ready.then(() => undefined)),
    new Promise((resolve) => setTimeout(resolve, 5000)),
  ]).catch(() => undefined);
  return tab.evaluate(() => {
    const sheet = document.querySelector('.rs-page');
    return Math.ceil(
      sheet ? sheet.getBoundingClientRect().height : document.documentElement.scrollHeight
    );
  });
}

/** A picture of the sheet laid out in the tab. */
async function snap(tab: Page, r: ShotRequest, sheetHeight: number): Promise<ResumeShot> {
  const width = sheetWidth(r.page);
  const height = Math.max(
    1,
    Math.min(sheetHeight, r.crop ?? sheetHeight, Math.floor(MAX_PIXELS_HIGH / r.scale))
  );
  // The viewport as tall as the picture, so the mark (fixed to the
  // viewport) covers all of it
  await tab.setViewport({ width, height, deviceScaleFactor: r.scale });
  const image = await tab.screenshot({
    type: 'webp',
    quality: r.scale < 1 ? 72 : 76,
    clip: { x: 0, y: 0, width, height },
  });
  return {
    src: `data:image/webp;base64,${Buffer.from(image).toString('base64')}`,
    width,
    height,
    sheetHeight,
  };
}

/**
 * Runs `job` in a tab of the shared Chromium that loads nothing (only the
 * data: URIs inside the HTML: utils/shared-browser.ts), in the queue.
 */
async function inTab<T>(job: (tab: Page) => Promise<T>, signal?: AbortSignal): Promise<T> {
  try {
    return await queue.run(
      () =>
        withTab({ kind: 'resume_picture' }, async (tab) => {
          tab.setDefaultTimeout(RENDER_TIMEOUT_MS);
          await tab.emulateMediaType('screen');
          return job(tab);
        }),
      signal
    );
  } catch (error) {
    if (error instanceof SkippedError) {
      throw new AppError('The preview was replaced by a newer one', 409, 'RESUME_PREVIEW_SKIPPED');
    }
    if (error instanceof AppError) throw error;
    logger.error('Error drawing a resume preview:', error);
    throw new AppError('The preview couldn’t be drawn. Please try again.', 500);
  }
}

/**
 * Pictures of these sheets, in order (one browser tab for all of them).
 * `who` is the candidate asking (their allowance); samples pass none and are
 * kept until the server restarts (`keep`).
 */
export async function resumeShots(
  requests: ShotRequest[],
  opts: { who?: string; signal?: AbortSignal; keep?: boolean } = {}
): Promise<ResumeShot[]> {
  const out: Array<ResumeShot | null> = requests.map((r) => cached(keyOf(r)));
  const missing = out.map((shot, i) => (shot ? null : i)).filter((i): i is number => i !== null);
  if (!missing.length) return out as ResumeShot[];
  serverHasRoom(missing.length);
  allow(opts.who, missing.length);
  spend(missing.length);
  await inTab(async (tab) => {
    for (const i of missing) {
      if (opts.signal?.aborted) throw new SkippedError('skipped');
      const r = requests[i];
      const shot = await snap(tab, r, await layOut(tab, r.html, r.page));
      remember(keyOf(r), shot, opts.keep);
      out[i] = shot;
    }
  }, opts.signal);
  return out as ResumeShot[];
}

/**
 * A one-page design shown as a picture (resume-view.ts onePageRules): the
 * smallest step of the ladder whose sheet fits one page, found by laying
 * the steps out (a binary search that starts at the design's own step;
 * nothing is drawn until the end), then a picture of that step. `fits`
 * false: even the last step runs over, and the picture shows it.
 */
export async function fittedShot(
  search: {
    at: (step: number) => { html: string; page: ResumePageGeometry };
    from: number;
    max: number;
    scale: number;
    crop?: number;
  },
  opts: { who?: string; signal?: AbortSignal } = {}
): Promise<{ shot: ResumeShot; step: number; fits: boolean }> {
  // Counted as four pictures: a search lays out about five steps
  serverHasRoom(4);
  allow(opts.who, 4);
  spend(4);
  const rendered = new Map<number, { html: string; page: ResumePageGeometry }>();
  const at = (step: number) => {
    let r = rendered.get(step);
    if (!r) {
      r = search.at(step);
      rendered.set(step, r);
    }
    return r;
  };
  return inTab(async (tab) => {
    const heights = new Map<number, number>();
    let loaded = -1;
    const fitsAt = async (step: number) => {
      if (opts.signal?.aborted) throw new SkippedError('skipped');
      const { html, page } = at(step);
      const h = await layOut(tab, html, page);
      heights.set(step, h);
      loaded = step;
      return fitsOnePage(h, page);
    };
    // The smallest fitting step lies in [lo, hi]; `known` once hi is a step seen to fit
    const from = Math.min(search.max, Math.max(0, search.from));
    let lo = 0;
    let hi = search.max;
    let known = false;
    if (await fitsAt(from)) {
      hi = from;
      known = true;
    } else {
      lo = from + 1;
    }
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (await fitsAt(mid)) {
        hi = mid;
        known = true;
      } else {
        lo = mid + 1;
      }
    }
    let step = Math.min(lo, search.max);
    let fits = known && lo <= search.max;
    if (!fits && lo <= search.max) fits = await fitsAt(step);
    if (!fits) step = search.max;
    // The picture of that step (already laid out when it was the last one tried)
    const target = at(step);
    const request = {
      html: target.html,
      page: target.page,
      scale: search.scale,
      crop: search.crop,
    };
    const hit = cached(keyOf(request));
    if (hit) return { shot: hit, step, fits };
    const height =
      loaded === step && heights.has(step)
        ? heights.get(step)!
        : await layOut(tab, target.html, target.page);
    const shot = await snap(tab, request, height);
    remember(keyOf(request), shot);
    return { shot, step, fits };
  }, opts.signal);
}

/** An AbortSignal that fires when the client stops waiting for this response. */
export function clientGone(res: {
  on(event: 'close', cb: () => void): unknown;
  writableFinished: boolean;
}) {
  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableFinished) controller.abort();
  });
  return controller.signal;
}
