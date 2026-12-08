import { JobOrigin, type Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { searchProfileFor, sourcePolicyOf, type SearchSurface } from './search-profile';

/**
 * The database-side twin of the search document's `surfaces` (task 1.9):
 * for the pages that list jobs straight from Postgres (related jobs, company
 * pages, landing counts, feeds), a filter that keeps native jobs and the
 * external jobs whose source allows that surface. Cached for a minute.
 */

let cache: {
  at: number;
  bySurface: Map<SearchSurface, string[]>;
  /** Source key → the most of page 1 its jobs may take (%), where set */
  shareCaps: Map<string, number>;
  /** Source key → the logo its licence requires on every advert, where set */
  logos: Map<string, SourceLogo>;
} | null = null;

/** A licence-required source logo ("Jobs by Adzuna", at least 116×23 px, linked). */
export interface SourceLogo {
  logoUrl: string;
  linkUrl: string | null;
  rel: string;
  minLogoPx: [number, number] | null;
  sourceName: string;
}

async function loadSources(): Promise<NonNullable<typeof cache>> {
  if (cache && Date.now() - cache.at < 60_000) return cache;
  const sources = await prisma.jobSource.findMany({
    select: {
      id: true,
      key: true,
      displayName: true,
      category: true,
      legalBasis: true,
      policy: true,
      route: { select: { defaults: true } },
    },
  });
  const bySurface = new Map<SearchSurface, string[]>();
  const shareCaps = new Map<string, number>();
  const logos = new Map<string, SourceLogo>();
  for (const source of sources) {
    // The same rules as the search document (consent per board aside).
    const profile = searchProfileFor({ origin: JobOrigin.EXTERNAL, source });
    for (const surface of profile.surfaces) {
      bySurface.set(surface, [...(bySurface.get(surface) ?? []), source.id]);
    }
    const policy = sourcePolicyOf({ origin: JobOrigin.EXTERNAL, source });
    const share = policy?.ranking.maxShareTop10;
    if (typeof share === 'number') shareCaps.set(source.key, share);
    if (policy?.attribution.logoUrl) {
      logos.set(source.key, {
        logoUrl: policy.attribution.logoUrl,
        linkUrl: policy.attribution.linkUrl ?? null,
        rel: policy.attribution.rel,
        minLogoPx: policy.attribution.minLogoPx ?? null,
        sourceName: source.displayName ?? source.key,
      });
    }
  }
  cache = { at: Date.now(), bySurface, shareCaps, logos };
  return cache;
}

async function sourcesBySurface(): Promise<Map<SearchSurface, string[]>> {
  return (await loadSources()).bySurface;
}

/** The logos sources' licences require on job cards, by source key. */
export async function sourceLogos(): Promise<Map<string, SourceLogo>> {
  return (await loadSources()).logos;
}

/** Each source's cap on its jobs' share of a search's first ten results (%), where set. */
export async function sourceShareCaps(): Promise<Map<string, number>> {
  return (await loadSources()).shareCaps;
}

/** Native jobs, and external jobs whose source allows `surface`. */
export async function jobSurfaceWhere(surface: SearchSurface): Promise<Prisma.JobPostWhereInput> {
  const ids = (await sourcesBySurface()).get(surface) ?? [];
  return {
    OR: [
      { origin: JobOrigin.NATIVE },
      ...(ids.length ? [{ origin: JobOrigin.EXTERNAL, sourceId: { in: ids } }] : []),
    ],
  };
}

/**
 * The SEO modes search engines may index: INDEXABLE_JOB_WHERE's, and the agent
 * search's job filter (services/public-jobs.service.ts `indexableOnly`).
 */
export const INDEXABLE_SEO_MODES = ['INDEX_MARKUP', 'INDEX_NO_MARKUP'] as const;

/** Jobs search engines may index: native ones, and external jobs whose SEO mode allows it. */
export const INDEXABLE_JOB_WHERE: Prisma.JobPostWhereInput = {
  seoMode: { in: [...INDEXABLE_SEO_MODES] },
};
