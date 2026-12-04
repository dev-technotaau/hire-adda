import { feedResponse } from '@/lib/community/feeds';

/** /community/feed.atom: the community feed as Atom 1.0 (docs/community-feed/PLAN.md 9) */
export const GET = (request: Request) => feedResponse('atom', request);

export const dynamic = 'force-dynamic';
