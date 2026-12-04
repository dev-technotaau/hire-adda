import { feedResponse } from '@/lib/community/feeds';

/** /community/feed.xml: the community feed as RSS 2.0 (docs/community-feed/PLAN.md 9) */
export const GET = (request: Request) => feedResponse('rss', request);

export const dynamic = 'force-dynamic';
