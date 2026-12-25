/** Whose Analytics page it is: the company, its people and what the viewer may see. */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import type { TeamPermission } from '../../config/team-permissions';
import type { EmployerContext } from '../../services/employer-context.service';

export interface EmployerReportContext {
  companyId: string;
  /** The company page's address; null while it has none */
  slug: string | null;
  verified: boolean;
  /** The company's billing account */
  ownerUserId: string;
  actorUserId: string;
  /** Everyone who works or worked in the company: their own visits aren't visits */
  ownPeople: string[];
  /** The viewer may do or see this (a team member: by their role) */
  may: (permission: TeamPermission) => boolean;
}

export async function employerReportContext(ctx: EmployerContext): Promise<EmployerReportContext> {
  const seats = await prisma.$queryRaw<Array<{ userId: string }>>`
    SELECT DISTINCT m."userId" FROM "EmployerTeamMember" m
    WHERE m."companyId" = ${ctx.companyId} AND m."userId" IS NOT NULL`;
  const permissions = new Set(ctx.permissions);
  return {
    companyId: ctx.companyId,
    slug: ctx.companySlug,
    verified: ctx.companyVerified,
    ownerUserId: ctx.ownerUserId,
    actorUserId: ctx.actorUserId,
    ownPeople: [...new Set([ctx.ownerUserId, ...seats.map((s) => s.userId)])],
    may: (permission) => ctx.status === 'ACTIVE' && permissions.has(permission),
  };
}

/** The company's applications, as `a` with their job `j` */
export const COMPANYS = Prisma.sql`"JobApplication" a JOIN "JobPost" j ON j."id" = a."jobId"`;
export const ofCompany = (c: EmployerReportContext) => Prisma.sql`j."companyId" = ${c.companyId}`;

/** Anyone who works in the company, over a column of user ids */
export const byOurPeople = (column: Prisma.Sql, c: EmployerReportContext) =>
  Prisma.sql`${column} IN (${Prisma.join(c.ownPeople)})`;
