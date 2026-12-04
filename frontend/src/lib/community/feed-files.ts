/** The community feed's files for feed readers, made in feeds.ts */
export const COMMUNITY_FEEDS = {
  rss: { path: '/community/feed.xml', type: 'application/rss+xml', name: 'RSS' },
  atom: { path: '/community/feed.atom', type: 'application/atom+xml', name: 'Atom' },
  json: { path: '/community/feed.json', type: 'application/feed+json', name: 'JSON' },
} as const;

export type CommunityFeedKind = keyof typeof COMMUNITY_FEEDS;
