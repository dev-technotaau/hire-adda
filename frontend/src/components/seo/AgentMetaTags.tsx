import { agentInfo, agentMarkdownOn, siteOrigin } from '@/lib/agent/site';
import { API_CATALOG_PATH } from '@/lib/api-catalog';
import MarkdownAlternateLink from './MarkdownAlternateLink';

/**
 * The four `agent:` meta tags (the names Cloudflare's "Search for Agents"
 * uses): ask /.well-known/search instead of crawling, and ask for any page as
 * Markdown (lib/agent/site.ts, 8 Dec 2026).
 *
 * Every page has them: the root layout puts them in its head, and the crash
 * page (app/global-error.tsx), which replaces the whole layout when it fails,
 * renders them too. React moves meta and link tags into the head wherever
 * they are rendered. One component for both, so the two can't drift apart.
 *
 * With them, the link to our API catalog (RFC 9727, lib/api-catalog.ts): the
 * search and our other APIs, for machines; and (9 Dec 2026) the link to the
 * page's own Markdown copy at its .md address (MarkdownAlternateLink.tsx).
 */
export default function AgentMetaTags() {
  const info = agentInfo();
  return (
    <>
      <meta name="agent:instructions" content={info.instructions} />
      <meta name="agent:endpoint" content={info.endpoint} />
      <meta name="agent:method" content={info.method} />
      <meta name="agent:documentation" content={info.documentation} />
      <link rel="api-catalog" href={`${siteOrigin()}${API_CATALOG_PATH}`} />
      <MarkdownAlternateLink enabled={agentMarkdownOn()} />
    </>
  );
}
