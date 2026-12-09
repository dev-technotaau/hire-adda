import { buildAiTxt } from '@/lib/ai-txt';

/** /ai.txt: what our content may be used for by AI (lib/ai-txt.ts) */
export async function GET() {
  return new Response(buildAiTxt(), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      // As robots.txt: it changes on deploys only
      'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
    },
  });
}

// The same text on every request: made once, at build
export const dynamic = 'force-static';
