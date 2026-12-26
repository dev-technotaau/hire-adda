import { getDomain } from 'tldts';
import type { Prisma } from '@prisma/client';
import {
  CompanyClaimStatus,
  CompanyOrigin,
  EmployerNoticeEventType,
  EmployerNoticeStatus,
  ExternalJobState,
  IngestBlocklistType,
  JobBoardStatus,
  JobSourceCategory,
  JobSourceKind,
  JobSourceLegalBasis,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { env } from '../../config/env';
import { AppError } from '../../middleware/error';
import { SEARCH_TAGS, bumpTags, companySlugTag } from '../../services/cache-tags';
import { companyUrl } from '../../services/indexnow.service';
import { noticesLeft, returnNotice, takeNotice } from '../limits';
import { ingestItemsQueue, ingestNoticeQueue } from '../queues';
import { ExternalCloseReason, applyToLiveJob, purgeRecords } from '../persist/lifecycle';
import type { BounceReport } from './bounce-report';
import {
  boardHasLiveJob,
  companyJobsPath,
  linkBoardCompany,
  linkBoardsToCompanies,
} from './listing';
import { approvedNoticeVersion } from './template';
import { makeToken } from './tokens';
import { notifyAdmins } from '../notify/admin';

/**
 * Employer notices, opt-out and consent (free-routes §3.7; tasks 1.14, 1.29)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Employers are listed until they opt out (owner decision, 23 Oct 2026).
 * Board states for public-API boards (R1, R6): CANDIDATE → (approved) →
 * ACTIVE, with the notice telling the employer it is listed and how to opt
 * out or consent, sent once the first job is live so that its link shows them;
 * OPTED_OUT at any point; DEAD when the board disappears. A
 * route or source can still set a notice period, and then the board waits in
 * NOTICE_PERIOD from the send until it ends. The notice goes to the
 * employer's careers or HR contact, else careers@{domain}; on a bounce a
 * super-admin confirms another contact. An opt-out takes effect within 24
 * hours: the board's jobs are purged, the employer's unclaimed company page
 * is hidden and its domain is blocked across every source. Consent switches
 * the board to EMPLOYER_CONSENT: full descriptions and JobPosting markup.
 * Every step is an EmployerNoticeEvent.
 *
 * At most 20 notices go in a day (Settings; ingest/limits.ts), oldest first,
 * and 6 a minute; the rest wait for the next day. Half their addresses are
 * guessed (careers@), and on 30 Oct 2026, 444 went out in ten minutes and 219
 * bounced: that is how a mail server gets a bad name.
 */

export type NoticeChannel = 'EMAIL_LINK' | 'BOT_FORM' | 'TAKEDOWN_MAILBOX' | 'CONSOLE' | 'SYSTEM';

/** The address a board's notice goes to. */
export function noticeRecipient(board: {
  noticeContact: string | null;
  primaryDomain: string | null;
  careersUrl: string | null;
  company?: { contactEmail: string | null } | null;
}): { email: string; source: 'ADMIN' | 'PUBLISHED_CONTACT' | 'CAREERS_DEFAULT' } | null {
  if (board.noticeContact) {
    return { email: board.noticeContact.trim().toLowerCase(), source: 'ADMIN' };
  }
  if (board.company?.contactEmail) {
    return { email: board.company.contactEmail.trim().toLowerCase(), source: 'PUBLISHED_CONTACT' };
  }
  const domain = board.primaryDomain ?? (board.careersUrl ? getDomain(board.careersUrl) : null);
  return domain ? { email: `careers@${domain.toLowerCase()}`, source: 'CAREERS_DEFAULT' } : null;
}

export async function addEvent(args: {
  noticeId?: string | null;
  boardId: string;
  type: EmployerNoticeEventType;
  channel: NoticeChannel;
  actorId?: string | null;
  reason?: string | null;
  evidence?: Record<string, unknown> | null;
}): Promise<void> {
  await prisma.employerNoticeEvent.create({
    data: {
      noticeId: args.noticeId ?? null,
      boardId: args.boardId,
      type: args.type,
      channel: args.channel,
      actorId: args.actorId ?? null,
      reason: args.reason ?? null,
      evidence: (args.evidence ?? undefined) as Prisma.InputJsonValue | undefined,
    },
  });
}

/**
 * Create a notice for a board (its earlier ones are superseded). One that
 * someone sends from the console is queued at once; the engine's own go oldest
 * first, as many as the day allows (processNoticePeriods).
 */
export async function createNotice(boardId: string, actorId: string | null): Promise<string> {
  const board = await prisma.jobSourceBoard.findUnique({
    where: { id: boardId },
    include: { company: { select: { contactEmail: true } } },
  });
  if (!board) throw new AppError('Board not found', 404);
  const recipient = noticeRecipient(board);
  if (!recipient) {
    throw new AppError(
      "No contact for this board: set the employer's careers or HR address",
      400,
      'NOTICE_NO_CONTACT'
    );
  }
  await prisma.employerNotice.updateMany({
    where: {
      boardId,
      status: {
        in: [
          EmployerNoticeStatus.PENDING,
          EmployerNoticeStatus.SENT,
          EmployerNoticeStatus.DELIVERED,
          EmployerNoticeStatus.BOUNCED,
          EmployerNoticeStatus.FAILED,
        ],
      },
    },
    data: { status: EmployerNoticeStatus.SUPERSEDED },
  });
  const notice = await prisma.employerNotice.create({
    data: {
      boardId,
      sourceId: board.sourceId,
      companyId: board.companyId,
      recipient: recipient.email,
      recipientSource: recipient.source,
      status: EmployerNoticeStatus.PENDING,
      createdBy: actorId,
    },
  });
  await addEvent({
    noticeId: notice.id,
    boardId,
    type: EmployerNoticeEventType.CREATED,
    channel: actorId ? 'CONSOLE' : 'SYSTEM',
    actorId,
  });
  if (actorId) {
    await ingestNoticeQueue.add('send', { noticeId: notice.id }, { jobId: `notice-${notice.id}` });
  }
  return notice.id;
}

function longDate(d: Date): string {
  return d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

/** Render the notice for a board with the approved (or a given) template version. */
export async function renderNotice(
  noticeId: string,
  override?: { subject: string; htmlBody: string; textBody?: string | null }
) {
  const notice = await prisma.employerNotice.findUnique({
    where: { id: noticeId },
    include: { board: { include: { source: { select: { displayName: true, kind: true } } } } },
  });
  if (!notice) throw new AppError('Notice not found', 404);
  const template = override ?? (await approvedNoticeVersion());
  if (!template) {
    throw new AppError(
      "The notice template isn't counsel-approved yet",
      409,
      'NOTICE_TEMPLATE_NOT_APPROVED'
    );
  }
  const vars = await noticeVars(notice.board, makeToken(notice.id, 'notice'));
  const { previewTemplate } = await import('../../services/email-template.service');
  const rendered = await previewTemplate(
    { subject: template.subject, htmlBody: template.htmlBody, textBody: template.textBody ?? null },
    vars,
    { category: 'TRANSACTIONAL', to: notice.recipient }
  );
  return {
    notice,
    rendered,
    version: 'version' in template ? (template as { version: number }).version : null,
  };
}

/** Where a board's jobs come from, as the employer reads it: a careers site by its address (D31). */
export function noticeSourceName(board: {
  boardKey: string;
  careersUrl: string | null;
  source: { displayName: string; kind?: JobSourceKind };
}): string {
  if (board.source.kind !== JobSourceKind.JSONLD) return board.source.displayName;
  try {
    return board.careersUrl ? new URL(board.careersUrl).host.replace(/^www\./, '') : board.boardKey;
  } catch {
    return board.boardKey;
  }
}

/** The variables a board's notice fills in; `token` signs its opt-out and consent links. */
export async function noticeVars(
  board: {
    id: string;
    displayName: string | null;
    boardKey: string;
    lastIndiaCount: number | null;
    careersUrl: string | null;
    companyId: string | null;
    postsForOthers: boolean;
    source: { displayName: string; kind?: JobSourceKind };
  },
  token: string
): Promise<Record<string, string>> {
  const policyDays = await noticeDays(board.id);
  const base = (env.FRONTEND_URL ?? 'https://hireadda.in').replace(/\/$/, '');
  const companyName = board.displayName ?? board.boardKey;
  // Where the employer sees its listings. Only a board with no company page has no
  // better address: one still in its notice period, or one posting for other employers.
  const jobsPath = await companyJobsPath(board);
  return {
    company_name: companyName,
    source_name: noticeSourceName(board),
    india_jobs: String(board.lastIndiaCount ?? 0),
    careers_url: board.careersUrl ?? '',
    listing_url: jobsPath
      ? `${base}${jobsPath}`
      : `${base}/jobs?q=${encodeURIComponent(companyName)}`,
    go_live_date: longDate(new Date(Date.now() + policyDays * 86_400_000)),
    notice_days: String(policyDays),
    opt_out_url: `${base}/employers/notice/${token}?choice=opt-out`,
    consent_url: `${base}/employers/notice/${token}?choice=consent`,
    bot_url: `${base}/bot`,
    feeds_url: `${base}/employers/feeds`,
  };
}

/**
 * Days a board waits after its notice before going live: its source's policy.
 * 0 by default: listed when approved, until the employer opts out.
 */
export async function noticeDays(boardId: string): Promise<number> {
  const board = await prisma.jobSourceBoard.findUnique({
    where: { id: boardId },
    include: { source: { include: { route: true, fieldPolicy: true } } },
  });
  if (!board) return 0;
  const { policiesFor } = await import('../runner/context');
  const { policy } = await policiesFor(board.source, board);
  return policy.boards.noticePeriodDays;
}

/**
 * Whether a board's notice can go. It says the employer's roles are listed and links
 * to them, so it waits until they are: a board that lists nothing, for want of India
 * jobs, sends nothing. A board in a notice period lists nothing until the notice has
 * run its course, so its notice goes first.
 */
async function noticeCanGo(boardId: string): Promise<boolean> {
  const board = await prisma.jobSourceBoard.findUnique({
    where: { id: boardId },
    select: { id: true, status: true, companyId: true, postsForOthers: true },
  });
  if (!board) return false;
  if (board.status === JobBoardStatus.NOTICE_PERIOD) return true;
  if (board.status !== JobBoardStatus.ACTIVE) return false;
  if (!(await boardHasLiveJob(board.id))) return false;
  return board.postsForOthers || Boolean(await companyJobsPath(board));
}

/** Send a queued notice (the ingest-notice worker). */
export async function sendNotice(noticeId: string): Promise<void> {
  const notice = await prisma.employerNotice.findUnique({ where: { id: noticeId } });
  if (!notice || notice.status !== EmployerNoticeStatus.PENDING) return;
  const approved = await approvedNoticeVersion();
  if (!approved) {
    // Waits for counsel's approval; the board stays in its notice period, unstarted.
    logger.info(`Notice ${noticeId} waits: the template isn't counsel-approved`);
    return;
  }
  if (!(await noticeCanGo(notice.boardId))) {
    const noted = await prisma.employerNoticeEvent.count({
      where: { noticeId: notice.id, type: 'NOTE' },
    });
    if (noted === 0) {
      await addEvent({
        noticeId: notice.id,
        boardId: notice.boardId,
        type: 'NOTE',
        channel: 'SYSTEM',
        reason: 'Waits until the first job is listed: the notice links to it',
      });
    }
    return;
  }
  const { rendered } = await renderNotice(noticeId);
  const { getDefaultSender } = await import('../../services/email-sender.service');
  const { sendRawEmail } = await import('../../services/email.service');
  const sender = await getDefaultSender();
  if (!sender) throw new Error('No email sender is configured');
  // The day's notices are used up: it stays pending, and goes another day
  if (!(await takeNotice())) {
    logger.info(`Notice ${noticeId} waits: today's employer notices have all gone`);
    return;
  }
  let handedOver = false;
  try {
    const result = await sendRawEmail({
      fromName: sender.fromName,
      fromEmail: sender.fromEmail,
      replyTo: sender.replyTo || undefined,
      to: notice.recipient,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      headers: { 'X-HA-Notice': notice.id },
    });
    handedOver = true;
    const log = await prisma.emailSendLog.create({
      data: {
        toEmail: notice.recipient,
        providerMessageId: result.messageId,
        status: result.rejected.length && !result.accepted.length ? 'REJECTED' : 'ACCEPTED',
        smtpResponse: result.response.slice(0, 500),
        acceptedRcpts: result.accepted,
        rejectedRcpts: result.rejected,
      },
    });
    const accepted = result.accepted.length > 0;
    const days = await noticeDays(notice.boardId);
    const now = new Date();
    // Only a board waiting in a notice period has one to end; the rest are listed already.
    const waiting =
      (
        await prisma.jobSourceBoard.findUnique({
          where: { id: notice.boardId },
          select: { status: true },
        })
      )?.status === JobBoardStatus.NOTICE_PERIOD;
    const ends = accepted && waiting ? new Date(now.getTime() + days * 86_400_000) : null;
    await prisma.employerNotice.update({
      where: { id: notice.id },
      data: {
        status: accepted ? EmployerNoticeStatus.SENT : EmployerNoticeStatus.FAILED,
        sentAt: now,
        sendLogId: log.id,
        messageId: result.messageId,
        templateId: approved.templateId,
        templateVersion: approved.version,
        noticePeriodEndsAt: ends,
      },
    });
    if (accepted) {
      await prisma.jobSourceBoard.update({
        where: { id: notice.boardId },
        data: {
          noticeSentAt: now,
          noticeContact: notice.recipient,
          ...(waiting ? { noticePeriodEndsAt: ends } : {}),
        },
      });
    }
    await addEvent({
      noticeId: notice.id,
      boardId: notice.boardId,
      type: accepted ? EmployerNoticeEventType.SENT : EmployerNoticeEventType.FAILED,
      channel: 'SYSTEM',
      reason: accepted ? `Template v${approved.version}` : result.response.slice(0, 300),
    });
  } catch (err) {
    if (!handedOver) await returnNotice();
    await prisma.employerNotice.update({
      where: { id: notice.id },
      data: { status: EmployerNoticeStatus.FAILED },
    });
    await addEvent({
      noticeId: notice.id,
      boardId: notice.boardId,
      type: EmployerNoticeEventType.FAILED,
      channel: 'SYSTEM',
      reason: err instanceof Error ? err.message.slice(0, 300) : String(err),
    });
    throw err;
  }
}

/** A notice can bounce once it counts as sent. An opt-out or consent shows it arrived anyway. */
const BOUNCEABLE: EmployerNoticeStatus[] = [
  EmployerNoticeStatus.SENT,
  EmployerNoticeStatus.DELIVERED,
];
/** How long after a send a report naming only the address is taken to be about that notice. */
const REPORT_WINDOW_MS = 14 * 86_400_000;
/** A report can carry an earlier time than the send, by the receiving side's clock. */
const REPORT_CLOCK_SLACK_MS = 3_600_000;

/** The latest notice to an address, for a report that quotes no headers. */
async function noticeSentTo(address: string | null, at: Date): Promise<string | null> {
  if (!address) return null;
  const notice = await prisma.employerNotice.findFirst({
    where: {
      recipient: address,
      status: { in: BOUNCEABLE },
      sentAt: {
        gte: new Date(at.getTime() - REPORT_WINDOW_MS),
        lte: new Date(at.getTime() + REPORT_CLOCK_SLACK_MS),
      },
    },
    orderBy: { sentAt: 'desc' },
    select: { id: true },
  });
  return notice?.id ?? null;
}

/**
 * A bounce report: the notice it is about goes to Bounced. False when it is about no
 * notice, or one that can't bounce (it did already, was replaced, or the employer
 * answered it), so reading a report twice changes nothing. Nothing else about the
 * board changes: whether a live board stays live is a person's decision.
 */
export async function recordBounceReport(report: BounceReport): Promise<boolean> {
  const at = report.reportedAt ?? new Date();
  const noticeId = report.noticeId ?? (await noticeSentTo(report.failedRecipient, at));
  if (!noticeId) return false;
  const notice = await prisma.employerNotice.findUnique({
    where: { id: noticeId },
    select: { boardId: true },
  });
  if (!notice) return false;
  return prisma.$transaction(async (tx) => {
    const changed = await tx.employerNotice.updateMany({
      where: { id: noticeId, status: { in: BOUNCEABLE } },
      data: {
        status: EmployerNoticeStatus.BOUNCED,
        bouncedAt: at,
        deliveredAt: null,
        noticePeriodEndsAt: null,
      },
    });
    if (changed.count === 0) return false;
    // A board in a notice period waits for a person to confirm another contact.
    await tx.jobSourceBoard.updateMany({
      where: { id: notice.boardId, status: JobBoardStatus.NOTICE_PERIOD },
      data: { noticePeriodEndsAt: null },
    });
    await tx.employerNoticeEvent.create({
      data: {
        noticeId,
        boardId: notice.boardId,
        type: EmployerNoticeEventType.BOUNCED,
        channel: 'SYSTEM',
        reason: [report.status, report.diagnostic].filter(Boolean).join(' · ') || null,
        evidence: { failedRecipient: report.failedRecipient, reportedAt: at.toISOString() },
      },
    });
    return true;
  });
}

const BOUNCE_ALERT_KEY = 'ingest.noticeBounces.alertedUpTo';

/** One alert for the bounces since the last one: a batch of notices can bounce by the hundred. */
async function alertNoticeBounces(): Promise<number> {
  const marker = await prisma.systemConfig.findUnique({ where: { key: BOUNCE_ALERT_KEY } });
  const since = (marker?.value as { at?: string } | null)?.at;
  const bounces = await prisma.employerNoticeEvent.findMany({
    where: {
      type: EmployerNoticeEventType.BOUNCED,
      ...(since ? { createdAt: { gt: new Date(since) } } : {}),
    },
    orderBy: { createdAt: 'asc' },
    select: { createdAt: true, boardId: true, notice: { select: { recipient: true } } },
  });
  const last = bounces[bounces.length - 1];
  if (!last) return 0;
  const value = { at: last.createdAt.toISOString() };
  await prisma.systemConfig.upsert({
    where: { key: BOUNCE_ALERT_KEY },
    create: { key: BOUNCE_ALERT_KEY, value },
    update: { value },
  });
  const one = bounces.length === 1;
  await notifyAdmins({
    kind: 'OPT_OUT',
    title: one ? 'An employer notice bounced' : `${bounces.length} employer notices bounced`,
    message: one
      ? `The notice to ${last.notice?.recipient ?? 'an employer'} bounced. Set another contact and resend it from Employer notices.`
      : 'Set other contacts and resend them from Employer notices.',
    link: one
      ? `/super-admin/external-jobs/notices?boardId=${last.boardId}`
      : '/super-admin/external-jobs/notices?notice=BOUNCED',
  });
  return bounces.length;
}

/**
 * Every 15 minutes: boards with job records learn their company; notices accepted
 * 48 hours ago without a bounce count as delivered; boards whose notice period ended
 * (and whose notice didn't bounce) go ACTIVE; pending notices that can now go are
 * sent, oldest first, as many as the day has left; and any new bounces bring one
 * alert.
 */
export async function processNoticePeriods(): Promise<{
  linked: number;
  delivered: number;
  live: number;
  queued: number;
  bounced: number;
}> {
  const now = new Date();
  const linked = await linkBoardsToCompanies();
  const delivered = await prisma.employerNotice.updateMany({
    where: {
      status: EmployerNoticeStatus.SENT,
      sentAt: { lt: new Date(now.getTime() - 48 * 3_600_000) },
    },
    data: { status: EmployerNoticeStatus.DELIVERED, deliveredAt: now },
  });
  const due = await prisma.jobSourceBoard.findMany({
    where: { status: JobBoardStatus.NOTICE_PERIOD, noticePeriodEndsAt: { lte: now } },
    select: { id: true },
    take: 500,
  });
  let live = 0;
  for (const board of due) {
    const latest = await prisma.employerNotice.findFirst({
      where: { boardId: board.id, status: { not: EmployerNoticeStatus.SUPERSEDED } },
      orderBy: { createdAt: 'desc' },
    });
    if (
      !latest ||
      latest.status === EmployerNoticeStatus.BOUNCED ||
      latest.status === EmployerNoticeStatus.FAILED ||
      latest.status === EmployerNoticeStatus.PENDING
    ) {
      continue;
    }
    await prisma.jobSourceBoard.update({
      where: { id: board.id },
      data: { status: JobBoardStatus.ACTIVE, nextRunAt: now },
    });
    await addEvent({
      noticeId: latest.id,
      boardId: board.id,
      type: EmployerNoticeEventType.WENT_LIVE,
      channel: 'SYSTEM',
    });
    live++;
  }
  // Pending notices go out once the template is approved and the board has a live
  // job. While the queue is still working through a batch (it sends gradually) they
  // are in it already, and adding them again would spend its rate on duplicates.
  // Only those that can go are picked: boards that never list anything mustn't
  // crowd them out of the batch.
  let queued = 0;
  const backlog = await ingestNoticeQueue.getJobCounts(
    'waiting',
    'prioritized',
    'delayed',
    'active'
  );
  const draining = Object.values(backlog).some((n) => n > 0);
  const left = draining ? 0 : await noticesLeft(now);
  if (left > 0 && (await approvedNoticeVersion())) {
    const pending = await prisma.employerNotice.findMany({
      where: {
        status: EmployerNoticeStatus.PENDING,
        board: {
          OR: [
            { status: JobBoardStatus.NOTICE_PERIOD },
            {
              status: JobBoardStatus.ACTIVE,
              links: { some: { state: ExternalJobState.ACTIVE, jobPostId: { not: null } } },
            },
          ],
        },
      },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
      take: Math.min(left, 500),
    });
    for (const n of pending) {
      await ingestNoticeQueue.add(
        'send',
        { noticeId: n.id },
        { jobId: `notice-${n.id}-${Math.floor(Date.now() / 900_000)}` }
      );
      queued++;
    }
  }
  return { linked, delivered: delivered.count, live, queued, bounced: await alertNoticeBounces() };
}

/** Block an employer across every source: by its domain, or by its name when it has none. */
async function blockEmployer(
  value: string,
  channel: NoticeChannel,
  actorId?: string | null
): Promise<void> {
  const key = value.trim().toLowerCase();
  if (!key) return;
  await prisma.ingestBlocklist.upsert({
    where: {
      type_value_scope: { type: IngestBlocklistType.EMPLOYER_OPT_OUT, value: key, scope: '*' },
    },
    create: {
      type: IngestBlocklistType.EMPLOYER_OPT_OUT,
      value: key,
      scope: '*',
      reason: `The employer opted out (${channel.toLowerCase().replace('_', ' ')})`,
      createdBy: actorId ?? 'system',
    },
    update: {},
  });
}

/**
 * Keep an opted-out unclaimed company off for good: every domain known for
 * it, or its name when it has none. Returns the entries added or kept.
 */
async function blockCompany(
  companyId: string,
  channel: NoticeChannel,
  actorId?: string | null
): Promise<number> {
  const company = await prisma.companyProfile.findUnique({
    where: { id: companyId },
    select: {
      companyName: true,
      primaryDomain: true,
      claimStatus: true,
      aliases: { where: { kind: 'DOMAIN' }, select: { value: true } },
    },
  });
  if (!company || company.claimStatus !== CompanyClaimStatus.UNCLAIMED) return 0;
  const domains = [
    ...new Set(
      [company.primaryDomain, ...company.aliases.map((a) => a.value)].filter((d): d is string =>
        Boolean(d)
      )
    ),
  ];
  const values = domains.length ? domains : [company.companyName];
  for (const value of values) await blockEmployer(value, channel, actorId);
  return values.length;
}

/** Lift the blocks an opt-out put on a company (its domains and its name). */
async function unblockCompany(companyId: string): Promise<void> {
  const company = await prisma.companyProfile.findUnique({
    where: { id: companyId },
    select: {
      companyName: true,
      primaryDomain: true,
      aliases: { where: { kind: 'DOMAIN' }, select: { value: true } },
    },
  });
  if (!company) return;
  const values = [
    company.primaryDomain,
    ...company.aliases.map((a) => a.value),
    company.companyName,
  ]
    .filter((v): v is string => Boolean(v))
    .map((v) => v.trim().toLowerCase());
  await prisma.ingestBlocklist.deleteMany({
    where: { type: IngestBlocklistType.EMPLOYER_OPT_OUT, value: { in: values } },
  });
}

/** A company page the engine created and nobody has claimed: an opt-out can take it away. */
const UNCLAIMED_EMPLOYER = {
  origin: CompanyOrigin.EXTERNAL,
  claimStatus: CompanyClaimStatus.UNCLAIMED,
  userId: null,
} satisfies Prisma.CompanyProfileWhereInput;

/** An opted-out company's logo and cover go too. Failing to delete them can't stop the opt-out. */
async function clearOptedOutImages(companyIds: string[], actorId?: string | null): Promise<void> {
  try {
    const { clearCompanyBranding } = await import('../companies/branding');
    await clearCompanyBranding(companyIds, 'opt-out', actorId ?? null);
  } catch (err) {
    logger.warn('Opted-out companies kept their images', {
      err: err instanceof Error ? err.message : err,
    });
  }
}

/**
 * An opted-out employer's unclaimed company pages leave the site, the
 * directory and search engines. A registered employer's own profile is
 * never touched.
 */
async function hideOptedOutCompanies(where: Prisma.CompanyProfileWhereInput): Promise<number> {
  const rows = await prisma.companyProfile.findMany({
    where: {
      AND: [where],
      ...UNCLAIMED_EMPLOYER,
      publicSearchable: true,
    },
    select: { id: true, slug: true, seoIndexable: true },
  });
  if (!rows.length) return 0;
  await prisma.companyProfile.updateMany({
    where: { id: { in: rows.map((r) => r.id) } },
    data: { publicSearchable: false, seoIndexable: false },
  });
  await bumpTags([
    SEARCH_TAGS.employers,
    ...rows.flatMap((r) => (r.slug ? [companySlugTag(r.slug)] : [])),
  ]);
  const { queueIndexNow } = await import('../seo/ramp');
  await queueIndexNow(rows.filter((r) => r.seoIndexable).map((r) => companyUrl(r.slug)));
  return rows.length;
}

interface OptOutArgs {
  channel: NoticeChannel;
  actorId?: string | null;
  reason?: string | null;
  evidence?: Record<string, unknown> | null;
  noticeId?: string | null;
}

/** A board stops for good: it isn't read again, and a notice still waiting won't go. */
async function closeBoard(boardId: string, args: OptOutArgs): Promise<void> {
  const now = new Date();
  await prisma.jobSourceBoard.update({
    where: { id: boardId },
    data: {
      status: JobBoardStatus.OPTED_OUT,
      optedOutAt: now,
      optOutReason: args.reason ?? null,
      nextRunAt: null,
    },
  });
  if (args.noticeId) {
    await prisma.employerNotice.update({
      where: { id: args.noticeId },
      data: { status: EmployerNoticeStatus.OPTED_OUT, optedOutAt: now },
    });
  }
  await prisma.employerNotice.updateMany({
    where: { boardId, status: EmployerNoticeStatus.PENDING },
    data: { status: EmployerNoticeStatus.SUPERSEDED },
  });
  await addEvent({
    noticeId: args.noticeId,
    boardId,
    type:
      args.channel === 'CONSOLE'
        ? EmployerNoticeEventType.MANUAL_OPT_OUT
        : EmployerNoticeEventType.OPT_OUT,
    channel: args.channel,
    actorId: args.actorId,
    reason: args.reason,
    evidence: args.evidence,
  });
}

/**
 * The employer's other boards: on its unclaimed company page or on its domain. One
 * it connected itself stays, and a board that merely has a few of its jobs is not
 * its board, so job records don't count here.
 */
async function otherBoardsOfEmployer(
  board: { id: string; primaryDomain: string | null },
  unclaimedCompanyId: string | null
): Promise<Array<{ id: string; primaryDomain: string | null }>> {
  const sameEmployer: Prisma.JobSourceBoardWhereInput[] = [];
  if (unclaimedCompanyId) sameEmployer.push({ companyId: unclaimedCompanyId });
  if (board.primaryDomain) sameEmployer.push({ primaryDomain: board.primaryDomain });
  if (sameEmployer.length === 0) return [];
  return prisma.jobSourceBoard.findMany({
    where: {
      id: { not: board.id },
      status: { notIn: [JobBoardStatus.OPTED_OUT, JobBoardStatus.DEAD] },
      connectedBy: null,
      OR: sameEmployer,
    },
    select: { id: true, primaryDomain: true },
  });
}

/**
 * The employer opts a board out: purge its jobs, hide its company page and delete
 * that page's images, block it everywhere, and stop reading its other boards.
 */
export async function optOutBoard(args: OptOutArgs & { boardId: string }): Promise<void> {
  const board = await prisma.jobSourceBoard.findUnique({ where: { id: args.boardId } });
  if (!board) throw new AppError('Board not found', 404);
  // Read before the purge below takes the records it is learned from.
  const companyId = await linkBoardCompany(board);
  await closeBoard(board.id, args);
  let blocked = 0;
  if (board.primaryDomain) {
    await blockEmployer(board.primaryDomain, args.channel, args.actorId);
    blocked++;
  }
  let purged = await purgeRecords(
    { boardId: board.id },
    ExternalCloseReason.OPTED_OUT,
    args.actorId
  );
  let hidden = 0;
  let unclaimedCompanyId: string | null = null;
  if (companyId) {
    hidden = await hideOptedOutCompanies({ id: companyId });
    // The same employer through any other source: an unclaimed company's
    // jobs go with its page.
    if (hidden || board.primaryDomain) {
      purged += await purgeRecords({ companyId }, ExternalCloseReason.OPTED_OUT, args.actorId);
    }
    blocked += await blockCompany(companyId, args.channel, args.actorId);
    const unclaimed = await prisma.companyProfile.count({
      where: { id: companyId, ...UNCLAIMED_EMPLOYER },
    });
    if (unclaimed > 0) {
      unclaimedCompanyId = companyId;
      await clearOptedOutImages([companyId], args.actorId);
    }
  }
  const others = await otherBoardsOfEmployer(board, unclaimedCompanyId);
  for (const other of others) {
    await closeBoard(other.id, { ...args, noticeId: null });
    if (other.primaryDomain && other.primaryDomain !== board.primaryDomain) {
      await blockEmployer(other.primaryDomain, args.channel, args.actorId);
      blocked++;
    }
    purged += await purgeRecords(
      { boardId: other.id },
      ExternalCloseReason.OPTED_OUT,
      args.actorId
    );
  }
  await notifyAdmins({
    kind: 'OPT_OUT',
    title: `${board.displayName ?? board.boardKey} opted out`,
    message: `${purged} record(s) purged${hidden ? ' and its company page hidden' : ''}${others.length ? `, ${others.length} other board(s) stopped` : ''}${blocked ? '; the employer is blocked across every source' : ''}.`,
    link: `/super-admin/external-jobs/notices?boardId=${board.id}`,
  });
}

/**
 * An employer opts out by domain or by company (the /bot form, or a request
 * a super-admin actions), with or without a board: every board on the
 * domain opts out; the employer's unclaimed companies have their records
 * purged and their pages hidden; the domain, or the name of a company
 * without one, is blocked across every source.
 */
export async function optOutEmployer(args: {
  domain?: string | null;
  companyIds?: string[];
  channel: NoticeChannel;
  actorId?: string | null;
  reason?: string | null;
  evidence?: Record<string, unknown> | null;
}): Promise<{ boards: number; companies: number; purged: number }> {
  const domain = args.domain?.trim().toLowerCase() || null;
  const companyIds = [...new Set(args.companyIds ?? [])];
  const boards = domain
    ? await prisma.jobSourceBoard.findMany({
        where: {
          status: { notIn: [JobBoardStatus.OPTED_OUT, JobBoardStatus.DEAD] },
          OR: [{ primaryDomain: domain }, { company: { primaryDomain: domain } }],
        },
        select: { id: true },
      })
    : [];
  for (const board of boards) {
    // Opting out one board stops the employer's others, which may be later in this list.
    const current = await prisma.jobSourceBoard.findUnique({
      where: { id: board.id },
      select: { status: true },
    });
    if (current?.status === JobBoardStatus.OPTED_OUT) continue;
    await optOutBoard({
      boardId: board.id,
      channel: args.channel,
      actorId: args.actorId,
      reason: args.reason,
      evidence: args.evidence,
    });
  }
  if (domain) await blockEmployer(domain, args.channel, args.actorId);
  // The employer's unclaimed companies: on the domain, or picked by the super-admin.
  const match: Prisma.CompanyProfileWhereInput[] = [];
  if (companyIds.length) match.push({ id: { in: companyIds } });
  if (domain) {
    match.push({ primaryDomain: domain });
    match.push({ aliases: { some: { kind: 'DOMAIN', value: domain } } });
  }
  const companies = match.length
    ? await prisma.companyProfile.findMany({
        where: { ...UNCLAIMED_EMPLOYER, OR: match },
        select: { id: true, companyName: true },
      })
    : [];
  let purged = 0;
  if (companies.length) {
    const ids = companies.map((c) => c.id);
    purged = await purgeRecords(
      { companyId: { in: ids } },
      ExternalCloseReason.OPTED_OUT,
      args.actorId
    );
    await hideOptedOutCompanies({ id: { in: ids } });
    await clearOptedOutImages(ids, args.actorId);
    for (const c of companies) await blockCompany(c.id, args.channel, args.actorId);
    if (boards.length === 0) {
      const more = companies.length > 1 ? ` and ${companies.length - 1} more` : '';
      await notifyAdmins({
        kind: 'OPT_OUT',
        title: `${companies[0].companyName}${more} opted out`,
        message: `${purged} record(s) purged and the company page hidden; the employer is blocked across every source.`,
        link: '/super-admin/external-jobs/notices?tab=requests',
      });
    }
  }
  return { boards: boards.length, companies: companies.length, purged };
}

/** The employer consents: the board becomes EMPLOYER_CONSENT (full text, JobPosting markup) and goes live. */
export async function consentBoard(args: {
  boardId: string;
  channel: NoticeChannel;
  actorId?: string | null;
  reason?: string | null;
  evidence?: Record<string, unknown> | null;
  noticeId?: string | null;
}): Promise<void> {
  const board = await prisma.jobSourceBoard.findUnique({ where: { id: args.boardId } });
  if (!board) throw new AppError('Board not found', 404);
  if (board.status === JobBoardStatus.OPTED_OUT && args.channel !== 'CONSOLE') {
    throw new AppError('This board opted out; a super-admin can record a new consent', 409);
  }
  const now = new Date();
  await prisma.jobSourceBoard.update({
    where: { id: board.id },
    data: {
      legalBasis: JobSourceLegalBasis.EMPLOYER_CONSENT,
      consentAt: now,
      consentBy: args.actorId ?? args.channel,
      status: JobBoardStatus.ACTIVE,
      optedOutAt: null,
      nextRunAt: now,
    },
  });
  if (args.noticeId) {
    await prisma.employerNotice.update({
      where: { id: args.noticeId },
      data: { status: EmployerNoticeStatus.CONSENTED, consentedAt: now },
    });
  }
  if (board.status === JobBoardStatus.OPTED_OUT) {
    // Undo the opt-out: the block on the employer, and its hidden company page.
    if (board.primaryDomain) {
      await prisma.ingestBlocklist.deleteMany({
        where: {
          type: IngestBlocklistType.EMPLOYER_OPT_OUT,
          value: board.primaryDomain.toLowerCase(),
        },
      });
    }
    if (board.companyId) {
      await unblockCompany(board.companyId);
      await showConsentedCompany(board.companyId);
    }
  }
  await addEvent({
    noticeId: args.noticeId,
    boardId: board.id,
    type:
      args.channel === 'CONSOLE'
        ? EmployerNoticeEventType.MANUAL_OPT_IN
        : EmployerNoticeEventType.CONSENT,
    channel: args.channel,
    actorId: args.actorId,
    reason: args.reason,
    evidence: args.evidence,
  });
  // Consent lifts the public-API restrictions: the jobs' search documents
  // follow now, their pages on the ingest worker (applyConsentToLiveJobs).
  const live = await prisma.externalJobLink.findMany({
    where: { boardId: board.id, jobPostId: { not: null } },
    select: { jobPostId: true },
  });
  const { resyncJobs } = await import('../search-resync');
  await resyncJobs(live.map((l) => l.jobPostId!));
  await ingestItemsQueue.add(
    'consented',
    { boardId: board.id },
    { jobId: `consented-${board.id}-${now.getTime()}` }
  );
}

/** A company page hidden by an opt-out, shown again after the employer's consent. */
async function showConsentedCompany(companyId: string): Promise<void> {
  const company = await prisma.companyProfile.findFirst({
    where: {
      id: companyId,
      origin: CompanyOrigin.EXTERNAL,
      claimStatus: CompanyClaimStatus.UNCLAIMED,
      publicSearchable: false,
    },
    select: { id: true, slug: true },
  });
  if (!company) return;
  await prisma.companyProfile.update({
    where: { id: company.id },
    data: { publicSearchable: true, seoIndexable: true },
  });
  await bumpTags([SEARCH_TAGS.employers, ...(company.slug ? [companySlugTag(company.slug)] : [])]);
  const { queueIndexNow } = await import('../seo/ramp');
  await queueIndexNow([companyUrl(company.slug)]);
}

/**
 * After consent (the ingest-items worker): the board's live jobs take the
 * full description and the JobPosting markup the consent allows.
 */
export async function applyConsentToLiveJobs(boardId: string): Promise<number> {
  const board = await prisma.jobSourceBoard.findUnique({ where: { id: boardId } });
  if (!board || board.legalBasis !== JobSourceLegalBasis.EMPLOYER_CONSENT) return 0;
  const { loadSource, policiesFor } = await import('../runner/context');
  const source = await loadSource(board.sourceId);
  if (!source) return 0;
  const { getGlobalSettings } = await import('../policy/global-settings');
  const settings = await getGlobalSettings();
  const { policy, fields } = await policiesFor(source, board, settings);
  const { normalisedOf } = await import('../warehouse/actions');
  const { reconsiderSeoMode } = await import('../seo/ramp');
  const links = await prisma.externalJobLink.findMany({
    where: {
      boardId,
      state: { in: [ExternalJobState.ACTIVE, ExternalJobState.HIDDEN_TEMP] },
      jobPostId: { not: null },
    },
  });
  let updated = 0;
  for (const link of links) {
    const job = normalisedOf(link);
    if (!job || !link.jobPostId) continue;
    await applyToLiveJob({ link, job, fields });
    await reconsiderSeoMode({
      jobPostId: link.jobPostId,
      policy,
      sourceId: source.id,
      settings,
      job: {
        descriptionText: job.descriptionText,
        flags: link.flags,
        companyResolved: Boolean(link.companyId),
        qualityScore: link.qualityScore,
        scamScore: link.scamScore,
      },
      official: source.category === JobSourceCategory.GOVERNMENT,
    });
    updated++;
  }
  logger.info(`Consent applied to ${updated} live job(s) on board ${boardId}`);
  return updated;
}

/** Lengthen or shorten a board's notice period (by days; negative shortens). */
export async function changeNoticePeriod(
  boardId: string,
  days: number,
  actorId: string,
  reason?: string
): Promise<Date | null> {
  const board = await prisma.jobSourceBoard.findUnique({ where: { id: boardId } });
  if (!board || board.status !== JobBoardStatus.NOTICE_PERIOD) {
    throw new AppError('The board is not in its notice period', 409);
  }
  const base = board.noticePeriodEndsAt ?? new Date();
  const ends = new Date(Math.max(Date.now(), base.getTime() + days * 86_400_000));
  await prisma.jobSourceBoard.update({
    where: { id: boardId },
    data: { noticePeriodEndsAt: ends },
  });
  await prisma.employerNotice.updateMany({
    where: { boardId, status: { in: [EmployerNoticeStatus.SENT, EmployerNoticeStatus.DELIVERED] } },
    data: { noticePeriodEndsAt: ends },
  });
  await addEvent({
    boardId,
    type:
      days >= 0
        ? EmployerNoticeEventType.PERIOD_EXTENDED
        : EmployerNoticeEventType.PERIOD_SHORTENED,
    channel: 'CONSOLE',
    actorId,
    reason: reason ?? `${days >= 0 ? '+' : ''}${days} days`,
  });
  return ends;
}

/** Change a board's contact and resend its notice. */
export async function changeContactAndResend(
  boardId: string,
  contact: string | null,
  actorId: string
): Promise<string> {
  if (contact) {
    await prisma.jobSourceBoard.update({
      where: { id: boardId },
      data: { noticeContact: contact.trim().toLowerCase() },
    });
    await addEvent({
      boardId,
      type: EmployerNoticeEventType.CONTACT_CHANGED,
      channel: 'CONSOLE',
      actorId,
      reason: contact,
    });
  }
  const id = await createNotice(boardId, actorId);
  await addEvent({
    noticeId: id,
    boardId,
    type: EmployerNoticeEventType.RESENT,
    channel: 'CONSOLE',
    actorId,
  });
  return id;
}
