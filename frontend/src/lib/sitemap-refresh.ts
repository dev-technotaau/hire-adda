/**
 * Keeps each frontend pod's sitemap files fresh (owner decision, 5 Nov 2026).
 *
 * Next.js keeps a rendered sitemap file for 10 minutes per pod; after that,
 * the first request is answered with the old copy while a new one renders in
 * the background. A crawler that reads a file a few times a day therefore got
 * whatever that pod had rendered at its previous read, hours old: the jobs file
 * still listed 8,809 jobs at 20:46 IST on 5 Nov when 8,990 were live.
 *
 * So each pod asks itself for every sitemap file once an hour, at :20 UTC, 13
 * minutes after the landing catalogue's hourly build (:07,
 * backend/src/jobs/search-upkeep.queue.ts). A file older than 10 minutes then
 * renders again, and its lists are read fresh (Next waits for a stale data
 * entry when the result is kept: `willConsumerServerCache`). One file at a
 * time, each waited for, so two files never render at once: 10,000 URLs to a
 * file (lib/sitemap-shards.ts), since a 50,000-URL file's render took a pod
 * past its memory limit on 6 Nov. Nothing runs in a pod's first 10 minutes (a rollout's tight memory),
 * outside production, or while `next build` runs (instrumentation doesn't).
 *
 * Every run ends, and one run never stops the next (6 Nov 2026). The first
 * version waited on each step with no limit and set the next run only once a
 * run had ended: in production each pod's first run (23:50 IST, 5 Nov)
 * rendered the first file and then waited forever, so no other run followed
 * and nothing was logged. Now the next run is set before a run starts, every
 * step has a time limit (a file that gets no answer ends the run, named in the
 * log), and a run still going at the next one's time is reported, not doubled.
 * The requests are plain `node:http` ones, each on its own connection, whose
 * body (up to 20 MB) is never read.
 */
import { get } from 'node:http';
import { getShardIds } from '@/lib/sitemap-shards';

/** Minute past each hour (UTC) the refresh runs. */
const REFRESH_MINUTE = 20;
/** No refresh in a pod's first minutes: a rollout has old and new pods up. */
const QUIET_AFTER_START_MS = 10 * 60_000;
/** How often a file still served from its old copy is asked again. */
const SETTLE_POLL_MS = 5_000;
/** The longest a file is waited for (a 10,000-URL file renders in a few seconds). */
const SETTLE_MAX_MS = 120_000;
/** The longest one answer, or the list of files, is waited for. */
const ANSWER_TIMEOUT_MS = 60_000;
/** A run older than this is taken for dead, whatever it was doing, and replaced. */
const RUN_DEAD_MS = 3 * 60 * 60_000;
/**
 * How the refresh's requests name themselves. request-guard.cjs lets these
 * through its per-address limit when they come straight from this pod (10 Dec
 * 2026): it has the same words, and its test holds the two to each other.
 */
export const SITEMAP_REFRESH_USER_AGENT = 'hire-adda-sitemap-refresh';

/** Asks this server for a file: its `x-nextjs-cache` state (MISS, STALE, HIT…). */
export type AskServer = (url: string) => Promise<string | null>;

export interface RefreshResult {
  files: number;
  rendered: number;
  fresh: number;
  failed: number;
  /** The file that got no answer, where the run ended */
  stoppedAt?: string;
}

/** A step that got no answer in time. */
class NoAnswer extends Error {}

let started = false;

/** Start the hourly refresh in this server process (once). */
export function startSitemapRefresh(): void {
  if (started || process.env.NODE_ENV !== 'production') return;
  started = true;
  scheduleHourly(createRefresher(), Date.now() + QUIET_AFTER_START_MS);
}

/** The next :20 UTC after `after`. */
export function nextRefreshAt(after: number): number {
  const at = new Date(after);
  at.setUTCMinutes(REFRESH_MINUTE, 0, 0);
  if (at.getTime() <= after) at.setUTCHours(at.getUTCHours() + 1);
  return at.getTime();
}

/**
 * Runs `task` at every :20 UTC from `after` on. The next run is set before
 * each one starts, so a run that never ends can't stop the ones after it.
 */
export function scheduleHourly(task: () => Promise<unknown>, after: number): void {
  const timer = setTimeout(
    () => {
      // A minute on, so a timer that fires early can't set this same :20 again.
      scheduleHourly(task, Date.now() + 60_000);
      task().catch((err: unknown) => {
        console.warn('[sitemap-refresh] failed:', err instanceof Error ? err.message : err);
      });
    },
    nextRefreshAt(after) - Date.now(),
  );
  // Never what keeps a stopping process alive.
  timer.unref?.();
}

/**
 * One run per call, unless the last run is still going: then that run, and
 * the step it's on, are reported and this call is skipped. A run older than
 * RUN_DEAD_MS is taken for dead and replaced.
 */
export function createRefresher(
  refresh: (opts: { onStep: (step: string) => void }) => Promise<unknown> = refreshSitemaps,
): () => Promise<void> {
  let current: { since: number; step: string } | null = null;
  return async () => {
    if (current) {
      const since = new Date(current.since).toISOString();
      if (Date.now() - current.since < RUN_DEAD_MS) {
        console.warn(
          `[sitemap-refresh] skipped: the run started ${since} is still on ${current.step}`,
        );
        return;
      }
      console.warn(
        `[sitemap-refresh] the run started ${since} never ended (last on ${current.step}); starting another`,
      );
    }
    const run = { since: Date.now(), step: 'the list of files' };
    current = run;
    try {
      await refresh({
        onStep: (step) => {
          run.step = step;
        },
      });
    } finally {
      if (current === run) current = null;
    }
  };
}

/** Ask this server for every sitemap file, one at a time. */
export async function refreshSitemaps({
  base = `http://127.0.0.1:${process.env.PORT || '3000'}`,
  ask = askServer,
  onStep = () => undefined,
}: {
  base?: string;
  ask?: AskServer;
  onStep?: (step: string) => void;
} = {}): Promise<RefreshResult> {
  const began = Date.now();
  onStep('the list of files');
  const ids = await within(getShardIds(), ANSWER_TIMEOUT_MS, 'the list of files');
  const paths = [...ids.map((id) => `/sitemap/${id}.xml`), '/sitemap-news.xml'];
  const out: RefreshResult = { files: paths.length, rendered: 0, fresh: 0, failed: 0 };
  for (const path of paths) {
    onStep(path);
    try {
      out[(await refreshFile(`${base}${path}`, ask)) ? 'rendered' : 'fresh']++;
    } catch (err) {
      out.failed++;
      console.warn(`[sitemap-refresh] ${path}:`, err instanceof Error ? err.message : err);
      // A server that doesn't answer for one file would likely keep the rest waiting too.
      if (err instanceof NoAnswer) {
        out.stoppedAt = path;
        break;
      }
    }
  }
  console.info(
    `[sitemap-refresh] ${out.files} files: ${out.rendered} rendered again, ${out.fresh} already fresh, ${out.failed} failed${out.stoppedAt ? `, stopped at ${out.stoppedAt}` : ''}, ${Math.round((Date.now() - began) / 1000)} s`,
  );
  return out;
}

/**
 * Ask for one file. True when it rendered again: at once (MISS), or in the
 * background after an old copy was served (STALE), which is then waited for
 * until the new copy is the one served.
 */
async function refreshFile(url: string, ask: AskServer): Promise<boolean> {
  const first = await within(ask(url), ANSWER_TIMEOUT_MS, 'the file');
  if (first === 'MISS') return true;
  if (first !== 'STALE') return false;
  const deadline = Date.now() + SETTLE_MAX_MS;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, SETTLE_POLL_MS));
    if ((await within(ask(url), ANSWER_TIMEOUT_MS, 'the file')) !== 'STALE') return true;
  }
  throw new Error(`still served from its old copy after ${SETTLE_MAX_MS / 1000} s`);
}

/** `promise`, or a NoAnswer once `ms` have passed without it settling. */
function within<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new NoAnswer(`${what}: no answer in ${ms / 1000} s`)), ms);
    timer.unref?.();
  });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}

/** The `x-nextjs-cache` state this server gives a file; the body is never read. */
function askServer(url: string): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const req = get(
      url,
      { agent: false, headers: { 'user-agent': SITEMAP_REFRESH_USER_AGENT } },
      (res) => {
        const status = res.statusCode ?? 0;
        const state = res.headers['x-nextjs-cache'];
        res.destroy();
        if (status < 200 || status >= 300) reject(new Error(`answered ${status}`));
        else resolve(typeof state === 'string' ? state : null);
      },
    );
    // Its own limit, a little inside `within`'s, so the connection is closed too.
    const timer = setTimeout(
      () => req.destroy(new NoAnswer(`no answer in ${ANSWER_TIMEOUT_MS / 1000 - 5} s`)),
      ANSWER_TIMEOUT_MS - 5_000,
    );
    timer.unref?.();
    req.on('close', () => clearTimeout(timer));
    req.on('error', reject);
  });
}
