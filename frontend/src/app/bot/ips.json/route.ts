import { crawlerAddressList } from '@/lib/crawler-addresses';

/**
 * /bot/ips.json: the addresses HireAddaBot's requests come from, for machines
 * (lib/crawler-addresses.ts). The crawler's own check of its proxy reads this
 * page too, once a minute (backend/src/ingest/http/proxy-watch.ts).
 */
export async function GET() {
  return Response.json(crawlerAddressList(), {
    headers: {
      // It changes on deploys only
      'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
    },
  });
}

// The same list on every request: made once, at build
export const dynamic = 'force-static';
