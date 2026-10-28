import { getDomain } from 'tldts';
import { OptOutRequestStatus } from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { env } from '../../config/env';
import { AppError } from '../../middleware/error';
import { optOutRequestConfirmEmail } from '../../templates/email/external-jobs';
import { makeToken, readToken } from './tokens';
import { consentBoard, optOutBoard, optOutEmployer } from './notices';
import { notifyAdmins } from '../notify/admin';
import { workItem } from '../../services/staff-work-items';

/**
 * Opt-out and takedown requests from outside the notice links (§3.7, §3.11)
 * ═══════════════════════════════════════════════════════════════════════
 *
 *   /bot form        the requester confirms their address first (so nobody
 *                    can take another employer's jobs down); a confirmed
 *                    request from the employer's own domain is carried out
 *                    at once, anything else waits for a super-admin, with
 *                    the 24-hour opt-out SLA.
 *   takedown@        a rights holder's or employer's email: 3-hour SLA (D18).
 * Every request is an EmployerOptOutRequest on the Employer notices page.
 */

const OPT_OUT_SLA_MS = 24 * 3_600_000;
const TAKEDOWN_SLA_MS = 3 * 3_600_000;

/** Mail providers anyone can sign up to: an address there proves nothing about an employer. */
const FREE_MAIL =
  /^(gmail|googlemail|yahoo|ymail|rocketmail|outlook|hotmail|live|msn|icloud|me|mac|aol|proton|protonmail|pm|zoho|zohomail|rediffmail|rediff|yandex|gmx|mail|inbox|tutanota|tuta|fastmail|hey)\./i;

/** The registrable domain of an address, unless it is a free-mail provider. */
export function employerDomainOf(email: string): string | null {
  const domain = getDomain(email.split('@')[1] ?? '');
  return domain && !FREE_MAIL.test(domain) ? domain.toLowerCase() : null;
}

export async function submitBotOptOut(input: {
  requesterName?: string | null;
  requesterEmail: string;
  companyName?: string | null;
  website?: string | null;
  message?: string | null;
  kind?: 'OPT_OUT' | 'TAKEDOWN';
  ipHash?: string | null;
}): Promise<{ id: string }> {
  const email = input.requesterEmail.trim().toLowerCase();
  const domain = input.website
    ? getDomain(/^https?:\/\//i.test(input.website) ? input.website : `https://${input.website}`)
    : null;
  const request = await prisma.employerOptOutRequest.create({
    data: {
      channel: 'BOT_FORM',
      kind: input.kind ?? 'OPT_OUT',
      requesterName: input.requesterName?.slice(0, 200) ?? null,
      requesterEmail: email,
      companyName: input.companyName?.slice(0, 200) ?? null,
      domain: domain?.toLowerCase() ?? employerDomainOf(email),
      message: input.message?.slice(0, 5000) ?? null,
      status: OptOutRequestStatus.PENDING_CONFIRMATION,
      // The SLA clock starts when the address is confirmed.
      dueAt: new Date(Date.now() + OPT_OUT_SLA_MS),
      ipHash: input.ipHash ?? null,
    },
  });
  const base = (env.FRONTEND_URL ?? 'https://hireadda.in').replace(/\/$/, '');
  const link = `${base}/employers/opt-out/confirm/${makeToken(request.id, 'optout-confirm', 7)}`;
  const { emailQueue } = await import('../../jobs/email.queue');
  const mail = optOutRequestConfirmEmail({
    kind: input.kind ?? 'OPT_OUT',
    companyName: input.companyName ?? null,
    link,
    days: 7,
  });
  await emailQueue.add('send-email', { to: email, ...mail });
  return { id: request.id };
}

/** The requester confirmed their address: act at once when it's the employer's own domain. */
export async function confirmBotOptOut(
  token: string
): Promise<{ status: OptOutRequestStatus; boards: number }> {
  const id = readToken(token, 'optout-confirm');
  if (!id) throw new AppError('This link is invalid or has expired', 400, 'OPTOUT_TOKEN_INVALID');
  const request = await prisma.employerOptOutRequest.findUnique({ where: { id } });
  if (!request) throw new AppError('Request not found', 404);
  if (request.status !== OptOutRequestStatus.PENDING_CONFIRMATION) {
    return { status: request.status, boards: 0 };
  }
  const now = new Date();
  // Only an address on the employer's own domain (never a free-mail one) acts at once.
  const emailDomain = employerDomainOf(request.requesterEmail);
  const domain = request.domain ?? emailDomain;
  await prisma.employerOptOutRequest.update({
    where: { id },
    data: {
      status: OptOutRequestStatus.OPEN,
      confirmedAt: now,
      dueAt: new Date(now.getTime() + OPT_OUT_SLA_MS),
    },
  });
  // The employer's own domain: carry it out now, boards or not.
  if (domain && emailDomain && domain === emailDomain && request.kind === 'OPT_OUT') {
    const done = await optOutEmployer({
      domain,
      channel: 'BOT_FORM',
      reason: "Confirmed opt-out from the employer's own address",
      evidence: { requestId: id, requester: request.requesterEmail },
    });
    await prisma.employerOptOutRequest.update({
      where: { id },
      data: {
        status: OptOutRequestStatus.ACTIONED,
        handledAt: new Date(),
        handledBy: 'system',
        resolution: `Opted out ${done.boards} board(s) and ${done.companies} company page(s); domain ${domain} blocked`,
      },
    });
    return { status: OptOutRequestStatus.ACTIONED, boards: done.boards };
  }
  const company = request.companyName ?? request.domain ?? 'a company';
  await notifyAdmins({
    kind: 'OPT_OUT',
    title:
      request.kind === 'TAKEDOWN'
        ? 'A takedown request needs a decision'
        : 'An opt-out request needs a decision',
    message:
      request.kind === 'TAKEDOWN'
        ? `${request.requesterEmail} asked to take down a job from ${company}. Check and decide within 24 hours.`
        : `${request.requesterEmail} asked to remove ${company}'s jobs. The address isn't on the company's domain: check and decide within 24 hours.`,
    link: '/super-admin/external-jobs/notices?tab=requests',
    metadata: workItem('optout-request', id),
  });
  return { status: OptOutRequestStatus.OPEN, boards: 0 };
}

/** A message to the takedown mailbox (from the inbound email pipeline). */
export async function recordTakedownEmail(input: {
  from: string;
  subject: string | null;
  text: string | null;
}): Promise<void> {
  const email = input.from.trim().toLowerCase();
  const request = await prisma.employerOptOutRequest.create({
    data: {
      channel: 'TAKEDOWN_MAILBOX',
      kind: 'TAKEDOWN',
      requesterEmail: email,
      domain: employerDomainOf(email),
      message: [input.subject, input.text].filter(Boolean).join('\n\n').slice(0, 5000),
      status: OptOutRequestStatus.OPEN,
      dueAt: new Date(Date.now() + TAKEDOWN_SLA_MS),
    },
  });
  await notifyAdmins({
    kind: 'REPORT',
    title: 'A takedown request arrived',
    message: `From ${email}: "${(input.subject ?? '').slice(0, 120)}". The takedown SLA is 3 hours.`,
    link: '/super-admin/external-jobs/notices?tab=requests',
    metadata: workItem('optout-request', request.id),
  });
  logger.info(`Takedown request recorded from ${email}`);
}

/**
 * A super-admin's decision on a request. Actioned: a consent request records
 * consent on the boards picked; an opt-out or takedown opts those boards out
 * and removes the companies picked (purged, page hidden, blocked), and an
 * opt-out with `blockDomain` takes the request's whole domain out too.
 */
export async function decideOptOutRequest(args: {
  id: string;
  decision: 'ACTIONED' | 'DISMISSED';
  boardIds?: string[];
  companyIds?: string[];
  blockDomain?: boolean;
  resolution: string;
  actorId: string;
}): Promise<void> {
  const request = await prisma.employerOptOutRequest.findUnique({ where: { id: args.id } });
  if (!request) throw new AppError('Request not found', 404);
  if (args.decision === 'ACTIONED') {
    const evidence = { requestId: request.id, requester: request.requesterEmail };
    const channel = request.channel === 'TAKEDOWN_MAILBOX' ? 'TAKEDOWN_MAILBOX' : 'BOT_FORM';
    for (const boardId of args.boardIds ?? []) {
      if (request.kind === 'CONSENT') {
        await consentBoard({
          boardId,
          channel: 'CONSOLE',
          actorId: args.actorId,
          reason: args.resolution,
          evidence,
        });
      } else {
        await optOutBoard({
          boardId,
          channel,
          actorId: args.actorId,
          reason: args.resolution,
          evidence,
        });
      }
    }
    const domain = args.blockDomain && request.kind === 'OPT_OUT' ? request.domain : null;
    if (request.kind !== 'CONSENT' && (domain || args.companyIds?.length)) {
      await optOutEmployer({
        domain,
        companyIds: args.companyIds,
        channel,
        actorId: args.actorId,
        reason: args.resolution,
        evidence,
      });
    }
  }
  await prisma.employerOptOutRequest.update({
    where: { id: args.id },
    data: {
      status:
        args.decision === 'ACTIONED' ? OptOutRequestStatus.ACTIONED : OptOutRequestStatus.DISMISSED,
      handledBy: args.actorId,
      handledAt: new Date(),
      resolution: args.resolution.slice(0, 2000),
    },
  });
}
