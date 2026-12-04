import { COMMUNITY_FEEDS } from '@/lib/community/feed-files';

/** Lets feed readers find the community feed from its pages (docs/community-feed/PLAN.md 9) */
export default function FeedFileLinks() {
  return Object.values(COMMUNITY_FEEDS).map(({ path, type, name }) => (
    <link
      key={path}
      rel="alternate"
      type={type}
      title={`Hire Adda Community Feed (${name})`}
      href={path}
    />
  ));
}
