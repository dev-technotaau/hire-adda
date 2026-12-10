/**
 * /sitemap-index.xml — Canonical Sitemap Index
 *
 * Next.js 16 emits the shard files at `/sitemap/[id].xml` via
 * `app/sitemap.ts` + `generateSitemaps()`, and (as of 16.2.x) also serves a
 * bare shard index at `/sitemap.xml` natively. This hand-written index is the
 * CANONICAL one advertised in robots.txt: it references every shard AND the
 * standalone sitemaps (e.g. Google News), and carries our own cache headers.
 * It lives at `/sitemap-index.xml` to avoid colliding with the metadata route
 * Next now registers at `/sitemap.xml`.
 *
 * The shard layout is defined ONCE in `lib/sitemap-shards.ts` and consumed by
 * both this route handler AND `app/sitemap.ts`. Adding a new shard there
 * auto-propagates here without code changes.
 *
 * The same files are listed again one index per list, at most 128 files each
 * (app/sitemap-index/[part]/route.ts, 10 Dec 2026): Google read 164 of this
 * index's 282 files and never the rest. This index stays as it is.
 *
 * @see https://www.sitemaps.org/protocol.html#index
 */

import {
  getShardIds,
  renderSitemapIndex,
  sitemapIndexEntries,
  STANDALONE_SITEMAP_PATHS,
} from '@/lib/sitemap-shards';

async function buildSitemapIndex(): Promise<string> {
  /*
   * `lastmod` is per-shard: when that file's own content last changed (10 Dec
   * 2026, lib/sitemap-file-dates.ts), else the newest `updatedAt` in the data
   * its list renders — never the render time. Stamping everything with "now"
   * (which is what this did) meant every 10-minute revalidation announced that
   * all eleven sitemaps had just changed, which trains crawlers to ignore
   * `lastmod` and re-fetch shards that never moved.
   */
  const ids = await getShardIds();

  /*
   * Per-shard entries, advertised at the ROOT-LEVEL `/sitemap-{id}.xml` alias
   * rather than the `/sitemap/{id}.xml` path Next actually generates.
   *
   * This is load-bearing, not cosmetic. The sitemap protocol scopes a sitemap
   * file to its own directory: a file served from `/sitemap/4.xml` may only
   * list URLs under `https://host/sitemap/`. Every URL our shards contain sits
   * at the site root (`/`, `/jobs/...`, `/companies/...`), so while the index
   * pointed at `/sitemap/{id}.xml` Google discarded all of them — Search
   * Console read exactly one of eleven children, `/sitemap-news.xml`, which is
   * the only one that already lived at the root.
   *
   * `next.config.ts` rewrites `/sitemap-{id}.xml` → `/sitemap/{id}.xml`, so the
   * bytes are identical and `generateSitemaps()` is untouched; only the path
   * Google sees moves up to the root, where listing root URLs is in scope.
   *
   * @see https://www.sitemaps.org/protocol.html#location
   *
   * After them, the standalone sitemap files — live at the root rather than
   * under the /sitemap/{id}.xml shard scheme. See STANDALONE_SITEMAP_PATHS in
   * lib/sitemap-shards.ts (currently /sitemap-news.xml only — distinct
   * namespace + 5-min refresh cadence), stamped with the deploy.
   */
  return renderSitemapIndex(await sitemapIndexEntries(ids, STANDALONE_SITEMAP_PATHS));
}

export async function GET() {
  const body = await buildSitemapIndex();
  return new Response(body, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
    },
  });
}

// Built per request (owner decision, 5 Nov 2026), from the shard map and the
// lastmods each process keeps for 10 minutes (lib/sitemap-shards.ts), so
// growing job and company counts still show within 10 minutes. It was cached
// for 10 minutes instead (`revalidate = 600`), which made `next build` render
// it into the image with the build's own counts (none readable there: one
// combination file), and a pod served that index to the first crawler after
// every start, leaving out the files past the build's count.
export const dynamic = 'force-dynamic';
