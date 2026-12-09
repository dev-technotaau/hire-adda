/**
 * Pages as Markdown at their own addresses (9 Dec 2026): the llms.txt
 * proposal's convention (llmstxt.org) beside our Accept: text/markdown one.
 *
 *   /about.md               the Markdown of /about
 *   /jobs/in/pune.md        the Markdown of /jobs/in/pune
 *   /index.html.md          the Markdown of / (the proposal's form for an
 *   /index.md               address without a file name; both are taken)
 *   /jobs/index.html.md     the Markdown of /jobs (the same form, any depth)
 *
 * proxy.ts answers them (lib/agent/markdown-page.ts); every page's head names
 * its own (components/seo/MarkdownAlternateLink.tsx). Pure: the browser reads
 * it too.
 */
import { PRIVATE_DISALLOW_PATHS, PUBLIC_ALLOW_PATHS } from '@/lib/crawl-policy';

/** Where Next keeps its own files and our APIs: never a page */
const NOT_PAGES = ['/_next/', '/api/', '/monitoring'];

/** The page a Markdown address names; null when it names none (not .md, or a file) */
export function markdownAliasTarget(pathname: string): string | null {
  if (!pathname.endsWith('.md') || pathname.length > 2048) return null;
  let target: string;
  if (pathname === '/index.md' || pathname === '/index.html.md') target = '/';
  else if (pathname.endsWith('/index.html.md')) {
    target = pathname.slice(0, -'/index.html.md'.length) || '/';
  } else target = pathname.slice(0, -'.md'.length);
  if (!target.startsWith('/') || target.startsWith('//')) return null;
  // A file's address (robots.txt.md, a .well-known file) isn't a page's
  if (target.includes('.')) return null;
  if (
    NOT_PAGES.some((prefix) => target === prefix.replace(/\/$/, '') || target.startsWith(prefix))
  ) {
    return null;
  }
  return target;
}

/** A page's Markdown address: "/" is /index.html.md, the rest their path with .md */
export function markdownAliasOf(pathname: string): string {
  const path = pathname.replace(/\/+$/, '') || '/';
  return path === '/' ? '/index.html.md' : `${path}.md`;
}

/**
 * The longest of these robots.txt paths that the address starts with; -1 for
 * none. `bare`: a path ending in / covers the address without it too (the
 * private /candidate/ closes the dashboard's own /candidate).
 */
function longestMatch(pathname: string, paths: readonly string[], bare = false): number {
  return paths.reduce((best, p) => {
    const matches =
      pathname.startsWith(p) || (bare && p.endsWith('/') && pathname === p.slice(0, -1));
    return matches && p.length > best ? p.length : best;
  }, -1);
}

/**
 * Whether a page has a Markdown copy worth naming: a public page, not a
 * signed-in area, a one-off link, a sign-in page or a file (robots.txt keeps
 * crawlers off the private ones; their copy would only be a sign-in
 * redirect). Decided as robots.txt decides (lib/crawl-policy.ts): the longest
 * matching path wins, an Allow on a tie, so /billing/quote is public under
 * the private /billing/.
 */
export function hasMarkdownCopy(pathname: string): boolean {
  if (!pathname.startsWith('/') || pathname.includes('.')) return false;
  if (pathname.startsWith('/auth/') || pathname === '/auth') return false;
  if (
    NOT_PAGES.some(
      (prefix) => pathname === prefix.replace(/\/$/, '') || pathname.startsWith(prefix),
    )
  ) {
    return false;
  }
  return (
    longestMatch(pathname, PUBLIC_ALLOW_PATHS) >=
    longestMatch(pathname, PRIVATE_DISALLOW_PATHS, true)
  );
}
