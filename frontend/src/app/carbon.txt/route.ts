import { crawlBaseUrl } from '@/lib/crawl-policy';
import { carbonTxt } from '@/lib/sustainability';

/** /carbon.txt (carbontxt.org, syntax 0.6): our sustainability disclosure and providers (lib/sustainability.ts) */
export async function GET() {
  return new Response(carbonTxt(crawlBaseUrl()), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      // As robots.txt: it changes on deploys only
      'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
    },
  });
}

// The same text on every request: made once, at build
export const dynamic = 'force-static';
