import type { Prisma } from '@prisma/client';
import { HiringEnquiryStatus, NotificationType, Role, type HiringEnquiry } from '@prisma/client';
import { prisma } from '../config/prisma';
import { env } from '../config/env';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { listOrderBy, type ListSort } from '../utils/list-sort';
import { notificationService } from './notification.service';
import { emailService } from './email.service';
import { can } from './permission.service';
import { workItem } from './staff-work-items';
import { getSupportSettings, addBusinessMinutes } from './support-settings.service';
import { enquiryCompanyInsight, findCompanyByDomain } from './support-insight.service';
import { officialDomainOf, emailDomainOf, isDisposableDomain } from '../utils/email-domain';
import { cleanLine, stripTags, sanitizeRichHtml, isBlankHtml, excerpt } from '../utils/rich-text';
import { scrubOwnUrl, scrubAnyUrl } from '../utils/url-scrub';
import { describeUserAgent } from '../utils/user-agent';
import { hiringEnquiryReceivedWhatsapp } from '../templates/whatsapp';
import {
  hiringEnquiryReceived,
  hiringEnquiryNewAdmin,
  hiringEnquiryAssigned,
  hiringEnquiryFollowUpDue,
  hiringEnquiryMessage,
} from '../templates/email/hiring-enquiry';

/**
 * Hiring enquiries
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Employers asking Hire Adda to help them hire, from the employer-facing
 * contact forms, the /hiring-enquiry page, or a support ticket an agent
 * converts. They are sales conversations, so they live apart from tickets
 * (helpdesk plan D6): numbered HE-000001, with a pipeline, an owner, a
 * first-contact target, follow-ups, notes, a call log and emails.
 *
 * Candidates are never offered the form; a signed-in candidate is refused
 * here too.
 */

export const ENQUIRY_SERVICES = [
  'JOB_POSTING',
  'CV_DATABASE',
  'ASSISTED_HIRING',
  'BULK_HIRING',
  'CAMPUS_HIRING',
  'EMPLOYER_BRANDING',
  'VENDOR_CONNECT',
  'OTHER',
] as const;
export const ENQUIRY_TIMELINES = [
  'IMMEDIATE',
  'WITHIN_MONTH',
  'WITHIN_QUARTER',
  'EXPLORING',
] as const;
export const ENQUIRY_WORK_MODES = ['ONSITE', 'HYBRID', 'REMOTE', 'MIXED'] as const;
export const ENQUIRY_EXPERIENCE = [
  'FRESHER',
  'JUNIOR',
  'MID',
  'SENIOR',
  'LEADERSHIP',
  'MIXED',
] as const;
export const COMPANY_SIZES = ['1-10', '11-50', '51-200', '201-500', '501-1000', '1000+'] as const;

const SERVICE_LABEL: Record<string, string> = {
  JOB_POSTING: 'Job posting',
  CV_DATABASE: 'Resume database',
  ASSISTED_HIRING: 'Assisted hiring',
  BULK_HIRING: 'Bulk hiring',
  CAMPUS_HIRING: 'Campus hiring',
  EMPLOYER_BRANDING: 'Employer branding',
  VENDOR_CONNECT: 'Recruitment partners (Vendor Connect)',
  OTHER: 'Other',
};
const TIMELINE_LABEL: Record<string, string> = {
  IMMEDIATE: 'Immediately',
  WITHIN_MONTH: 'Within a month',
  WITHIN_QUARTER: 'Within 3 months',
  EXPLORING: 'Just exploring',
};
const WINDOW_LABEL: Record<string, string> = {
  MORNING: 'Morning',
  AFTERNOON: 'Afternoon',
  EVENING: 'Evening',
  ANYTIME: 'Any time',
};
const STATUS_LABEL: Record<HiringEnquiryStatus, string> = {
  NEW: 'New',
  CONTACTED: 'Contacted',
  QUALIFIED: 'Qualified',
  PROPOSAL_SENT: 'Proposal sent',
  WON: 'Won',
  LOST: 'Lost',
  SPAM: 'Spam',
};
const CLOSED: HiringEnquiryStatus[] = [
  HiringEnquiryStatus.WON,
  HiringEnquiryStatus.LOST,
  HiringEnquiryStatus.SPAM,
];
const NUMBER_LOCK_KEY = 'hiring-enquiry-number';

export interface EnquiryInput {
  contactName: string;
  email: string;
  phone: string;
  designation?: string | null;
  companyName: string;
  companyWebsite?: string | null;
  companySize?: string | null;
  industry?: string | null;
  hiringFor: string;
  positions?: number | null;
  locations?: string[];
  timeline?: string | null;
  workMode?: string | null;
  experienceLevel?: string | null;
  budgetRange?: string | null;
  services?: string[];
  message?: string | null;
  preferredContact?: string | null;
  callbackWindow?: string | null;
  context?: {
    surface?: string | null;
    context?: string | null;
    pageUrl?: string | null;
    pageTitle?: string | null;
    previousUrl?: string | null;
    referrer?: string | null;
    client?: Record<string, unknown> | null;
    userAgent?: string | null;
    ip?: string | null;
  };
}

/** One enquiry's columns, cleaned, ready to insert. */
interface EnquiryData {
  contactName: string;
  email: string;
  phone: string | null;
  designation: string | null;
  companyName: string;
  companyWebsite: string | null;
  companySize: string | null;
  industry: string | null;
  hiringFor: string;
  positions: number | null;
  locations: string[];
  timeline: string | null;
  workMode: string | null;
  experienceLevel: string | null;
  budgetRange: string | null;
  services: string[];
  message: string | null;
  preferredContact: string | null;
  callbackWindow: string | null;
  emailDomain: string | null;
  sourceSurface: string | null;
  sourceContext: string | null;
  sourceUrl: string | null;
  sourcePageTitle: string | null;
  previousUrl: string | null;
  referrer: string | null;
  clientMeta?: Prisma.InputJsonValue;
}

export interface EnquiryActor {
  id: string;
  name: string;
  email?: string | null;
}

function validationError(field: string, message: string): AppError {
  const err = new AppError(message, 400, 'VALIDATION_ERROR') as AppError & { details?: unknown };
  err.details = [{ field, message, code: 'custom' }];
  return err;
}

const pick = <T extends string>(v: string | null | undefined, allowed: readonly T[]): T | null =>
  v && (allowed as readonly string[]).includes(v) ? (v as T) : null;

const nameOf = (u: { firstName: string | null; lastName: string | null; email: string }) =>
  [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email;

const frontend = () => env.FRONTEND_URL.replace(/\/+$/, '');

function whenLabel(d: Date): string {
  return (
    new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(d) + ' IST'
  );
}

/**
 * 0–100: how promising the lead looks on arrival. Work email, an existing
 * employer account, a website, the size and urgency of the need and a way
 * to call back all count; a throwaway inbox counts for nothing.
 */
export function scoreLead(e: {
  email: string;
  userId: string | null;
  companyWebsite: string | null;
  positions: number | null;
  timeline: string | null;
  phone: string | null;
  services: string[];
  message: string | null;
  knownCompany: boolean;
}): number {
  const domain = emailDomainOf(e.email);
  if (isDisposableDomain(domain)) return 0;
  let score = 0;
  if (officialDomainOf(e.email)) score += 25;
  if (e.userId) score += 15;
  if (e.knownCompany) score += 5;
  if (e.companyWebsite) score += 10;
  if ((e.positions ?? 0) >= 10) score += 15;
  else if ((e.positions ?? 0) >= 3) score += 8;
  if (e.timeline === 'IMMEDIATE') score += 15;
  else if (e.timeline === 'WITHIN_MONTH') score += 8;
  if (e.phone) score += 5;
  if (e.services.length >= 2) score += 5;
  if ((e.message ?? '').length > 80) score += 5;
  return Math.min(100, score);
}

class HiringEnquiryService {
  private async allocateNumber(tx: Prisma.TransactionClient): Promise<string> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${NUMBER_LOCK_KEY}))`;
    const rows = await tx.$queryRaw<Array<{ max: number | null }>>`
      SELECT MAX(CAST(SUBSTRING("enquiryNumber" FROM 4) AS INTEGER)) AS max
      FROM "HiringEnquiry" WHERE "enquiryNumber" ~ '^HE-[0-9]+$'`;
    return `HE-${String(Number(rows[0]?.max ?? 0) + 1).padStart(6, '0')}`;
  }

  /** Admins who look after enquiries: support.enquiries.view, and super-admins. */
  private async teamMembers(): Promise<
    Array<{ id: string; email: string; firstName: string | null }>
  > {
    const admins = await prisma.user.findMany({
      where: { role: { in: [Role.ADMIN, Role.SUPER_ADMIN] }, isActive: true, isSuspended: false },
      select: { id: true, email: true, firstName: true, role: true },
    });
    const ok = await Promise.all(
      admins.map((a) =>
        a.role === Role.SUPER_ADMIN
          ? true
          : can(a.id, a.role, 'support.enquiries.view').catch(() => false)
      )
    );
    return admins.filter((_, i) => ok[i]).map(({ role: _r, ...a }) => a);
  }

  private cleanWebsite(value: string | null | undefined): string | null {
    let website = value ? cleanLine(value, 200) : null;
    if (!website) return null;
    if (!/^https?:\/\//i.test(website)) website = `https://${website}`;
    try {
      const u = new URL(website);
      if (!u.hostname.includes('.')) throw new Error('host');
      return u.toString();
    } catch {
      throw validationError('companyWebsite', 'Enter a valid website');
    }
  }

  private cleanPositions(value: number | null | undefined): number | null {
    return typeof value === 'number' && Number.isFinite(value)
      ? Math.max(1, Math.min(100_000, Math.round(value)))
      : null;
  }

  /** People who can own an enquiry (the owner picker). */
  async listTeam() {
    const team = await this.teamMembers();
    const users = await prisma.user.findMany({
      where: { id: { in: team.map((t) => t.id) } },
      select: { id: true, firstName: true, lastName: true, email: true },
      orderBy: [{ firstName: 'asc' }, { email: 'asc' }],
    });
    return users;
  }

  private clean(input: EnquiryInput): EnquiryData {
    const contactName = cleanLine(input.contactName, 100);
    const email = cleanLine(input.email, 254).toLowerCase();
    const phone = cleanLine(input.phone, 32);
    const companyName = cleanLine(input.companyName, 150);
    const hiringFor = cleanLine(stripTags(input.hiringFor), 500);
    if (contactName.length < 2) throw validationError('contactName', 'Enter your name');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw validationError('email', 'Enter a valid email');
    }
    if (!/^\+?[\d\s()-]{7,20}$/.test(phone)) {
      throw validationError('phone', 'Enter a valid phone number');
    }
    if (companyName.length < 2) throw validationError('companyName', 'Enter your company name');
    if (hiringFor.length < 3) {
      throw validationError('hiringFor', 'Tell us which roles you are hiring for');
    }
    const website = this.cleanWebsite(input.companyWebsite);
    const positions = this.cleanPositions(input.positions);
    const ctx = input.context ?? {};
    const ua = ctx.userAgent ? ctx.userAgent.slice(0, 512) : null;
    const uaInfo = describeUserAgent(ua);
    const client: Record<string, string> = {};
    for (const key of ['locale', 'timezone', 'viewport', 'screen', 'platform']) {
      const v = ctx.client?.[key];
      if (typeof v === 'string' || typeof v === 'number') client[key] = cleanLine(String(v), 80);
    }
    const slug = (v: string | null | undefined) =>
      v && /^[a-z0-9][a-z0-9-]{0,59}$/.test(v) ? v : null;
    return {
      contactName,
      email,
      phone,
      designation: input.designation ? cleanLine(input.designation, 100) || null : null,
      companyName,
      companyWebsite: website,
      companySize: pick(input.companySize, COMPANY_SIZES),
      industry: input.industry ? cleanLine(input.industry, 100) || null : null,
      hiringFor,
      positions,
      locations: Array.from(
        new Set((input.locations ?? []).map((l) => cleanLine(l, 80)).filter(Boolean))
      ).slice(0, 10),
      timeline: pick(input.timeline, ENQUIRY_TIMELINES),
      workMode: pick(input.workMode, ENQUIRY_WORK_MODES),
      experienceLevel: pick(input.experienceLevel, ENQUIRY_EXPERIENCE),
      budgetRange: input.budgetRange ? cleanLine(input.budgetRange, 60) || null : null,
      services: Array.from(
        new Set(
          (input.services ?? []).filter((s) => (ENQUIRY_SERVICES as readonly string[]).includes(s))
        )
      ),
      message: input.message ? stripTags(input.message).slice(0, 3000) || null : null,
      preferredContact: pick(input.preferredContact, ['EMAIL', 'PHONE', 'WHATSAPP'] as const),
      callbackWindow: pick(input.callbackWindow, [
        'MORNING',
        'AFTERNOON',
        'EVENING',
        'ANYTIME',
      ] as const),
      emailDomain: officialDomainOf(email),
      sourceSurface: slug(ctx.surface),
      sourceContext: slug(ctx.context),
      sourceUrl: scrubOwnUrl(stripTags(ctx.pageUrl)),
      sourcePageTitle: ctx.pageTitle ? cleanLine(ctx.pageTitle, 200) : null,
      previousUrl: scrubOwnUrl(stripTags(ctx.previousUrl)),
      referrer: scrubAnyUrl(stripTags(ctx.referrer)),
      clientMeta: {
        ...client,
        ...(ua ? { userAgent: ua } : {}),
        ...(uaInfo ? { browser: uaInfo.label, device: uaInfo.device, os: uaInfo.os } : {}),
        ...(ctx.ip ? { ip: ctx.ip.slice(0, 64) } : {}),
      } as Prisma.InputJsonValue,
    };
  }

  /**
   * From a form. `requester` is the signed-in user, if any. `skipWhatsappReceipt`
   * is for forms that already answer on WhatsApp themselves (the WhatsApp hiring
   * enquiry form replies in the chat), so the employer isn't told twice.
   */
  async create(
    input: EnquiryInput,
    requester: { id: string; role: Role } | null,
    opts: { skipWhatsappReceipt?: boolean } = {}
  ) {
    if (requester?.role === Role.CANDIDATE) {
      throw new AppError(
        'Hiring enquiries are for employers. Sign in with an employer account, or write to support.',
        403,
        'EMPLOYERS_ONLY'
      );
    }
    const data = this.clean(input);
    return this.insert(
      data,
      requester?.role === Role.EMPLOYER ? requester.id : null,
      null,
      null,
      opts
    );
  }

  /** From a support ticket that was really a hiring enquiry. */
  async createFromTicket(
    ticket: {
      id: string;
      ticketNumber: string;
      userId: string | null;
      name: string;
      email: string;
      phone: string | null;
      subject: string;
      description: string;
      context: {
        surface: string | null;
        context: string | null;
        pageUrl: string | null;
        pageTitle: string | null;
        previousUrl: string | null;
        referrer: string | null;
        clientMeta: Prisma.JsonValue | null;
      };
    },
    actor: EnquiryActor
  ) {
    if (!ticket.email) {
      throw new AppError('The ticket has no email to follow up on', 400, 'NO_EMAIL');
    }
    const user = ticket.userId
      ? await prisma.user.findUnique({
          where: { id: ticket.userId },
          select: { role: true, companyProfile: { select: { companyName: true, website: true } } },
        })
      : null;
    const domain = officialDomainOf(ticket.email);
    const data: EnquiryData = {
      contactName: cleanLine(ticket.name, 100) || ticket.email,
      email: ticket.email.toLowerCase(),
      phone: ticket.phone || null,
      designation: null,
      companyName:
        user?.companyProfile?.companyName && user.companyProfile.companyName !== 'My Company'
          ? user.companyProfile.companyName
          : (domain ?? 'Unknown company'),
      companyWebsite: user?.companyProfile?.website ?? null,
      companySize: null,
      industry: null,
      hiringFor: cleanLine(ticket.subject, 500),
      positions: null,
      locations: [],
      timeline: null,
      workMode: null,
      experienceLevel: null,
      budgetRange: null,
      services: [],
      message: ticket.description.slice(0, 3000),
      preferredContact: ticket.phone ? 'PHONE' : 'EMAIL',
      callbackWindow: null,
      emailDomain: domain,
      sourceSurface: ticket.context.surface,
      sourceContext: ticket.context.context,
      sourceUrl: ticket.context.pageUrl,
      sourcePageTitle: ticket.context.pageTitle,
      previousUrl: ticket.context.previousUrl,
      referrer: ticket.context.referrer,
      clientMeta: (ticket.context.clientMeta ?? undefined) as Prisma.InputJsonValue | undefined,
    };
    return this.insert(
      data,
      user?.role === Role.EMPLOYER ? ticket.userId : null,
      { ticketId: ticket.id, ticketNumber: ticket.ticketNumber },
      actor
    );
  }

  private async insert(
    data: EnquiryData,
    userId: string | null,
    fromTicket: { ticketId: string; ticketNumber: string } | null,
    actor: EnquiryActor | null,
    opts: { skipWhatsappReceipt?: boolean } = {}
  ) {
    const settings = await getSupportSettings();
    const company = data.emailDomain
      ? await findCompanyByDomain(data.emailDomain).catch(() => null)
      : null;
    // The company the employer works in (theirs, or their team's)
    const ownCompany = userId
      ? await (
          await import('./employer-context.service')
        ).findAccessibleCompany(userId, { id: true })
      : null;
    const leadScore = scoreLead({
      email: data.email,
      userId,
      companyWebsite: data.companyWebsite,
      positions: data.positions,
      timeline: data.timeline,
      phone: data.phone,
      services: data.services,
      message: data.message,
      knownCompany: !!company,
    });
    let assignee: string | null = actor?.id ?? settings.enquiries.defaultAssigneeId;
    if (assignee) {
      const ok = await prisma.user.findFirst({
        where: { id: assignee, role: { in: [Role.ADMIN, Role.SUPER_ADMIN] }, isActive: true },
        select: { id: true },
      });
      if (!ok) assignee = null;
    }
    const now = new Date();
    const firstContactDueAt = addBusinessMinutes(
      now,
      Math.round(settings.enquiries.firstContactHours * 60),
      settings.businessHours
    );

    const enquiry = await prisma.$transaction(async (tx) => {
      const enquiryNumber = await this.allocateNumber(tx);
      const row = await tx.hiringEnquiry.create({
        data: {
          ...data,
          enquiryNumber,
          userId,
          companyProfileId: ownCompany?.id ?? company?.id ?? null,
          leadScore,
          assignedToId: assignee,
          firstContactDueAt,
          convertedFromTicketId: fromTicket?.ticketId ?? null,
        },
      });
      await tx.hiringEnquiryActivity.create({
        data: {
          enquiryId: row.id,
          actorId: actor?.id ?? null,
          type: fromTicket ? 'CONVERTED' : 'CREATED',
          body: fromTicket
            ? `Turned into an enquiry from support ticket ${fromTicket.ticketNumber}`
            : 'Enquiry received',
          metadata: fromTicket ? { ticketId: fromTicket.ticketId } : undefined,
        },
      });
      return row;
    });

    const contactTime = `within ${settings.enquiries.firstContactHours} business hour${settings.enquiries.firstContactHours === 1 ? '' : 's'}`;
    const received = hiringEnquiryReceived({
      name: enquiry.contactName.split(/\s+/)[0],
      enquiryNumber: enquiry.enquiryNumber,
      companyName: enquiry.companyName,
      hiringFor: enquiry.hiringFor,
      contactTime,
      callback: enquiry.phone
        ? {
            phone: enquiry.phone,
            window: enquiry.callbackWindow ? WINDOW_LABEL[enquiry.callbackWindow] : null,
          }
        : null,
      pricingUrl: `${frontend()}/pricing/employer`,
    });
    emailService
      .sendEmail({
        to: enquiry.email,
        subject: received.subject,
        html: received.html,
        text: received.text,
      })
      .catch((e) => logger.warn(`Hiring enquiry receipt failed: ${(e as Error).message}`));
    // A signed-in employer also hears on WhatsApp (verified number and their
    // WhatsApp setting permitting); a guest's phone carries no WhatsApp consent
    if (userId && !opts.skipWhatsappReceipt) {
      notificationService
        .sendWhatsappTemplate(
          userId,
          hiringEnquiryReceivedWhatsapp(
            enquiry.contactName.split(/\s+/)[0],
            enquiry.enquiryNumber,
            `${frontend()}/employer/help`
          ),
          { category: 'hiring_enquiry', method: 'hiringEnquiryReceived' }
        )
        .catch(() => {});
    }
    this.alertTeam(enquiry, settings.enquiries.extraEmails).catch((e) =>
      logger.warn(`Hiring enquiry alert failed: ${(e as Error).message}`)
    );
    if (assignee && assignee !== actor?.id) {
      this.notifyAssignee(enquiry.id, assignee, null).catch(() => {});
    }
    return enquiry;
  }

  private async alertTeam(enquiry: HiringEnquiry, extraEmails: string[]) {
    const tmpl = hiringEnquiryNewAdmin({
      enquiryNumber: enquiry.enquiryNumber,
      companyName: enquiry.companyName,
      contactName: enquiry.contactName,
      email: enquiry.email,
      phone: enquiry.phone,
      hiringFor: enquiry.hiringFor,
      positions: enquiry.positions,
      timeline: enquiry.timeline ? TIMELINE_LABEL[enquiry.timeline] : null,
      services: enquiry.services.map((s) => SERVICE_LABEL[s] ?? s),
      leadScore: enquiry.leadScore,
      sourceLabel:
        [enquiry.sourceSurface, enquiry.sourceContext].filter(Boolean).join(' · ') || 'Website',
      enquiryId: enquiry.id,
    });
    const team = enquiry.assignedToId
      ? await prisma.user.findMany({
          where: { id: enquiry.assignedToId },
          select: { id: true, email: true },
        })
      : await this.teamMembers();
    for (const m of team) {
      notificationService
        .send({
          userId: m.id,
          title: `New hiring enquiry: ${enquiry.companyName}`,
          message: `${enquiry.contactName} wants help hiring ${enquiry.hiringFor}`.slice(0, 200),
          type: NotificationType.INFO,
          category: 'hiring_enquiry',
          link: `/super-admin/hiring-enquiries/${enquiry.id}`,
          metadata: workItem('hiring-enquiry', enquiry.id, 'new'),
          channels: ['in_app', 'fcm', 'web_push', 'email'],
          emailOptions: { to: m.email, ...tmpl },
        })
        .catch(() => {});
    }
    const known = new Set(team.map((t) => t.email.toLowerCase()));
    for (const to of extraEmails) {
      if (!known.has(to.toLowerCase())) {
        emailService
          .sendEmail({ to, subject: tmpl.subject, html: tmpl.html, text: tmpl.text })
          .catch(() => {});
      }
    }
  }

  private async notifyAssignee(enquiryId: string, adminId: string, assignedBy: string | null) {
    const [enquiry, admin] = await Promise.all([
      prisma.hiringEnquiry.findUnique({ where: { id: enquiryId } }),
      prisma.user.findUnique({
        where: { id: adminId },
        select: { id: true, email: true, firstName: true },
      }),
    ]);
    if (!enquiry || !admin) return;
    const tmpl = hiringEnquiryAssigned({
      agentName: admin.firstName,
      enquiryNumber: enquiry.enquiryNumber,
      companyName: enquiry.companyName,
      contactName: enquiry.contactName,
      assignedBy,
      enquiryId,
    });
    await notificationService.send({
      userId: admin.id,
      title: `Hiring enquiry assigned to you: ${enquiry.companyName}`,
      message: `${enquiry.enquiryNumber} · ${enquiry.contactName}`,
      type: NotificationType.INFO,
      category: 'hiring_enquiry',
      link: `/super-admin/hiring-enquiries/${enquiryId}`,
      metadata: workItem('hiring-enquiry', enquiryId, 'assigned'),
      channels: ['in_app', 'fcm', 'web_push', 'email'],
      emailOptions: { to: admin.email, ...tmpl },
    });
  }

  // ── Reading ──

  async list(filters: {
    page?: number;
    limit?: number;
    status?: HiringEnquiryStatus | 'OPEN';
    assignedToId?: string;
    search?: string;
    service?: string;
    timeline?: string;
    followUp?: 'due';
    sort?: 'created' | 'score' | 'followUp' | 'updated';
    /** A column picked in the table header; it wins over `sort` */
    columnSort?: ListSort;
    actorId: string;
  }) {
    const page = Math.max(1, filters.page || 1);
    const limit = Math.min(100, Math.max(1, filters.limit || 20));
    const and: Prisma.HiringEnquiryWhereInput[] = [];
    if (filters.status === 'OPEN') and.push({ status: { notIn: CLOSED } });
    else if (filters.status) and.push({ status: filters.status });
    if (filters.assignedToId === 'unassigned') and.push({ assignedToId: null });
    else if (filters.assignedToId === 'me') and.push({ assignedToId: filters.actorId });
    else if (filters.assignedToId) and.push({ assignedToId: filters.assignedToId });
    if (filters.service) and.push({ services: { has: filters.service } });
    if (filters.timeline) and.push({ timeline: filters.timeline });
    if (filters.followUp === 'due') {
      and.push({ status: { notIn: CLOSED }, followUpAt: { lte: new Date() } });
    }
    const search = filters.search?.trim().slice(0, 100);
    if (search) {
      and.push({
        OR: [
          { enquiryNumber: { contains: search, mode: 'insensitive' } },
          { companyName: { contains: search, mode: 'insensitive' } },
          { contactName: { contains: search, mode: 'insensitive' } },
          { email: { contains: search, mode: 'insensitive' } },
          { phone: { contains: search } },
          { hiringFor: { contains: search, mode: 'insensitive' } },
        ],
      });
    }
    const where: Prisma.HiringEnquiryWhereInput = and.length ? { AND: and } : {};
    const usual: Prisma.HiringEnquiryOrderByWithRelationInput[] =
      filters.sort === 'score'
        ? [{ leadScore: 'desc' }, { createdAt: 'desc' }]
        : filters.sort === 'followUp'
          ? [{ followUpAt: { sort: 'asc', nulls: 'last' } }]
          : filters.sort === 'updated'
            ? [{ updatedAt: 'desc' }]
            : [{ createdAt: 'desc' }];
    const orderBy = listOrderBy<Prisma.HiringEnquiryOrderByWithRelationInput>(
      filters.columnSort,
      {
        enquiryNumber: (o) => ({ enquiryNumber: o }),
        companyName: (o) => ({ companyName: o }),
        hiringFor: (o) => ({ hiringFor: o }),
        status: (o) => ({ status: o }),
        leadScore: (o) => ({ leadScore: o }),
        owner: (o) => [{ assignedTo: { firstName: o } }, { assignedTo: { lastName: o } }],
        followUpAt: (o) => ({ followUpAt: { sort: o, nulls: 'last' } }),
        createdAt: (o) => ({ createdAt: o }),
        updatedAt: (o) => ({ updatedAt: o }),
      },
      usual,
      (o) => ({ id: o })
    );
    const [items, total] = await Promise.all([
      prisma.hiringEnquiry.findMany({
        where,
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
        include: {
          assignedTo: { select: { id: true, firstName: true, lastName: true } },
          companyProfile: {
            select: { id: true, companyName: true, logo: true, isVerified: true, slug: true },
          },
          _count: { select: { activities: true } },
        },
      }),
      prisma.hiringEnquiry.count({ where }),
    ]);
    return {
      items: items.map(({ clientMeta: _c, ...e }) => e),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      hasMore: page * limit < total,
    };
  }

  async stats() {
    const [byStatus, unassigned, dueFollowUps, overdueFirstContact, last30, won30] =
      await Promise.all([
        prisma.hiringEnquiry.groupBy({ by: ['status'], _count: { id: true } }),
        prisma.hiringEnquiry.count({ where: { assignedToId: null, status: { notIn: CLOSED } } }),
        prisma.hiringEnquiry.count({
          where: { status: { notIn: CLOSED }, followUpAt: { lte: new Date() } },
        }),
        prisma.hiringEnquiry.count({
          where: { status: HiringEnquiryStatus.NEW, firstContactDueAt: { lt: new Date() } },
        }),
        prisma.hiringEnquiry.count({
          where: { createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) } },
        }),
        prisma.hiringEnquiry.count({
          where: {
            status: HiringEnquiryStatus.WON,
            closedAt: { gte: new Date(Date.now() - 30 * 86_400_000) },
          },
        }),
      ]);
    const contacted = await prisma.hiringEnquiry.findMany({
      where: { firstContactedAt: { not: null } },
      select: { createdAt: true, firstContactedAt: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    const avgFirstContactHours = contacted.length
      ? Math.round(
          (contacted.reduce(
            (s, e) => s + (e.firstContactedAt!.getTime() - e.createdAt.getTime()),
            0
          ) /
            contacted.length /
            3_600_000) *
            10
        ) / 10
      : null;
    const counts = Object.fromEntries(byStatus.map((s) => [s.status, s._count.id])) as Partial<
      Record<HiringEnquiryStatus, number>
    >;
    const won = counts.WON ?? 0;
    const lost = counts.LOST ?? 0;
    return {
      byStatus: Object.keys(STATUS_LABEL).map((status) => ({
        status,
        label: STATUS_LABEL[status as HiringEnquiryStatus],
        count: counts[status as HiringEnquiryStatus] ?? 0,
      })),
      open: Object.entries(counts)
        .filter(([s]) => !CLOSED.includes(s as HiringEnquiryStatus))
        .reduce((n, [, c]) => n + (c ?? 0), 0),
      unassigned,
      dueFollowUps,
      overdueFirstContact,
      last30Days: last30,
      won30Days: won30,
      winRate: won + lost > 0 ? Math.round((won / (won + lost)) * 100) : null,
      avgFirstContactHours,
    };
  }

  async get(id: string) {
    const enquiry = await prisma.hiringEnquiry.findUnique({
      where: { id },
      include: {
        assignedTo: { select: { id: true, firstName: true, lastName: true, email: true } },
        user: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            role: true,
            avatar: true,
            createdAt: true,
            lastLoginAt: true,
            isEmailVerified: true,
          },
        },
        companyProfile: {
          select: {
            id: true,
            slug: true,
            companyName: true,
            logo: true,
            isVerified: true,
            industry: true,
            companySize: true,
            website: true,
            city: true,
            state: true,
            userId: true,
            origin: true,
            claimStatus: true,
            _count: { select: { jobs: true } },
          },
        },
        activities: {
          orderBy: { createdAt: 'desc' },
          include: { actor: { select: { id: true, firstName: true, lastName: true } } },
        },
      },
    });
    if (!enquiry) throw new AppError('Enquiry not found', 404, 'ENQUIRY_NOT_FOUND');

    const accountByEmail = enquiry.user
      ? null
      : await prisma.user.findFirst({
          where: { email: { equals: enquiry.email, mode: 'insensitive' } },
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            role: true,
            avatar: true,
          },
        });
    const ownerId = enquiry.userId ?? accountByEmail?.id ?? null;
    const [quotes, assisted, tickets, others, insight] = await Promise.all([
      prisma.quoteRequest.findMany({
        where: {
          OR: [
            { email: { equals: enquiry.email, mode: 'insensitive' } },
            ...(ownerId ? [{ userId: ownerId }] : []),
          ],
        },
        select: { id: true, companyName: true, status: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 5,
      }),
      ownerId
        ? prisma.assistedHiringRequest.findMany({
            where: { employerId: ownerId },
            select: { id: true, roleTitle: true, status: true, createdAt: true },
            orderBy: { createdAt: 'desc' },
            take: 5,
          })
        : Promise.resolve([]),
      prisma.supportTicket.findMany({
        where: {
          OR: [
            { guestEmail: { equals: enquiry.email, mode: 'insensitive' } },
            ...(ownerId ? [{ userId: ownerId }] : []),
          ],
        },
        select: { id: true, ticketNumber: true, subject: true, status: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 5,
      }),
      prisma.hiringEnquiry.findMany({
        where: {
          id: { not: enquiry.id },
          OR: [
            { email: { equals: enquiry.email, mode: 'insensitive' } },
            ...(enquiry.emailDomain ? [{ emailDomain: enquiry.emailDomain }] : []),
          ],
        },
        select: { id: true, enquiryNumber: true, companyName: true, status: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 5,
      }),
      enquiry.companyProfile
        ? Promise.resolve(null)
        : enquiryCompanyInsight(enquiry.email, enquiry.companyWebsite),
    ]);
    return {
      ...enquiry,
      accountByEmail,
      related: { quotes, assistedHiring: assisted, tickets, enquiries: others },
      insight,
      labels: {
        services: enquiry.services.map((s) => SERVICE_LABEL[s] ?? s),
        timeline: enquiry.timeline ? TIMELINE_LABEL[enquiry.timeline] : null,
        callbackWindow: enquiry.callbackWindow ? WINDOW_LABEL[enquiry.callbackWindow] : null,
      },
    };
  }

  /** A signed-in employer's own enquiries (their help centre). */
  async listMine(userId: string) {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
    if (!user) return [];
    const rows = await prisma.hiringEnquiry.findMany({
      where: {
        OR: [{ userId }, { email: { equals: user.email, mode: 'insensitive' } }],
        status: { not: 'SPAM' },
      },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: {
        id: true,
        enquiryNumber: true,
        companyName: true,
        hiringFor: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        assignedTo: { select: { firstName: true } },
      },
    });
    return rows.map((r) => ({ ...r, statusLabel: STATUS_LABEL[r.status] }));
  }

  // ── Working an enquiry ──

  private async activity(
    enquiryId: string,
    actorId: string | null,
    type: string,
    body: string | null,
    metadata?: Prisma.InputJsonValue
  ) {
    await prisma.hiringEnquiryActivity.create({
      data: { enquiryId, actorId, type, body, metadata },
    });
  }

  private async load(id: string) {
    const e = await prisma.hiringEnquiry.findUnique({ where: { id } });
    if (!e) throw new AppError('Enquiry not found', 404, 'ENQUIRY_NOT_FOUND');
    return e;
  }

  async setStatus(
    id: string,
    status: HiringEnquiryStatus,
    actor: EnquiryActor,
    lostReason?: string | null
  ) {
    const e = await this.load(id);
    if (e.status === status) return this.get(id);
    if (status === HiringEnquiryStatus.LOST && !lostReason?.trim()) {
      throw validationError('lostReason', 'Say why the enquiry was lost');
    }
    const now = new Date();
    await prisma.hiringEnquiry.update({
      where: { id },
      data: {
        status,
        closedAt: CLOSED.includes(status) ? now : null,
        lostReason: status === HiringEnquiryStatus.LOST ? cleanLine(lostReason, 300) : null,
        ...(status === HiringEnquiryStatus.CONTACTED && !e.firstContactedAt
          ? { firstContactedAt: now, lastContactedAt: now }
          : {}),
      },
    });
    await this.activity(
      id,
      actor.id,
      'STATUS_CHANGED',
      `${STATUS_LABEL[e.status]} → ${STATUS_LABEL[status]}${status === HiringEnquiryStatus.LOST && lostReason ? `: ${cleanLine(lostReason, 300)}` : ''}`,
      { from: e.status, to: status }
    );
    return this.get(id);
  }

  async assign(id: string, adminId: string | null, actor: EnquiryActor) {
    const e = await this.load(id);
    if (e.assignedToId === adminId) return this.get(id);
    let name = 'nobody';
    if (adminId) {
      const admin = await prisma.user.findUnique({
        where: { id: adminId },
        select: { role: true, isActive: true, firstName: true, lastName: true, email: true },
      });
      if (
        !admin ||
        (admin.role !== Role.ADMIN && admin.role !== Role.SUPER_ADMIN) ||
        !admin.isActive
      ) {
        throw new AppError('Choose an active admin', 400, 'INVALID_ADMIN');
      }
      name = nameOf(admin);
    }
    await prisma.hiringEnquiry.update({ where: { id }, data: { assignedToId: adminId } });
    await this.activity(id, actor.id, 'ASSIGNED', adminId ? `Assigned to ${name}` : 'Unassigned');
    if (adminId && adminId !== actor.id) {
      this.notifyAssignee(id, adminId, actor.name).catch(() => {});
    }
    return this.get(id);
  }

  async setFollowUp(id: string, at: Date | null, note: string | null, actor: EnquiryActor) {
    await this.load(id);
    await prisma.hiringEnquiry.update({
      where: { id },
      data: { followUpAt: at, followUpNotifiedAt: null },
    });
    await this.activity(
      id,
      actor.id,
      'FOLLOW_UP_SET',
      at
        ? `Follow-up set for ${whenLabel(at)}${note ? `: ${cleanLine(note, 300)}` : ''}`
        : 'Follow-up cleared'
    );
    return this.get(id);
  }

  /** A note, or a logged call (which counts as contact). */
  async addNote(id: string, kind: 'NOTE' | 'CALL', body: string, actor: EnquiryActor) {
    const e = await this.load(id);
    const text = stripTags(body).slice(0, 5000);
    if (!text.trim()) throw validationError('body', 'Write something');
    if (kind === 'CALL') {
      const now = new Date();
      await prisma.hiringEnquiry.update({
        where: { id },
        data: {
          lastContactedAt: now,
          ...(e.firstContactedAt ? {} : { firstContactedAt: now }),
          ...(e.status === HiringEnquiryStatus.NEW
            ? { status: HiringEnquiryStatus.CONTACTED }
            : {}),
        },
      });
    }
    await this.activity(id, actor.id, kind, text);
    return this.get(id);
  }

  /** Email the enquirer from the enquiry page; replies go to the agent. */
  async sendEmail(id: string, subject: string, html: string, actor: EnquiryActor) {
    const e = await this.load(id);
    const cleanSubject = cleanLine(subject, 200);
    const body = sanitizeRichHtml(html);
    if (cleanSubject.length < 3) throw validationError('subject', 'Add a subject');
    if (isBlankHtml(body)) throw validationError('body', 'Write a message');
    const tmpl = hiringEnquiryMessage({
      name: e.contactName.split(/\s+/)[0],
      enquiryNumber: e.enquiryNumber,
      subject: cleanSubject,
      messageHtml: body,
      agentName: actor.name,
    });
    await emailService.sendEmail({
      to: e.email,
      subject: tmpl.subject,
      html: tmpl.html,
      text: tmpl.text,
      ...(actor.email ? { replyTo: actor.email } : {}),
    });
    const now = new Date();
    await prisma.hiringEnquiry.update({
      where: { id },
      data: {
        lastContactedAt: now,
        ...(e.firstContactedAt ? {} : { firstContactedAt: now }),
        ...(e.status === HiringEnquiryStatus.NEW ? { status: HiringEnquiryStatus.CONTACTED } : {}),
      },
    });
    await this.activity(id, actor.id, 'EMAIL_SENT', `${cleanSubject}\n\n${excerpt(body, 600)}`, {
      subject: cleanSubject,
    });
    return this.get(id);
  }

  /** Correct what the enquirer typed, or add what the call revealed. */
  async updateDetails(
    id: string,
    patch: Partial<
      Pick<
        EnquiryInput,
        | 'companyName'
        | 'companyWebsite'
        | 'companySize'
        | 'industry'
        | 'hiringFor'
        | 'positions'
        | 'timeline'
        | 'budgetRange'
        | 'designation'
      >
    > & { estimatedValue?: number | null },
    actor: EnquiryActor
  ) {
    await this.load(id);
    const data: Prisma.HiringEnquiryUpdateInput = {};
    if (patch.companyName !== undefined) {
      const v = cleanLine(patch.companyName, 150);
      if (v.length < 2) throw validationError('companyName', 'Enter the company name');
      data.companyName = v;
    }
    if (patch.hiringFor !== undefined) {
      const v = cleanLine(stripTags(patch.hiringFor), 500);
      if (v.length < 3) throw validationError('hiringFor', 'Say which roles they are hiring for');
      data.hiringFor = v;
    }
    if (patch.companyWebsite !== undefined) {
      data.companyWebsite = this.cleanWebsite(patch.companyWebsite);
    }
    if (patch.companySize !== undefined) data.companySize = pick(patch.companySize, COMPANY_SIZES);
    if (patch.industry !== undefined) {
      data.industry = patch.industry ? cleanLine(patch.industry, 100) || null : null;
    }
    if (patch.positions !== undefined) data.positions = this.cleanPositions(patch.positions);
    if (patch.timeline !== undefined) data.timeline = pick(patch.timeline, ENQUIRY_TIMELINES);
    if (patch.budgetRange !== undefined) {
      data.budgetRange = patch.budgetRange ? cleanLine(patch.budgetRange, 60) || null : null;
    }
    if (patch.designation !== undefined) {
      data.designation = patch.designation ? cleanLine(patch.designation, 100) || null : null;
    }
    if (patch.estimatedValue !== undefined) {
      data.estimatedValue =
        patch.estimatedValue === null
          ? null
          : Math.max(0, Math.min(1_000_000_000, Math.round(patch.estimatedValue)));
    }
    if (Object.keys(data).length) {
      await prisma.hiringEnquiry.update({ where: { id }, data });
      await this.activity(id, actor.id, 'UPDATED', `Updated ${Object.keys(data).join(', ')}`);
    }
    return this.get(id);
  }

  /** Attach the enquiry to the employer account it belongs to. */
  async linkAccount(id: string, userId: string | null, actor: EnquiryActor) {
    await this.load(id);
    if (userId) {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { role: true, email: true },
      });
      if (!user || user.role !== Role.EMPLOYER) {
        throw new AppError('Choose an employer account', 400, 'NOT_EMPLOYER');
      }
      // Their company, or their team's
      const { findAccessibleCompany } = await import('./employer-context.service');
      const company = await findAccessibleCompany(userId, { id: true });
      await prisma.hiringEnquiry.update({
        where: { id },
        data: {
          userId,
          ...(company ? { companyProfileId: company.id } : {}),
        },
      });
      await this.activity(id, actor.id, 'LINKED', `Linked to the employer account ${user.email}`);
    } else {
      await prisma.hiringEnquiry.update({ where: { id }, data: { userId: null } });
      await this.activity(id, actor.id, 'LINKED', 'Unlinked from the employer account');
    }
    return this.get(id);
  }

  // ── Scheduled (jobs/support-maintenance.worker.ts) ──

  /** Tell owners about due follow-ups and new leads nobody has contacted in time. */
  async runFollowUps(): Promise<{ followUps: number; firstContact: number }> {
    const now = new Date();
    const due = await prisma.hiringEnquiry.findMany({
      where: { status: { notIn: CLOSED }, followUpAt: { lte: now }, followUpNotifiedAt: null },
      take: 100,
    });
    let followUps = 0;
    for (const e of due) {
      const claimed = await prisma.hiringEnquiry.updateMany({
        where: { id: e.id, followUpNotifiedAt: null },
        data: { followUpNotifiedAt: now },
      });
      if (!claimed.count) continue;
      followUps++;
      await this.remind(e, 'follow_up', e.followUpAt!).catch(() => {});
    }
    const late = await prisma.hiringEnquiry.findMany({
      where: {
        status: HiringEnquiryStatus.NEW,
        firstContactedAt: null,
        firstContactAlertedAt: null,
        firstContactDueAt: { lt: now },
      },
      take: 100,
    });
    let firstContact = 0;
    for (const e of late) {
      const claimed = await prisma.hiringEnquiry.updateMany({
        where: { id: e.id, firstContactAlertedAt: null },
        data: { firstContactAlertedAt: now },
      });
      if (!claimed.count) continue;
      firstContact++;
      await this.remind(e, 'first_contact', e.firstContactDueAt!).catch(() => {});
    }
    return { followUps, firstContact };
  }

  private async remind(
    e: { id: string; enquiryNumber: string; companyName: string; assignedToId: string | null },
    kind: 'follow_up' | 'first_contact',
    due: Date
  ) {
    const recipients = e.assignedToId
      ? await prisma.user.findMany({
          where: { id: e.assignedToId, isActive: true },
          select: { id: true, email: true, firstName: true },
        })
      : await this.teamMembers();
    for (const r of recipients) {
      const tmpl = hiringEnquiryFollowUpDue({
        agentName: r.firstName,
        enquiryNumber: e.enquiryNumber,
        companyName: e.companyName,
        kind,
        dueLabel: whenLabel(due),
        enquiryId: e.id,
      });
      notificationService
        .send({
          userId: r.id,
          title:
            kind === 'first_contact'
              ? `Not contacted yet: ${e.companyName}`
              : `Follow up: ${e.companyName}`,
          message: `${e.enquiryNumber} was due ${whenLabel(due)}`,
          type: NotificationType.WARNING,
          category: 'hiring_enquiry',
          link: `/super-admin/hiring-enquiries/${e.id}`,
          metadata: workItem('hiring-enquiry', e.id, kind),
          channels: ['in_app', 'fcm', 'web_push', 'email'],
          emailOptions: { to: r.email, ...tmpl },
        })
        .catch(() => {});
    }
  }
}

export const hiringEnquiryService = new HiringEnquiryService();
export {
  STATUS_LABEL as ENQUIRY_STATUS_LABEL,
  SERVICE_LABEL as ENQUIRY_SERVICE_LABEL,
  TIMELINE_LABEL as ENQUIRY_TIMELINE_LABEL,
};
