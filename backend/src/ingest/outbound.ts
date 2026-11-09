import { ExternalApplyStatus, ExternalJobState, JobOrigin, JobStatus } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { detectJobBoard } from './discovery/ats-fingerprints';
import { outboundClicksTotal } from './metrics';
import { getGlobalSettings } from './policy/global-settings';
import { loadSource, policiesFor } from './runner/context';
import { anonIdFor, hashIp, uaClass } from './privacy';
import { recordApplyLead, type ApplyLeadDetails } from './apply-leads';

/**
 * "Apply" on an external job: /go/job/{id} (free-routes §3.9, task 1.11)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every click is logged (JobOutboundClick) and the job's state checked
 * first. Open: a 302 to the employer's apply link, unaltered unless the
 * source allows parameters. Known closed: a "this job has closed" page with
 * similar jobs instead (target: every known-closed click intercepted).
 * Soft-hidden: a page that says we're checking it, with a way through.
 * Bots and link previews are never sent on (aggregator links are paid per
 * click) and never counted. Guests need no login unless a setting asks.
 * Who went through is kept as well (apply-leads.ts, 9 Nov 2026): a guest's
 * details from the apply form, a signed-in candidate's from their account.
 */

export const SURFACES = [
  'card',
  'detail',
  'alert_email',
  'digest',
  'recommendation',
  'company_page',
  'compare',
  'saved',
  'other',
] as const;
export type Surface = (typeof SURFACES)[number];

export type OutboundDecision =
  | { action: 'redirect'; url: string }
  | { action: 'closed'; job: OutboundJob }
  | { action: 'paused'; job: OutboundJob; url: string }
  | { action: 'login'; job: OutboundJob }
  | { action: 'job_page'; job: OutboundJob }
  | { action: 'prefetch' }
  | { action: 'not_found' };

interface OutboundJob {
  id: string;
  slug: string | null;
  title: string;
  companyName: string | null;
  city: string | null;
  functionalArea: string | null;
}

/** The apply URL with the source's parameters, when the licence allows changing it. */
function finalUrl(
  applyUrl: string,
  appendParams: Record<string, string> | undefined,
  immutable: boolean
): string | null {
  let url: URL;
  try {
    url = new URL(applyUrl);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (!immutable && appendParams) {
    for (const [k, v] of Object.entries(appendParams)) {
      if (!url.searchParams.has(k)) url.searchParams.set(k, v);
    }
  }
  return url.toString();
}

export async function resolveOutbound(args: {
  jobPostId: string;
  surface: string | undefined;
  userId: string | null;
  ip: string | null;
  userAgent: string | null;
  purpose: string | null;
  /** The candidate saw the "we're checking this job" page and chose to go on */
  confirm?: boolean;
  /** A guest's details from the apply form (apply-leads.ts) */
  guest?: ApplyLeadDetails | null;
}): Promise<OutboundDecision> {
  const job = await prisma.jobPost.findUnique({
    where: { id: args.jobPostId },
    select: {
      id: true,
      slug: true,
      title: true,
      status: true,
      origin: true,
      sourceId: true,
      functionalArea: true,
      location: true,
      company: { select: { companyName: true } },
      externalLink: { select: { applyUrl: true, state: true, city: true } },
    },
  });
  if (!job || job.origin !== JobOrigin.EXTERNAL || !job.externalLink) {
    return { action: 'not_found' };
  }
  const summary: OutboundJob = {
    id: job.id,
    slug: job.slug,
    title: job.title,
    companyName: job.company?.companyName ?? null,
    city: job.externalLink.city ?? null,
    functionalArea: job.functionalArea,
  };
  const surface: Surface = (SURFACES as readonly string[]).includes(args.surface ?? '')
    ? (args.surface as Surface)
    : 'other';
  const ua = uaClass(args.userAgent, args.purpose);
  const source = job.sourceId ? await loadSource(job.sourceId) : null;

  let decision: OutboundDecision;
  let outcome: string;
  const link = job.externalLink;
  const closed =
    job.status === JobStatus.CLOSED ||
    job.status === JobStatus.EXPIRED ||
    link.state === ExternalJobState.CLOSED ||
    link.state === ExternalJobState.PURGED ||
    link.state === ExternalJobState.SUPPRESSED ||
    link.state === ExternalJobState.DUPLICATE ||
    link.state === ExternalJobState.REJECTED;
  if (ua === 'prefetch') {
    decision = { action: 'prefetch' };
    outcome = 'PREFETCH';
  } else if (ua === 'bot') {
    decision = { action: 'job_page', job: summary };
    outcome = 'BLOCKED_BOT';
  } else if (closed) {
    decision = { action: 'closed', job: summary };
    outcome = 'INTERCEPTED_CLOSED';
  } else {
    const settings = await getGlobalSettings();
    const policy = source ? (await policiesFor(source, null, settings)).policy : null;
    const url = finalUrl(
      link.applyUrl,
      policy?.apply.appendParams,
      policy?.permissions.clickUrlImmutable ?? true
    );
    if (!url || detectJobBoard(url)) {
      // Never send anyone to a job board's listing (rule L2), nor to a bad URL.
      decision = { action: 'job_page', job: summary };
      outcome = 'BLOCKED_BOT';
    } else if (
      !args.userId &&
      (settings.guestExternalApplyRequiresLogin || policy?.apply.requireLogin)
    ) {
      decision = { action: 'login', job: summary };
      outcome = 'LOGIN_REQUIRED';
    } else if (
      (job.status === JobStatus.PAUSED || link.state === ExternalJobState.HIDDEN_TEMP) &&
      !args.confirm
    ) {
      decision = { action: 'paused', job: summary, url };
      outcome = 'INTERCEPTED_PAUSED';
    } else {
      decision = { action: 'redirect', url };
      outcome = 'REDIRECTED';
    }
  }

  const destinationHost =
    decision.action === 'redirect' || decision.action === 'paused'
      ? new URL(decision.url).hostname
      : null;
  try {
    await prisma.jobOutboundClick.create({
      data: {
        jobPostId: job.id,
        sourceId: job.sourceId,
        userId: args.userId,
        anonId: args.userId ? null : anonIdFor(args.ip, args.userAgent),
        surface,
        outcome,
        destinationHost,
        ipHash: hashIp(args.ip),
        uaClass: ua,
      },
    });
    outboundClicksTotal.inc({ source: source?.key ?? 'unknown', outcome });
    if (outcome === 'REDIRECTED' && args.userId) {
      // For "Applied on the employer's site?" when the candidate comes back (task 2.8).
      await prisma.externalApplication.upsert({
        where: { userId_jobPostId: { userId: args.userId, jobPostId: job.id } },
        create: { userId: args.userId, jobPostId: job.id, status: ExternalApplyStatus.CLICKED },
        update: {},
      });
    }
  } catch (err) {
    // The click is logged on a best-effort basis; the candidate still goes through.
    logger.warn('Outbound click log failed', { err: err instanceof Error ? err.message : err });
  }
  if (outcome === 'REDIRECTED') {
    // Who went through: a guest's form, a candidate's account (never throws)
    await recordApplyLead({
      jobPostId: job.id,
      userId: args.userId,
      guest: args.guest ?? null,
      surface,
      ip: args.ip,
    });
  }
  return decision;
}

/**
 * An external job in brief, for the pages /go/job sends people to when it
 * doesn't redirect (closed, being checked, unavailable). Read-only: nothing
 * is logged, and the apply link is never part of it.
 */
export async function externalJobSummary(jobPostId: string) {
  const job = await prisma.jobPost.findUnique({
    where: { id: jobPostId },
    select: {
      id: true,
      slug: true,
      title: true,
      status: true,
      origin: true,
      functionalArea: true,
      company: { select: { companyName: true } },
      externalLink: { select: { state: true, city: true } },
    },
  });
  if (!job || job.origin !== JobOrigin.EXTERNAL || !job.externalLink) return null;
  const state = job.externalLink.state;
  const closed =
    job.status === JobStatus.CLOSED ||
    job.status === JobStatus.EXPIRED ||
    (
      [
        ExternalJobState.CLOSED,
        ExternalJobState.PURGED,
        ExternalJobState.SUPPRESSED,
        ExternalJobState.DUPLICATE,
        ExternalJobState.REJECTED,
      ] as ExternalJobState[]
    ).includes(state);
  const paused = job.status === JobStatus.PAUSED || state === ExternalJobState.HIDDEN_TEMP;
  return {
    id: job.id,
    slug: job.slug,
    title: job.title,
    companyName: job.company?.companyName ?? null,
    city: job.externalLink.city ?? null,
    functionalArea: job.functionalArea,
    status: closed
      ? ('closed' as const)
      : paused
        ? ('paused' as const)
        : job.status === JobStatus.OPEN
          ? ('open' as const)
          : ('closed' as const),
  };
}

/** A candidate's answer to "Did you apply on the employer's site?" */
export async function markExternalApplication(
  userId: string,
  jobPostId: string,
  status: 'APPLIED' | 'NOT_APPLIED'
) {
  return prisma.externalApplication.upsert({
    where: { userId_jobPostId: { userId, jobPostId } },
    create: { userId, jobPostId, status, markedAt: new Date() },
    update: { status, markedAt: new Date() },
  });
}

/** The candidate's "applied elsewhere" list (task 2.8), newest first. */
export async function listExternalApplications(
  userId: string,
  opts: { status?: ExternalApplyStatus; limit?: number; cursor?: string }
) {
  const rows = await prisma.externalApplication.findMany({
    where: { userId, ...(opts.status ? { status: opts.status } : {}) },
    orderBy: [{ firstClickAt: 'desc' }, { id: 'asc' }],
    take: Math.min(100, opts.limit ?? 20) + 1,
    ...(opts.cursor ? { cursor: { id: opts.cursor }, skip: 1 } : {}),
    include: {
      jobPost: {
        select: {
          id: true,
          slug: true,
          title: true,
          status: true,
          location: true,
          closedAt: true,
          company: { select: { companyName: true, logo: true, slug: true } },
          source: { select: { displayName: true } },
        },
      },
    },
  });
  const limit = Math.min(100, opts.limit ?? 20);
  return {
    items: rows.slice(0, limit),
    nextCursor: rows.length > limit ? rows[limit - 1].id : null,
  };
}

/** Jobs the candidate clicked through and hasn't answered about yet (the return prompt). */
export async function pendingApplyPrompts(userId: string) {
  return prisma.externalApplication.findMany({
    where: {
      userId,
      status: ExternalApplyStatus.CLICKED,
      firstClickAt: { gte: new Date(Date.now() - 14 * 86_400_000) },
    },
    orderBy: { firstClickAt: 'desc' },
    take: 5,
    include: {
      jobPost: {
        select: { id: true, slug: true, title: true, company: { select: { companyName: true } } },
      },
    },
  });
}
