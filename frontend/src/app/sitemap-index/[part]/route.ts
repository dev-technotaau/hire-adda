/**
 * /sitemap-index-{list}.xml — the sitemap index, one list at a time (10 Dec 2026)
 *
 * Google read the same 164 of /sitemap-index.xml's 282 files over and over
 * (Search Console and the gateway logs, 10 Dec 2026) and never the other 118:
 * the fixed pages, the curated and place pages, every company page and 112 of
 * the combination files. So the same files are listed again here, one index
 * per list, at most 128 files to an index (lib/sitemap-shards.ts
 * getIndexParts): /sitemap-index-jobs.xml, /sitemap-index-combinations.xml and
 * /sitemap-index-combinations-2.xml, … and /sitemap-index-core.xml for the
 * files no list owns (the static pages, help and news) and the news sitemap.
 * robots.txt names every part, and each can be submitted in Search Console.
 * /sitemap-index.xml and the files themselves are unchanged.
 *
 * Served at the site's root, as the files are: next.config.ts rewrites
 * /sitemap-index-{list}.xml here (a sitemap may only list what's under its own
 * folder). Built per request from the shard map each process keeps for 10
 * minutes, as /sitemap-index.xml is, and for the same reason: a copy rendered
 * by `next build` would hold the build's counts. A part only another pod lists
 * while the pods disagree about a list's level is answered too
 * (resolveIndexPart); any other address answers 404.
 *
 * @see https://www.sitemaps.org/protocol.html#index
 * @see https://developers.google.com/search/docs/crawling-indexing/sitemaps/large-sitemaps
 */

import {
  parseIndexPart,
  renderSitemapIndex,
  resolveIndexPart,
  sitemapIndexEntries,
} from '@/lib/sitemap-shards';

export async function GET(_request: Request, { params }: { params: Promise<{ part: string }> }) {
  const named = parseIndexPart((await params).part);
  const part = named ? await resolveIndexPart(named.list, named.part) : null;
  if (!part) {
    return new Response('Not found\n', {
      status: 404,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
  const body = renderSitemapIndex(await sitemapIndexEntries(part.ids, part.standalone));
  return new Response(body, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
    },
  });
}

export const dynamic = 'force-dynamic';
