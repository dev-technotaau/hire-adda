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
 * time, each waited for, so two of the 20 MB combination files never render
 * at once. Nothing runs in a pod's first 10 minutes (a rollout's tight memory),
 * outside production, or while `next build` runs (instrumentation doesn't).
 */
import { getShardIds } from '@/lib/sitemap-shards';

/** Minute past each hour (UTC) the refresh runs. */
const REFRESH_MINUTE = 20;
/** No refresh in a pod's first minutes: a rollout has old and new pods up. */
const QUIET_AFTER_START_MS = 10 * 60_000;
/** How often a file still served from its old copy is asked again. */
const SETTLE_POLL_MS = 5_000;
/** The longest a file is waited for (the 50,000-URL file renders in about 15 s). */
const SETTLE_MAX_MS = 120_000;

let started = false;

/** Start the hourly refresh in this server process (once). */
export function startSitemapRefresh(): void {
  if (started || process.env.NODE_ENV !== 'production') return;
  started = true;
  schedule(Date.now() + QUIET_AFTER_START_MS);
}

/** The next :20 UTC after `after`. */
export function nextRefreshAt(after: number): number {
  const at = new Date(after);
  at.setUTCMinutes(REFRESH_MINUTE, 0, 0);
  if (at.getTime() <= after) at.setUTCHours(at.getUTCHours() + 1);
  return at.getTime();
}

function schedule(after: number): void {
  const at = nextRefreshAt(after);
  const timer = setTimeout(() => {
    refreshSitemaps()
      .catch((err: unknown) => {
        console.warn('[sitemap-refresh] failed:', err instanceof Error ? err.message : err);
      })
      .finally(() => schedule(Date.now()));
  }, at - Date.now());
  // Never what keeps a stopping process alive.
  timer.unref?.();
}

/** Ask this server for every sitemap file, one at a time. */
export async function refreshSitemaps(
  base = `http://127.0.0.1:${process.env.PORT || '3000'}`,
): Promise<{ files: number; rendered: number; fresh: number; failed: number }> {
  const began = Date.now();
  const ids = await getShardIds();
  const paths = [...ids.map((id) => `/sitemap/${id}.xml`), '/sitemap-news.xml'];
  const out = { files: paths.length, rendered: 0, fresh: 0, failed: 0 };
  for (const path of paths) {
    try {
      out[(await refreshFile(`${base}${path}`)) ? 'rendered' : 'fresh']++;
    } catch (err) {
      out.failed++;
      console.warn(`[sitemap-refresh] ${path}:`, err instanceof Error ? err.message : err);
    }
  }
  console.info(
    `[sitemap-refresh] ${out.files} files: ${out.rendered} rendered again, ${out.fresh} already fresh, ${out.failed} failed, ${Math.round((Date.now() - began) / 1000)} s`,
  );
  return out;
}

/**
 * Ask for one file. True when it rendered again: at once (MISS), or in the
 * background after an old copy was served (STALE), which is then waited for
 * until the new copy is the one served.
 */
async function refreshFile(url: string): Promise<boolean> {
  const first = await cacheState(url);
  if (first === 'MISS') return true;
  if (first !== 'STALE') return false;
  const deadline = Date.now() + SETTLE_MAX_MS;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, SETTLE_POLL_MS));
    if ((await cacheState(url)) !== 'STALE') return true;
  }
  throw new Error(`still served from its old copy after ${SETTLE_MAX_MS / 1000} s`);
}

/** The `x-nextjs-cache` state a request for the file gets; the body isn't read. */
async function cacheState(url: string): Promise<string | null> {
  const res = await fetch(url, {
    cache: 'no-store',
    headers: { 'user-agent': 'hire-adda-sitemap-refresh' },
  });
  const state = res.headers.get('x-nextjs-cache');
  await res.body?.cancel().catch(() => undefined);
  if (!res.ok) throw new Error(`answered ${res.status}`);
  return state;
}
