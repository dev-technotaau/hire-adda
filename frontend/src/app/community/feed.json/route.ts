import { feedResponse } from '@/lib/community/feeds';

/** /community/feed.json: the community feed as JSON Feed 1.1 (docs/community-feed/PLAN.md 9) */
export const GET = (request: Request) => feedResponse('json', request);

export const dynamic = 'force-dynamic';
