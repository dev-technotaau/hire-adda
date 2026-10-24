import { getDomain } from 'tldts';
import { CompanyClaimStatus, CompanyOrigin, Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { buildCompanySlug } from '../../lib/slugs';
import { normaliseCompanyName } from '../pipeline/dedupe-keys';

/**
 * Which company an external job belongs to (free-routes §3.18, master §7.4)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * In order: the board or company reference already mapped (CompanyAlias
 * SOURCE_REF); the employer's registrable domain (from its careers or
 * website URL, never the ATS host); an exact match on the normalised name.
 * A near match goes to the Review page instead of creating a second company.
 * Nothing at all: an unclaimed profile is created when the record is
 * published. A merged profile resolves to the company it was merged into.
 */

export type CompanyResolution =
  | {
      kind: 'existing';
      companyId: string;
      claimStatus: CompanyClaimStatus;
      /**
       * A registered employer's own company: its external jobs are sales
       * leads, suppressed unless it consented. A company claimed from a
       * profile the engine created (company claims) is not: it keeps the
       * listings it had.
       */
      owned: boolean;
      matchedBy: 'SOURCE_REF' | 'DOMAIN' | 'NAME';
    }
  | { kind: 'create' }
  | {
      kind: 'review';
      candidates: Array<{ id: string; name: string; slug: string | null; score: number }>;
    };

export interface CompanyHints {
  sourceKey: string;
  boardKey?: string | null;
  name: string;
  domain?: string | null;
}

export const sourceRefValue = (sourceKey: string, boardKey: string) =>
  `${sourceKey}:${boardKey}`.toLowerCase();

interface CompanyRow {
  id: string;
  userId: string | null;
  origin: CompanyOrigin;
  claimStatus: CompanyClaimStatus;
  mergedIntoId: string | null;
  companyName: string;
  slug: string | null;
}

const COMPANY_SELECT = {
  id: true,
  userId: true,
  origin: true,
  claimStatus: true,
  mergedIntoId: true,
  companyName: true,
  slug: true,
} satisfies Prisma.CompanyProfileSelect;

/** Follow merge pointers to the surviving company. */
async function followMerge(company: CompanyRow | null): Promise<CompanyRow | null> {
  let current = company;
  for (let hops = 0; current?.mergedIntoId && hops < 5; hops++) {
    current = await prisma.companyProfile.findUnique({
      where: { id: current.mergedIntoId },
      select: COMPANY_SELECT,
    });
  }
  return current;
}

/**
 * Whether a company is a registered employer's own (its external jobs are
 * sales leads): it has an owner and it wasn't claimed from a profile the
 * engine created. A claimed profile is the same employer page, now verified,
 * and keeps its listings.
 */
export function ownsAsRegisteredEmployer(company: {
  userId: string | null;
  origin: CompanyOrigin;
}): boolean {
  return Boolean(company.userId) && company.origin !== CompanyOrigin.EXTERNAL;
}

function existing(row: CompanyRow, matchedBy: 'SOURCE_REF' | 'DOMAIN' | 'NAME'): CompanyResolution {
  return {
    kind: 'existing',
    companyId: row.id,
    claimStatus: row.claimStatus,
    owned: ownsAsRegisteredEmployer(row),
    matchedBy,
  };
}

/** Similarity of two normalised names (0–1): token overlap, with edit distance for one-token names. */
export function nameSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const ta = new Set(a.split(' '));
  const tb = new Set(b.split(' '));
  const inter = [...ta].filter((t) => tb.has(t)).length;
  const jaccard = inter / (ta.size + tb.size - inter);
  const lev = 1 - levenshtein(a, b) / Math.max(a.length, b.length);
  return Math.max(jaccard, lev);
}

function levenshtein(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 10) return Math.max(a.length, b.length);
  const prev = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = temp;
    }
  }
  return prev[b.length];
}

/** Resolve a job's company. Never creates anything. */
export async function resolveCompany(hints: CompanyHints): Promise<CompanyResolution> {
  // 1. The board is already mapped to a company.
  if (hints.boardKey) {
    const alias = await prisma.companyAlias.findUnique({
      where: {
        kind_value: { kind: 'SOURCE_REF', value: sourceRefValue(hints.sourceKey, hints.boardKey) },
      },
      select: { company: { select: COMPANY_SELECT } },
    });
    const row = await followMerge(alias?.company ?? null);
    if (row) return existing(row, 'SOURCE_REF');
  }

  // 2. The employer's own domain.
  const domain = hints.domain ? (getDomain(hints.domain) ?? hints.domain).toLowerCase() : null;
  if (domain) {
    const alias = await prisma.companyAlias.findUnique({
      where: { kind_value: { kind: 'DOMAIN', value: domain } },
      select: { company: { select: COMPANY_SELECT } },
    });
    let row = await followMerge(alias?.company ?? null);
    if (!row) {
      // Registered employers first: an owned company with this domain wins.
      const byDomain = await prisma.companyProfile.findMany({
        where: { primaryDomain: domain, mergedIntoId: null },
        select: COMPANY_SELECT,
        orderBy: [{ claimStatus: 'asc' }, { createdAt: 'asc' }],
        take: 5,
      });
      row = byDomain.find((c) => c.userId) ?? byDomain[0] ?? null;
    }
    if (row) return existing(row, 'DOMAIN');
  }

  // 3. The exact normalised name.
  const key = normaliseCompanyName(hints.name);
  if (key) {
    const alias = await prisma.companyAlias.findUnique({
      where: { kind_value: { kind: 'NAME', value: key } },
      select: { company: { select: COMPANY_SELECT } },
    });
    const aliased = await followMerge(alias?.company ?? null);
    if (aliased) return existing(aliased, 'NAME');

    const firstToken = key.split(' ').find((t) => t.length >= 3) ?? key.split(' ')[0];
    const candidates = await prisma.companyProfile.findMany({
      where: {
        mergedIntoId: null,
        companyName: { contains: firstToken, mode: 'insensitive' },
      },
      select: COMPANY_SELECT,
      take: 50,
    });
    const exact = candidates.filter((c) => normaliseCompanyName(c.companyName) === key);
    const winner = exact.find((c) => c.userId) ?? exact[0];
    if (winner) return existing(winner, 'NAME');

    // 4. A near match: a person decides.
    const near = candidates
      .map((c) => ({
        id: c.id,
        name: c.companyName,
        slug: c.slug,
        score: nameSimilarity(key, normaliseCompanyName(c.companyName)),
      }))
      .filter((c) => c.score >= 0.85)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);
    // A dismissed pair ("different company") is remembered as its own NAME alias.
    if (near.length > 0) return { kind: 'review', candidates: near };
  }
  return { kind: 'create' };
}

export interface NewCompanyInput {
  name: string;
  domain?: string | null;
  website?: string | null;
  logo?: string | null;
  industry?: string | null;
  companySize?: string | null;
  headquarters?: string | null;
  city?: string | null;
  state?: string | null;
  sourceKey: string;
  boardKey?: string | null;
}

/**
 * Create an unclaimed company (origin EXTERNAL, no owner) with its aliases.
 * Two runs creating the same company meet on the alias's unique key; the
 * loser re-resolves and uses the winner's.
 */
export async function createUnclaimedCompany(input: NewCompanyInput): Promise<string> {
  const domain = input.domain ? (getDomain(input.domain) ?? input.domain).toLowerCase() : null;
  const nameKey = normaliseCompanyName(input.name);
  const slug = await buildCompanySlug(input.name, {
    isTaken: async (candidate) =>
      Boolean(
        await prisma.companyProfile.findFirst({ where: { slug: candidate }, select: { id: true } })
      ),
  });
  try {
    return await prisma.$transaction(async (tx) => {
      const company = await tx.companyProfile.create({
        data: {
          userId: null,
          origin: CompanyOrigin.EXTERNAL,
          claimStatus: CompanyClaimStatus.UNCLAIMED,
          // Listed like any company until the employer opts out (owner decision, 23 Oct 2026).
          seoIndexable: true,
          primaryDomain: domain,
          companyName: input.name.slice(0, 200),
          slug,
          website: input.website ?? (domain ? `https://${domain}` : null),
          logo: input.logo ?? null,
          industry: input.industry ?? null,
          companySize: input.companySize ?? null,
          headquarters: input.headquarters ?? null,
          city: input.city ?? null,
          state: input.state ?? null,
          locations: input.city ? [input.city] : [],
        },
        select: { id: true },
      });
      const aliases: Prisma.CompanyAliasCreateManyInput[] = [];
      if (nameKey) {
        aliases.push({ companyId: company.id, kind: 'NAME', value: nameKey, mappedBy: 'AUTO' });
      }
      if (domain) {
        aliases.push({ companyId: company.id, kind: 'DOMAIN', value: domain, mappedBy: 'AUTO' });
      }
      if (input.boardKey) {
        aliases.push({
          companyId: company.id,
          kind: 'SOURCE_REF',
          value: sourceRefValue(input.sourceKey, input.boardKey),
          mappedBy: 'AUTO',
        });
      }
      if (aliases.length) await tx.companyAlias.createMany({ data: aliases });
      return company.id;
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      const again = await resolveCompany({
        sourceKey: input.sourceKey,
        boardKey: input.boardKey,
        name: input.name,
        domain,
      });
      if (again.kind === 'existing') return again.companyId;
    }
    throw err;
  }
}

/** Hosts that say nothing about who a company is: social profiles and site builders. */
const GENERIC_DOMAIN =
  /^(linkedin|facebook|google|naukri|indeed|instagram|twitter|x|youtube|wordpress|blogspot|wixsite|github|medium|notion|carrd|webflow)\./;

/** A company's own registrable domain from its website, or null for a generic host. */
export function companyDomainOf(website: string | null | undefined): string | null {
  if (!website) return null;
  const domain = getDomain(/^https?:\/\//i.test(website) ? website : `https://${website}`);
  if (!domain || GENERIC_DOMAIN.test(domain)) return null;
  return domain.toLowerCase();
}

/** Record that a board, domain or name belongs to a company (idempotent). */
export async function addCompanyAlias(
  companyId: string,
  kind: 'NAME' | 'DOMAIN' | 'SOURCE_REF',
  value: string,
  mappedBy: string
): Promise<void> {
  const normalised =
    kind === 'NAME'
      ? normaliseCompanyName(value)
      : kind === 'DOMAIN'
        ? (getDomain(value) ?? value).toLowerCase()
        : value.toLowerCase();
  if (!normalised) return;
  await prisma.companyAlias
    .upsert({
      where: { kind_value: { kind, value: normalised } },
      create: { companyId, kind, value: normalised, mappedBy },
      update: { companyId, mappedBy },
    })
    .catch((err) =>
      logger.warn('Company alias write failed', { err: err instanceof Error ? err.message : err })
    );
}

/**
 * Registered employers' companies carry no `primaryDomain` until something
 * sets it; fill it from their website so domain matching finds them. Runs in
 * batches at the ingest worker's start; idempotent.
 */
export async function backfillPrimaryDomains(limit = 5000): Promise<number> {
  const rows = await prisma.companyProfile.findMany({
    where: { primaryDomain: null, website: { not: null } },
    select: { id: true, website: true },
    take: limit,
  });
  let updated = 0;
  for (const row of rows) {
    const domain = companyDomainOf(row.website);
    if (!domain) continue;
    await prisma.companyProfile
      .update({ where: { id: row.id }, data: { primaryDomain: domain } })
      .then(() => updated++)
      .catch(() => {});
  }
  return updated;
}
