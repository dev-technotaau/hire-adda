import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/error';
import { companyHasIntegrations } from './plan';
import { cvLink, readCvToken } from './links';
import {
  APPLICATION_SELECT,
  JOB_SELECT,
  serializeApplications,
  serializeJob,
  type ViewerScope,
} from './payloads';
import { usableScopes, type ApiKeyContext } from './api-keys';

/**
 * The read-only integrations API (/api/v1/integrations, 11 Nov 2026): a
 * company's jobs and applications, as its dashboard shows them, in the shape
 * webhook messages use. Lists page with a cursor, newest change first, and
 * take `updatedSince` so an integration can fetch only what changed.
 */

/** The statuses a list may filter by (its OpenAPI description, webhooks/openapi.ts, reads these) */
export const JOB_STATUSES = [
  'DRAFT',
  'PENDING_REVIEW',
  'OPEN',
  'PAUSED',
  'CLOSED',
  'EXPIRED',
] as const;

export const APPLICATION_STATUSES = [
  'APPLIED',
  'VIEWED',
  'SHORTLISTED',
  'SELECTED',
  'REJECTED',
  'OFFERED',
  'HIRED',
  'WITHDRAWN',
] as const;

/** A list's page: this many rows unless `limit` asks for another number, up to the most */
export const LIST_LIMIT_DEFAULT = 25;
export const LIST_LIMIT_MAX = 100;

const csv = <T extends string>(allowed: readonly T[]) =>
  z
    .string()
    .max(500)
    .transform((v) =>
      v
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean)
    )
    .pipe(z.array(z.enum(allowed as unknown as [T, ...T[]])));

export const listJobsQuery = z.object({
  status: csv(JOB_STATUSES).optional(),
  updatedSince: z.coerce.date().optional(),
  limit: z.coerce.number().int().min(1).max(LIST_LIMIT_MAX).optional(),
  cursor: z.string().max(200).optional(),
});

export const listApplicationsQuery = z.object({
  jobId: z.string().max(64).optional(),
  status: csv(APPLICATION_STATUSES).optional(),
  updatedSince: z.coerce.date().optional(),
  limit: z.coerce.number().int().min(1).max(LIST_LIMIT_MAX).optional(),
  cursor: z.string().max(200).optional(),
});

/** The cursor: the last row's updatedAt and id (newest first). */
function encodeCursor(row: { updatedAt: Date; id: string }): string {
  return Buffer.from(JSON.stringify({ u: row.updatedAt.toISOString(), i: row.id })).toString(
    'base64url'
  );
}

function cursorWhere(cursor: string | undefined): { updatedAt: Date; id: string } | null {
  if (!cursor) return null;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as {
      u?: string;
      i?: string;
    };
    const u = parsed.u ? new Date(parsed.u) : null;
    if (!u || Number.isNaN(u.getTime()) || typeof parsed.i !== 'string') throw new Error('bad');
    return { updatedAt: u, id: parsed.i };
  } catch {
    throw new AppError(
      'The cursor is not valid: use nextCursor from the last answer',
      400,
      'VALIDATION_ERROR'
    );
  }
}

function afterCursor(c: { updatedAt: Date; id: string } | null) {
  return c
    ? { OR: [{ updatedAt: { lt: c.updatedAt } }, { updatedAt: c.updatedAt, id: { lt: c.id } }] }
    : {};
}

const scopeOf = (ctx: ApiKeyContext): ViewerScope => ({
  companyId: ctx.companyId,
  ownerUserId: ctx.ownerUserId,
});

export async function apiMe(ctx: ApiKeyContext) {
  const company = await prisma.companyProfile.findUnique({
    where: { id: ctx.companyId },
    select: { id: true, companyName: true, slug: true, isVerified: true },
  });
  return {
    company: company
      ? {
          id: company.id,
          name: company.companyName,
          slug: company.slug,
          isVerified: company.isVerified,
        }
      : null,
    key: {
      name: ctx.name,
      prefix: ctx.prefix,
      scopes: ctx.scopes,
      // The scopes it can use now: those the role of the person who made it covers
      usableScopes: usableScopes(ctx),
      createdAt: ctx.createdAt,
      expiresAt: ctx.expiresAt,
    },
  };
}

export async function apiListJobs(ctx: ApiKeyContext, q: z.infer<typeof listJobsQuery>) {
  const limit = q.limit ?? LIST_LIMIT_DEFAULT;
  const where: Prisma.JobPostWhereInput = {
    companyId: ctx.companyId,
    ...(q.status?.length ? { status: { in: q.status } } : {}),
    ...(q.updatedSince ? { updatedAt: { gte: q.updatedSince } } : {}),
    AND: [afterCursor(cursorWhere(q.cursor))],
  };
  const rows = await prisma.jobPost.findMany({
    where,
    select: JOB_SELECT,
    orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
  });
  const page = rows.slice(0, limit);
  return {
    data: page.map(serializeJob),
    nextCursor: rows.length > limit ? encodeCursor(page[page.length - 1]) : null,
  };
}

export async function apiGetJob(ctx: ApiKeyContext, id: string) {
  const job = await prisma.jobPost.findFirst({
    where: { id, companyId: ctx.companyId },
    select: JOB_SELECT,
  });
  if (!job) throw new AppError('Job not found', 404, 'NOT_FOUND');
  return serializeJob(job);
}

export async function apiListApplications(
  ctx: ApiKeyContext,
  q: z.infer<typeof listApplicationsQuery>
) {
  const limit = q.limit ?? LIST_LIMIT_DEFAULT;
  const where: Prisma.JobApplicationWhereInput = {
    job: { companyId: ctx.companyId },
    ...(q.jobId ? { jobId: q.jobId } : {}),
    ...(q.status?.length ? { status: { in: q.status } } : {}),
    ...(q.updatedSince ? { updatedAt: { gte: q.updatedSince } } : {}),
    AND: [afterCursor(cursorWhere(q.cursor))],
  };
  const rows = await prisma.jobApplication.findMany({
    where,
    select: APPLICATION_SELECT,
    orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
  });
  const page = rows.slice(0, limit);
  return {
    data: await serializeApplications(page, scopeOf(ctx)),
    nextCursor: rows.length > limit ? encodeCursor(page[page.length - 1]) : null,
  };
}

export async function apiGetApplication(ctx: ApiKeyContext, id: string) {
  const row = await prisma.jobApplication.findFirst({
    where: { id, job: { companyId: ctx.companyId } },
    select: APPLICATION_SELECT,
  });
  if (!row) throw new AppError('Application not found', 404, 'NOT_FOUND');
  const [out] = await serializeApplications([row], scopeOf(ctx));
  return out;
}

/**
 * An application's CV, when the company may see it now: the candidate open
 * to it and their contact visible (the CV holds the same details).
 */
async function cvSourceFor(scope: ViewerScope, applicationId: string) {
  const app = await prisma.jobApplication.findFirst({
    where: { id: applicationId, job: { companyId: scope.companyId } },
    select: {
      candidate: {
        select: {
          userId: true,
          resumeOriginalName: true,
          user: { select: { firstName: true, lastName: true } },
        },
      },
    },
  });
  if (!app) throw new AppError('Application not found', 404, 'NOT_FOUND');
  const [{ candidatesOpenTo }, { canViewContact }] = await Promise.all([
    import('../candidate-visibility'),
    import('../cv-unlock.service'),
  ]);
  const open = await candidatesOpenTo(scope.ownerUserId, [app.candidate.userId]);
  if (!open.has(app.candidate.userId)) {
    throw new AppError('This candidate is no longer available to your company', 404, 'NOT_FOUND');
  }
  if (!(await canViewContact(scope.ownerUserId, app.candidate.userId))) {
    throw new AppError('Unlock this candidate to download their CV', 403, 'CV_LOCKED');
  }
  // An anonymous candidate's CV names them: only once the company can see them
  const { assertIdentityOpen } = await import('../anonymous-profile.service');
  await assertIdentityOpen(scope.ownerUserId, app.candidate.userId);
  // The same one the dashboard gives for this application (sent-resume.ts)
  const { resumeForEmployer } = await import('../sent-resume');
  const resume = await resumeForEmployer({
    employerUserId: scope.ownerUserId,
    candidateUserId: app.candidate.userId,
    applicationId,
  }).catch((err: unknown) => {
    if (err instanceof AppError && err.statusCode === 404) {
      throw new AppError('This application has no CV', 404, 'NO_CV');
    }
    throw err;
  });
  return {
    url: resume.url,
    // Whose application it came with: another of theirs, when this one had none
    applicationId: resume.applicationId ?? applicationId,
    candidateUserId: app.candidate.userId,
    candidateName:
      [app.candidate.user.firstName, app.candidate.user.lastName].filter(Boolean).join(' ') ||
      'Candidate',
    // The profile keeps the name of its own resume only
    originalName: resume.isCurrent ? app.candidate.resumeOriginalName : null,
  };
}

/**
 * GET /applications/:id/cv: a download link valid 5 minutes. It leads to our
 * API, which sends the CV with the company's footer on it (cv-trace.service).
 */
export async function apiApplicationCv(ctx: ApiKeyContext, applicationId: string) {
  const scope = scopeOf(ctx);
  await cvSourceFor(scope, applicationId);
  return cvLink(applicationId, scope.companyId, new Date(), { ttlSeconds: 300, source: 'api' });
}

/**
 * The CV behind a link (a webhook message's, or the API's 5-minute one), if
 * the company may still see it: stamped with the company's footer and
 * recorded under its reference (cv-trace.service). 404 for a link that isn't
 * ours, 410 for one that expired.
 */
export async function cvLinkFile(token: string) {
  const read = readCvToken(token);
  if (read === 'expired') {
    throw new AppError(
      'This CV link has expired. Fetch the application again through the API, or open it in your dashboard.',
      410,
      'LINK_EXPIRED'
    );
  }
  if (!read) throw new AppError('Link not found', 404, 'NOT_FOUND');
  const company = await prisma.companyProfile.findUnique({
    where: { id: read.companyId },
    select: { id: true, userId: true, integrityStatus: true, companyName: true },
  });
  if (!company?.userId || company.integrityStatus === 'RESTRICTED') {
    throw new AppError('Link not found', 404, 'NOT_FOUND');
  }
  if (!(await companyHasIntegrations(company.id))) {
    throw new AppError(
      "The company's plan doesn't include webhooks and API keys any more, so this CV link no longer works.",
      402,
      'PLAN_REQUIRED'
    );
  }
  const source = await cvSourceFor(
    { companyId: company.id, ownerUserId: company.userId },
    read.applicationId
  );
  const { handOutCv } = await import('../cv-trace.service');
  return handOutCv({
    url: source.url,
    company: { id: company.id, name: company.companyName },
    // A link has no person behind it: the company's owner stands for it
    userId: company.userId,
    candidateUserId: source.candidateUserId,
    candidateName: source.candidateName,
    originalName: source.originalName,
    applicationId: source.applicationId,
    channel: read.source,
  });
}
