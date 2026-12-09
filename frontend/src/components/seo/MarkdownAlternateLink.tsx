'use client';

import { usePathname } from 'next/navigation';
import { hasMarkdownCopy, markdownAliasOf } from '@/lib/agent/markdown-alias';
import { siteOrigin } from '@/lib/agent/site';

/**
 * The page's Markdown copy, named in its head (9 Dec 2026): <link
 * rel="alternate" type="text/markdown" href="…/about.md">, the llms.txt
 * proposal's convention (lib/agent/markdown-alias.ts; proxy.ts answers the
 * address). Only for a page that has one: not a signed-in area, a one-off
 * link or a sign-in page.
 *
 * A client component for the path: the root layout that renders it
 * (components/seo/AgentMetaTags.tsx) is the same for every page, and React
 * moves the link into the head and keeps it current as people move between
 * pages. The address leaves the query out, as the canonical link does.
 * `enabled` is AGENT_MARKDOWN's switch, read on the server and passed in: a
 * browser can't read it, and the two renders must agree.
 */
export default function MarkdownAlternateLink({ enabled }: { enabled: boolean }) {
  const pathname = usePathname();
  if (!enabled || !pathname || !hasMarkdownCopy(pathname)) return null;
  return (
    <link
      rel="alternate"
      type="text/markdown"
      href={`${siteOrigin()}${markdownAliasOf(pathname)}`}
      title="This page as Markdown"
    />
  );
}
