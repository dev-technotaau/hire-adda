import { crawlBaseUrl } from '@/lib/crawl-policy';
import { buildHumansTxt } from '@/lib/humans-txt';

/** /humans.txt: who makes Hire Adda and what it's built with (lib/humans-txt.ts) */
export async function GET() {
  return new Response(buildHumansTxt(crawlBaseUrl()), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      // As robots.txt: it changes on deploys only
      'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
    },
  });
}

// The same text on every request: made once, at build (its "Last update" is the build's month)
export const dynamic = 'force-static';
