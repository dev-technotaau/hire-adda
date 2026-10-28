import { CompanyClaimStatus, CompanyMatchStatus, CompanyOrigin, Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { normaliseCompanyName } from '../pipeline/dedupe-keys';
import { notifyAdmins } from '../notify/admin';
import { workItem } from '../../services/staff-work-items';
import { companyDomainOf } from './resolve';

/**
 * Registration meets an unclaimed company (free-routes §3.18, task 1.16)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * When an employer saves its company profile, a company the external jobs
 * engine created (UNCLAIMED, no owner) with the same registrable domain or
 * normalised name is flagged to the super-admin, who can merge it into the
 * employer's own profile from the Companies page. Nothing is claimed here:
 * claims are a future scope (D27). The registered company's domain is kept
 * current so the engine's resolution recognises it.
 */

export async function flagRegistrationMatch(args: {
  userId: string;
  companyId: string;
  companyName: string | null;
  website: string | null;
}): Promise<number> {
  try {
    const domain = companyDomainOf(args.website);
    if (domain) {
      await prisma.companyProfile.updateMany({
        where: {
          id: args.companyId,
          OR: [{ primaryDomain: null }, { primaryDomain: { not: domain } }],
        },
        data: { primaryDomain: domain },
      });
    }
    const name =
      args.companyName && args.companyName !== 'My Company'
        ? normaliseCompanyName(args.companyName)
        : '';
    if (!domain && !name) return 0;

    const or: Prisma.CompanyProfileWhereInput[] = [];
    if (domain) {
      or.push({ primaryDomain: domain }, { aliases: { some: { kind: 'DOMAIN', value: domain } } });
    }
    if (name) {
      or.push(
        { aliases: { some: { kind: 'NAME', value: name } } },
        { companyName: { equals: args.companyName!, mode: 'insensitive' } }
      );
    }
    const matches = await prisma.companyProfile.findMany({
      where: {
        origin: CompanyOrigin.EXTERNAL,
        claimStatus: CompanyClaimStatus.UNCLAIMED,
        userId: null,
        mergedIntoId: null,
        id: { not: args.companyId },
        OR: or,
      },
      select: { id: true, companyName: true, primaryDomain: true },
      take: 10,
    });
    let created = 0;
    for (const m of matches) {
      const byDomain = Boolean(domain && m.primaryDomain === domain);
      try {
        const match = await prisma.companyRegistrationMatch.create({
          data: {
            companyId: args.companyId,
            unclaimedCompanyId: m.id,
            userId: args.userId,
            matchedBy: byDomain ? 'DOMAIN' : 'NAME',
            matchedValue: byDomain ? domain! : (args.companyName ?? m.companyName),
            status: CompanyMatchStatus.OPEN,
          },
        });
        created++;
        await notifyAdmins({
          kind: 'COMPANY_MATCH',
          title: `A new employer matches ${m.companyName}`,
          message: `${args.companyName ?? 'An employer'} registered with the same ${byDomain ? 'domain' : 'name'} as an unclaimed company profile. Merge it from Companies.`,
          link: '/super-admin/external-jobs/companies?tab=matches',
          metadata: {
            unclaimedCompanyId: m.id,
            companyId: args.companyId,
            ...workItem('company-match', match.id),
          },
        });
      } catch (err) {
        // Already flagged for this employer: keep its company id current.
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          await prisma.companyRegistrationMatch.updateMany({
            where: {
              userId: args.userId,
              unclaimedCompanyId: m.id,
              status: CompanyMatchStatus.OPEN,
            },
            data: { companyId: args.companyId },
          });
        } else {
          throw err;
        }
      }
    }
    return created;
  } catch (err) {
    logger.warn('Registration match check failed', {
      err: err instanceof Error ? err.message : err,
    });
    return 0;
  }
}
