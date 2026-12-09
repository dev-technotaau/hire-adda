/**
 * /llms.txt and /llms-full.txt as responses (app/llms.txt/route.ts,
 * app/llms-full.txt/route.ts): the live plans, counts and community switch,
 * then the text (lib/llms/build.ts). Each read keeps its own cache: the plans
 * five minutes and dropped at once when a plan is edited (PLANS_TAG), the
 * counts ten minutes, the switch fifteen seconds, so a request costs no API
 * call most of the time.
 */
import { siteOrigin } from '@/lib/agent/site';
import { communityOn } from '@/lib/community/switch';
import { fetchPublicPlans } from '@/lib/pricing.server';
import { fetchPublicCounts } from '@/lib/public-counts';
import { llmsFullTxt, llmsTxt } from './build';

export type LlmsFile = 'llms.txt' | 'llms-full.txt';

/**
 * How long a read may take before the file goes without it: a slow API must
 * not hold an AI crawler's request. The read itself carries on, and fills its
 * cache for the next request.
 */
export const READ_WAIT_MS = 3000;

/** The read's answer, or `fallback` if it fails or takes longer than READ_WAIT_MS */
function within<T>(read: Promise<T>, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), READ_WAIT_MS);
  });
  return Promise.race([read.catch(() => fallback), late]).finally(() => clearTimeout(timer));
}

export async function llmsResponse(file: LlmsFile): Promise<Response> {
  const [plans, counts, community] = await Promise.all([
    within(fetchPublicPlans(), []),
    within(fetchPublicCounts(), null),
    within(communityOn(), false),
  ]);
  const input = { origin: siteOrigin(), plans, counts, communityOn: community };
  const text = file === 'llms-full.txt' ? llmsFullTxt(input) : llmsTxt(input);
  // A copy made without the live plans or counts is kept a minute, not an hour
  const complete = plans.length > 0 && counts !== null;
  return new Response(text, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': complete
        ? 'public, max-age=3600, stale-while-revalidate=86400'
        : 'public, max-age=60',
    },
  });
}
