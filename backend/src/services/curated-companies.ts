import type { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { jobSurfaceWhere } from '../ingest/surface-scope';
import { companyPresetFrom, type CompanyPreset } from './curated-filters';

/**
 * Which companies a curated company page lists (its filterPreset)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * One rule for the page, its count and the homepage's stats. Most companies
 * state no type or size and few a reliable industry, so a page can also go by
 * a word in the company's name, or what it is hiring for: most of its classified
 * open jobs in an area. Worked out from one grouped read of the open jobs, held
 * for ten minutes.
 */

/** A company counts towards an area when this share of its classified open jobs is in it. */
const JOB_AREA_SHARE = 0.4;
/** And at least this many: one job says little about what a company does. */
const JOB_AREA_MIN_JOBS = 2;
const FACTS_TTL_MS = 10 * 60_000;
/** The "Featured" page's length: the same ranking as the homepage's featured companies. */
const FEATURED_LIMIT = 30;

export interface CompanyFacts {
  id: string;
  companyName: string;
  industry: string | null;
  city: string | null;
  locations: string[];
  companyType: string | null;
  isVerified: boolean;
  openJobs: number;
  /** Open jobs by functional area */
  areas: Record<string, number>;
  /** When its newest open job was posted (ms), or null with none open */
  latestPostedAt: number | null;
}

/** Whether a company fits a preset. Pure: `companyFacts` gives it what it reads. */
export function companyMatches(
  preset: CompanyPreset,
  company: CompanyFacts,
  now = Date.now()
): boolean {
  if (preset.companyType && company.companyType !== preset.companyType) return false;
  if (preset.isVerified && !company.isVerified) return false;
  if (preset.hasOpenJobs && company.openJobs === 0) return false;
  if (preset.minOpenJobs && company.openJobs < preset.minOpenJobs) return false;
  if (preset.postedWithinDays) {
    const since = now - preset.postedWithinDays * 86_400_000;
    if (company.latestPostedAt === null || company.latestPostedAt < since) return false;
  }
  if (preset.industries || preset.names || preset.jobAreas) {
    const industry = company.industry?.toLowerCase() ?? '';
    const name = company.companyName.toLowerCase();
    const byIndustry = preset.industries?.some((word) => industry.includes(word)) ?? false;
    const byName = preset.names?.some((word) => name.includes(word)) ?? false;
    if (!byIndustry && !byName && !hiresMostlyIn(preset.jobAreas ?? [], company)) return false;
  }
  return true;
}

function hiresMostlyIn(areas: string[], company: CompanyFacts): boolean {
  if (areas.length === 0) return false;
  const classified = Object.values(company.areas).reduce((sum, n) => sum + n, 0);
  const inAreas = areas.reduce((sum, area) => sum + (company.areas[area] ?? 0), 0);
  return inAreas >= JOB_AREA_MIN_JOBS && inAreas / classified >= JOB_AREA_SHARE;
}

/** The companies the directory lists: unclaimed ones until they opt out (§3.18). */
export const LISTED_COMPANY_WHERE = {
  publicSearchable: true,
  mergedIntoId: null,
  slug: { not: null },
  OR: [{ claimStatus: { not: 'UNCLAIMED' } }, { seoIndexable: true }],
} satisfies Prisma.CompanyProfileWhereInput;

/** One read for both counts, so a company's total always equals the sum of its parts. */
async function readCompanyFacts(): Promise<CompanyFacts[]> {
  const [companies, jobs] = await Promise.all([
    prisma.companyProfile.findMany({
      where: LISTED_COMPANY_WHERE,
      select: {
        id: true,
        companyName: true,
        industry: true,
        city: true,
        locations: true,
        companyType: true,
        isVerified: true,
      },
    }),
    prisma.jobPost.groupBy({
      by: ['companyId', 'functionalArea'],
      where: {
        status: 'OPEN',
        publicSearchable: true,
        // Confidential postings never count toward a company: that would show who they hide.
        isConfidential: false,
        AND: [await jobSurfaceWhere('companyPages')],
      },
      _count: { _all: true },
      _max: { sourcePostedAt: true, publishedAt: true },
    }),
  ]);

  const facts = new Map<string, CompanyFacts>(
    companies.map((c) => [c.id, { ...c, openJobs: 0, areas: {}, latestPostedAt: null }])
  );
  for (const group of jobs) {
    const company = facts.get(group.companyId);
    if (!company) continue;
    company.openJobs += group._count._all;
    if (group.functionalArea) company.areas[group.functionalArea] = group._count._all;
    const posted = (group._max.sourcePostedAt ?? group._max.publishedAt)?.getTime() ?? null;
    if (posted !== null && (company.latestPostedAt === null || posted > company.latestPostedAt)) {
      company.latestPostedAt = posted;
    }
  }
  return [...facts.values()];
}

let held: { at: number; rows: CompanyFacts[] } | null = null;
let reading: Promise<CompanyFacts[]> | null = null;

/** The listed companies and what they are hiring for. Not per-visitor, so safe to share. */
export async function companyFacts(): Promise<CompanyFacts[]> {
  if (held && Date.now() - held.at < FACTS_TTL_MS) return held.rows;
  reading ??= readCompanyFacts()
    .then((rows) => {
      held = { at: Date.now(), rows };
      return rows;
    })
    .finally(() => {
      reading = null;
    });
  return reading;
}

/** Ids of the listed companies a preset matches, most open jobs first; empty when it matches none. */
export async function companyIdsForPreset(filterPreset: unknown): Promise<string[]> {
  const preset = companyPresetFrom(filterPreset);
  if (!preset) return [];
  const rows = await companyFacts();
  const now = Date.now();
  const matched = rows.filter((company) => companyMatches(preset, company, now));
  if (preset.featured) {
    const { listFeaturedCompanies } = await import('./public-stats.service');
    const allowed = new Set(matched.map((c) => c.id));
    return (await listFeaturedCompanies(FEATURED_LIMIT))
      .map((c) => c.id)
      .filter((id) => allowed.has(id));
  }
  return matched
    .sort((a, b) => b.openJobs - a.openJobs || a.companyName.localeCompare(b.companyName))
    .map((c) => c.id);
}

/** Open-job counts for the cards of a curated company page. */
export async function openJobCounts(ids: string[]): Promise<Map<string, number>> {
  const wanted = new Set(ids);
  const counts = new Map<string, number>();
  for (const company of await companyFacts()) {
    if (wanted.has(company.id)) counts.set(company.id, company.openJobs);
  }
  return counts;
}

/** Companies with at least this many open jobs: the "Top Companies Hiring" job page. */
export async function companyIdsWithOpenJobs(atLeast: number): Promise<string[]> {
  return (await companyFacts()).filter((c) => c.openJobs >= atLeast).map((c) => c.id);
}
