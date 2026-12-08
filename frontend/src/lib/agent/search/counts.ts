/**
 * Counts for the pages people searched that the job catalogue doesn't hold
 * (8 Dec 2026). The API names them without one (backend
 * agent-search/site-pages.ts popularPages); they are counted here as the
 * sitemap counts them (app/sitemap.ts withoutThinLandings): each page's
 * filters read from its address, then POST /public/jobs/landing-counts with
 * every job first, to compare. The sitemap's thin-page rule then leaves the
 * thin ones out (results.ts). Counts that can't be read keep the pages, as
 * the sitemap does.
 */
import { parseJobSearchSlug, presetFromSlug } from '@/lib/job-slug-resolver';
import { serverRenderHeaders } from '@/lib/server-api';
import type { ApiSitePage } from './results';

/** How long the counts may take: a little past the API's own answer */
const COUNT_TIMEOUT_MS = 3000;

export async function countSearchedPages(
  pages: ApiSitePage[],
  apiBase: string,
): Promise<ApiSitePage[]> {
  const asked: Array<{ index: number; preset: Record<string, string> }> = [];
  pages.forEach((page, index) => {
    if (page.kind !== 'popular' || page.count !== null) return;
    const match = parseJobSearchSlug(
      page.path
        .replace(/^\/jobs\//, '')
        .split('/')
        .filter(Boolean),
    );
    // As the sitemap: a page it can't read as a search is never counted
    if (match.kind === 'detail' || match.kind === 'unknown') return;
    asked.push({ index, preset: presetFromSlug(match) });
  });
  if (asked.length === 0) return pages;
  try {
    const res = await fetch(`${apiBase.replace(/\/+$/, '')}/public/jobs/landing-counts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...serverRenderHeaders() },
      body: JSON.stringify({ presets: [{}, ...asked.map((a) => a.preset)] }),
      cache: 'no-store',
      signal: AbortSignal.timeout(COUNT_TIMEOUT_MS),
    });
    if (!res.ok) return pages;
    const body = (await res.json()) as { data?: { counts?: Array<number | null> } } | null;
    const [everyJob = null, ...counts] = body?.data?.counts ?? [];
    const out = [...pages];
    asked.forEach(({ index }, i) => {
      const page = out[index];
      if (page.kind === 'popular') {
        out[index] = { ...page, count: counts[i] ?? null, total: everyJob ?? null };
      }
    });
    return out;
  } catch {
    return pages;
  }
}
