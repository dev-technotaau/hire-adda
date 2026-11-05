import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { detectJobBoard } from './ats-fingerprints';
import { normaliseSeedWebsite } from './seed-website';

/**
 * Companies on Hire Adda as discovery seeds (owner decision, 5 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every company profile with a website (employers who signed up, and the
 * companies external jobs created) is a seed once (origin 'company', scope
 * INDIA): the daily `discovery-company-seeds` housekeeping adds the ones whose
 * domain no seed has yet, and the hourly fingerprinting then looks for their
 * boards and careers sites like any other's. A job board's website, or our
 * own, is never a seed.
 */

const OWN_DOMAINS = new Set(['hireadda.in']);

export interface CompanySeedRow {
  name: string;
  website: string;
  domain: string;
}

/** The seeds to add for these companies, given the domains seeds already have. No database. */
export function planCompanySeeds(
  companies: Array<{ companyName: string; website: string | null }>,
  knownDomains: Set<string>
): CompanySeedRow[] {
  const seen = new Set(knownDomains);
  const rows: CompanySeedRow[] = [];
  for (const company of companies) {
    const name = company.companyName.trim();
    if (name.length < 2 || name.length > 200 || !company.website?.trim()) continue;
    const { website, domain } = normaliseSeedWebsite(company.website.trim());
    if (!website || !domain || seen.has(domain) || OWN_DOMAINS.has(domain)) continue;
    if (detectJobBoard(website)) continue;
    seen.add(domain);
    rows.push({ name, website, domain });
  }
  return rows;
}

/** Add a seed for every company profile whose website's domain no seed has. */
export async function seedsFromCompanies(): Promise<{ added: number }> {
  const [companies, seeds] = await Promise.all([
    prisma.companyProfile.findMany({
      where: { website: { not: null } },
      select: { companyName: true, website: true },
    }),
    prisma.ingestDiscoverySeed.findMany({
      where: { domain: { not: null } },
      select: { domain: true },
    }),
  ]);
  const rows = planCompanySeeds(
    companies,
    new Set(seeds.map((s) => s.domain).filter((d): d is string => Boolean(d)))
  );
  if (rows.length === 0) return { added: 0 };
  const { count } = await prisma.ingestDiscoverySeed.createMany({
    data: rows.map((row) => ({ ...row, scope: 'INDIA', origin: 'company' })),
    skipDuplicates: true,
  });
  if (count > 0) logger.info('Discovery: companies on Hire Adda added as seeds', { added: count });
  return { added: count };
}
