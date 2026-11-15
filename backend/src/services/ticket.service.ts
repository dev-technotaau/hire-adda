import {
  Prisma,
  Role,
  TicketStatus,
  TicketCategory,
  TicketPriority,
  TicketSatisfaction,
  NotificationType,
} from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import type { SystemChange } from '../audit/system-changes';
import { AppError } from '../middleware/error';
import { notificationService } from './notification.service';
import { emailService } from './email.service';
import { settleWorkItem, workItem } from './staff-work-items';
import {
  ticketAwaitingReplyWhatsapp,
  ticketFeedbackRequestWhatsapp,
  ticketReplyWhatsapp,
  ticketStatusUpdateWhatsapp,
} from '../templates/whatsapp';
import { can } from './permission.service';
import {
  SUPPORT_CATEGORIES,
  categoryLabel,
  higherPriority,
  type SupportAudience,
} from '../config/support-categories';
import {
  getSupportSettings,
  dueAfter,
  describeBusinessHours,
  describeNextOpening,
  type SupportSettings,
} from './support-settings.service';
import {
  storeAttachments,
  discardAttachments,
  attachmentRows,
  publicAttachment,
  readAttachment,
  ATTACHMENT_LIMITS,
  GUEST_ATTACHMENT_LIMITS,
  type UploadedFile,
} from './support-attachment.service';
import {
  ticketFeedbackUrl,
  requesterTicketUrl,
  verifyTicketAccessToken,
} from './support-access.service';
import {
  renderPlaceholders,
  recordMacroUse,
  rankMacros,
  similarResolvedReplies,
  ensureDefaultMacros,
  type PlaceholderContext,
} from './support-macro.service';
import { pickRule, recordFiring, type AutomationTrigger } from './support-automation.service';
import {
  cleanLine,
  stripTags,
  sanitizeRichHtml,
  plainTextToHtml,
  htmlToPlainText,
  isBlankHtml,
  excerpt,
} from '../utils/rich-text';
import { officialDomainOf } from '../utils/email-domain';
import { listOrderBy, type ListSort } from '../utils/list-sort';
import { scrubOwnUrl, scrubAnyUrl } from '../utils/url-scrub';
import { describeUserAgent } from '../utils/user-agent';
import {
  ticketConfirmation,
  ticketNewAdmin,
  ticketReplyAdmin,
  ticketReplyUser,
  ticketReplyGuest,
  ticketStatusChange,
  ticketEscalation,
  ticketAssignedAgent,
  ticketSlaBreached,
  ticketSurvey,
  ticketFeedbackAdmin,
  ticketAwaitingReminder,
  REPLY_MARKER,
} from '../templates/email/ticket';

/**
 * Help desk tickets
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Tickets come from forms (the contact page and modal, the help centres,
 * the guest ticket page), from email replies (matched by the [TKT-…] token)
 * and from agents. Each one records where it was sent from, so an agent can
 * open the same page (helpdesk-implementation-plan.md D3).
 *
 * Bodies: requesters write plain text, kept as escaped paragraphs; agents
 * write rich text, reduced to an allow-list (utils/rich-text). The routes
 * take multipart bodies, which the global JSON sanitiser never sees, so
 * every field is cleaned here.
 *
 * Access: a requester sees their own ticket without internal notes. Staff
 * need the whole queue (`support.tickets.view_all`) or to be the assignee;
 * the controller passes that as `StaffActor.viewAll`.
 */

// ── Types ───────────────────────────────────────────────────────────────

export interface SubmissionContext {
  surface?: string | null;
  context?: string | null;
  form?: string | null;
  pageUrl?: string | null;
  pageTitle?: string | null;
  previousUrl?: string | null;
  referrer?: string | null;
  client?: Record<string, unknown> | null;
  userAgent?: string | null;
  ip?: string | null;
}

export interface NewTicketInput {
  subject: string;
  description: string;
  category?: TicketCategory;
  priority?: TicketPriority;
  phone?: string | null;
  preferredContact?: string | null;
  callbackWindow?: string | null;
  attachments?: UploadedFile[];
  attachmentKinds?: string[];
  context?: SubmissionContext;
}

export interface GuestTicketInput extends NewTicketInput {
  name: string;
  email: string;
}

export interface StaffActor {
  id: string;
  name: string;
  /** Holds support.tickets.view_all */
  viewAll: boolean;
}

export interface MessageInput {
  body: string;
  isInternal?: boolean;
  subject?: string | null;
  macroId?: string | null;
  /** Staff: the status to leave the ticket in (default: waiting on the requester) */
  statusAfter?: TicketStatus | null;
  attachments?: UploadedFile[];
  attachmentKinds?: string[];
}

export type SenderType = 'USER' | 'GUEST' | 'ADMIN';

export interface Sender {
  type: SenderType;
  id: string | null;
  name: string;
  actor?: StaffActor;
}

interface MessageOptions {
  channel?: 'WEB' | 'EMAIL' | 'STAFF';
  emailMessageId?: string | null;
  /** An emailed reply may land on a closed ticket and reopens it */
  reopenClosed?: boolean;
  /** Plain text arrives already extracted (emails) */
  plainText?: boolean;
}

export interface InboundTicketEmail {
  messageId: string;
  from: string;
  subject: string | null;
  text?: string | null;
  html?: string | null;
  attachments?: Array<{ filename: string; contentType: string; size: number; content: Buffer }>;
  /** An out-of-office or other automatic answer: noted for the team, never added as a reply */
  automated?: boolean;
}

export interface TicketListFilters {
  page?: number;
  limit?: number;
  status?: TicketStatus | 'ACTIVE';
  priority?: TicketPriority;
  category?: TicketCategory;
  /** An admin id, "me" or "unassigned" */
  assignedToId?: string;
  search?: string;
  surface?: string;
  audience?: string;
  tag?: string;
  sla?: 'breached' | 'due_soon';
  spam?: 'exclude' | 'only' | 'include';
  sort?: 'updated' | 'created' | 'priority' | 'due';
  /** A column the agent sorted by; it wins over `sort` */
  columnSort?: ListSort;
}

const SYSTEM_NAME = 'Hire Adda Support';
const REQUESTER_BODY_MAX = 5000;
const AGENT_BODY_MAX = 20_000;
const OPEN_STATUSES: TicketStatus[] = [
  TicketStatus.OPEN,
  TicketStatus.IN_PROGRESS,
  TicketStatus.AWAITING_REPLY,
];
/** Serialises ticket-number allocation (pg_advisory_xact_lock key) */
const NUMBER_LOCK_KEY = 'support-ticket-number';

const STATUS_LABEL: Record<TicketStatus, string> = {
  OPEN: 'Open',
  IN_PROGRESS: 'In progress',
  AWAITING_REPLY: 'Awaiting your reply',
  RESOLVED: 'Resolved',
  CLOSED: 'Closed',
};

const SURFACE_LABEL: Record<string, string> = {
  'contact-page': 'Contact page',
  'contact-modal': 'Contact form (pop-up)',
  'help-center': 'Help centre',
  'public-ticket': 'Guest ticket page',
  'hiring-enquiry-page': 'Hiring enquiry page',
  'hiring-enquiry-modal': 'Hiring enquiry form',
  'whatsapp-flow': 'WhatsApp form',
  email: 'Email',
  staff: 'Opened by an agent',
  api: 'Contact API',
};

export function surfaceLabel(surface: string | null | undefined, context?: string | null): string {
  const base = (surface && SURFACE_LABEL[surface]) || surface || 'Website';
  return context ? `${base} · ${context}` : base;
}

function validationError(field: string, message: string): AppError {
  const err = new AppError(message, 400, 'VALIDATION_ERROR') as AppError & { details?: unknown };
  err.details = [{ field, message, code: 'custom' }];
  return err;
}

const nameOf = (u: { firstName: string | null; lastName: string | null; email: string }) =>
  [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email;

const firstNameOf = (name: string | null | undefined) => (name || '').trim().split(/\s+/)[0] || '';

function audienceOf(role: Role | string | null | undefined): SupportAudience {
  if (role === Role.EMPLOYER) return 'EMPLOYER';
  if (role === Role.CANDIDATE) return 'CANDIDATE';
  if (role === Role.ADMIN || role === Role.SUPER_ADMIN) return 'ADMIN';
  return 'GUEST';
}

function hoursLabel(hours: number, businessOnly: boolean): string {
  const unit = businessOnly ? 'business hour' : 'hour';
  if (hours < 1) return `within ${Math.round(hours * 60)} minutes`;
  if (!businessOnly && hours >= 48 && hours % 24 === 0) return `within ${hours / 24} days`;
  return `within ${hours} ${unit}${hours === 1 ? '' : 's'}`;
}

const CLIENT_KEYS = [
  'locale',
  'timezone',
  'viewport',
  'screen',
  'platform',
  'colorScheme',
  'online',
];

/** The where-it-came-from columns, cleaned (helpdesk plan D3). */
function contextColumns(ctx: SubmissionContext | undefined) {
  const c = ctx ?? {};
  const client: Record<string, string> = {};
  for (const key of CLIENT_KEYS) {
    const v = c.client?.[key];
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      client[key] = cleanLine(String(v), 80);
    }
  }
  const ua = c.userAgent ? c.userAgent.slice(0, 512) : null;
  const uaInfo = describeUserAgent(ua);
  const slug = (v: string | null | undefined) =>
    v && /^[a-z0-9][a-z0-9-]{0,59}$/.test(v) ? v : null;
  return {
    sourceSurface: slug(c.surface),
    sourceContext: slug(c.context),
    sourceForm: slug(c.form),
    sourceUrl: scrubOwnUrl(stripTags(c.pageUrl)),
    sourcePageTitle: c.pageTitle ? cleanLine(c.pageTitle, 200) : null,
    previousUrl: scrubOwnUrl(stripTags(c.previousUrl)),
    referrer: scrubAnyUrl(stripTags(c.referrer)),
    clientMeta: {
      ...client,
      ...(ua ? { userAgent: ua } : {}),
      ...(uaInfo ? { browser: uaInfo.label, device: uaInfo.device, os: uaInfo.os } : {}),
      ...(c.ip ? { ip: c.ip.slice(0, 64) } : {}),
    } as Prisma.InputJsonValue,
  };
}

function cleanPhone(value: string | null | undefined): string | null {
  const v = cleanLine(value, 32);
  if (!v) return null;
  if (!/^\+?[\d\s()-]{7,20}$/.test(v)) throw validationError('phone', 'Enter a valid phone number');
  return v;
}

function pick<T extends string>(value: string | null | undefined, allowed: readonly T[]): T | null {
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : null;
}

/** Plain-text requester body, or the agent's rich text, as stored HTML. */
function bodyHtml(raw: string, sender: SenderType, plain = false): string {
  if (sender === 'ADMIN' && !plain) return sanitizeRichHtml(raw, AGENT_BODY_MAX);
  const text = plain ? raw : stripTags(raw);
  return plainTextToHtml(text.slice(0, REQUESTER_BODY_MAX));
}

/** Requester's reply from an email: drop the quoted history and signatures. */
export function extractEmailReply(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  const markerCore = REPLY_MARKER.slice(0, 26);
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    const next = (lines[i + 1] ?? '').trim();
    if (t.includes(markerCore)) break;
    if (/^On\b.+\bwrote:$/i.test(t)) break;
    if (/^On\b.+/i.test(t) && /wrote:$/i.test(next) && t.length < 200) break;
    if (/^-{2,}\s*Original Message\s*-{2,}$/i.test(t)) break;
    if (/^_{8,}$/.test(t)) break;
    if (/^From:\s.+/i.test(t) && /^(Sent|Date):\s/i.test(next)) break;
    if (t === '--' || t === '-- ') break;
    if (/^>/.test(t)) continue;
    out.push(lines[i]);
  }
  return out
    .join('\n')
    .replace(/\n*(Sent from my [^\n]+|Get Outlook for [^\n]+)\s*$/i, '')
    .trim()
    .slice(0, REQUESTER_BODY_MAX);
}

const ticketInclude = {
  user: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      email: true,
      role: true,
      avatar: true,
      mobileNumber: true,
      whatsappNumber: true,
      isWhatsappVerified: true,
    },
  },
  assignedTo: { select: { id: true, firstName: true, lastName: true, email: true } },
} satisfies Prisma.SupportTicketInclude;

type TicketWithPeople = Prisma.SupportTicketGetPayload<{ include: typeof ticketInclude }>;

/** Name, email and role of whoever asked. */
function requesterOf(ticket: TicketWithPeople) {
  if (ticket.user) {
    return {
      name: nameOf(ticket.user),
      firstName: ticket.user.firstName || firstNameOf(ticket.user.email.split('@')[0]),
      email: ticket.user.email,
      role: ticket.user.role as string,
      kind:
        ticket.user.role === Role.EMPLOYER
          ? 'Employer'
          : ticket.user.role === Role.CANDIDATE
            ? 'Candidate'
            : 'Admin',
    };
  }
  const name = ticket.guestName || ticket.guestEmail || 'Guest';
  return {
    name,
    firstName: firstNameOf(ticket.guestName) || 'there',
    email: ticket.guestEmail,
    role: null as string | null,
    kind: 'Guest',
  };
}

function ticketLink(ticket: {
  id: string;
  ticketNumber: string;
  accessTokenVersion: number;
  userId: string | null;
  user?: { role: Role } | null;
}) {
  return requesterTicketUrl({
    id: ticket.id,
    ticketNumber: ticket.ticketNumber,
    accessTokenVersion: ticket.accessTokenVersion,
    userId: ticket.userId,
    userRole: ticket.user?.role ?? null,
  });
}

/** What a requester may see of their ticket: no staff-only fields. */
function requesterView<T extends Record<string, unknown>>(ticket: T) {
  const {
    clientMeta: _c,
    referrer: _r,
    isSpam: _s,
    spamMarkedAt: _sa,
    spamMarkedById: _sb,
    tags: _t,
    emailDomain: _e,
    autoReplyCount: _a,
    accessTokenVersion: _v,
    firstResponseBreachedAt: _fb,
    resolutionBreachedAt: _rb,
    convertedEnquiryId: _ce,
    ...rest
  } = ticket;
  return rest;
}

type MessageRow = Prisma.TicketMessageGetPayload<{ include: { attachments: true } }>;

function publicMessage(m: MessageRow, staff: boolean) {
  return {
    ...m,
    attachments: m.attachments.filter((a) => staff || !a.isInternal).map(publicAttachment),
  };
}

/** What says which review round a ticket is in. */
interface ReviewRound {
  satisfaction: TicketSatisfaction | null;
  satisfactionAt: Date | null;
  surveySentAt: Date | null;
  reopenedAt: Date | null;
}

/** Reviews and surveys count per resolution: reopening a ticket starts a new round. */
function roundStart(t: ReviewRound): number {
  return t.reopenedAt ? t.reopenedAt.getTime() : Number.NEGATIVE_INFINITY;
}

function surveyedThisRound(t: ReviewRound): boolean {
  return !!t.surveySentAt && t.surveySentAt.getTime() > roundStart(t);
}

function ratedThisRound(t: ReviewRound): boolean {
  if (!t.satisfaction) return false;
  // Ratings from before 25 Oct 2026 carry no date: they hold until a reopen
  if (!t.satisfactionAt) return !t.reopenedAt;
  return t.satisfactionAt.getTime() > roundStart(t);
}

// ── Service ─────────────────────────────────────────────────────────────

class TicketService {
  // ── Numbers, priority, SLA ──

  /** Next TKT-xxxxxx, under a transaction-scoped advisory lock (no duplicate numbers). */
  private async allocateNumber(tx: Prisma.TransactionClient): Promise<string> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${NUMBER_LOCK_KEY}))`;
    const rows = await tx.$queryRaw<Array<{ max: number | null }>>`
      SELECT MAX(CAST(SUBSTRING("ticketNumber" FROM 5) AS INTEGER)) AS max
      FROM "SupportTicket" WHERE "ticketNumber" ~ '^TKT-[0-9]+$'`;
    const next = Number(rows[0]?.max ?? 0) + 1;
    return `TKT-${String(next).padStart(6, '0')}`;
  }

  /**
   * The category's floor, what the requester asked for (never URGENT), and
   * the priority-support plan bump: the highest of the three.
   */
  private async resolvePriority(
    category: TicketCategory,
    requested: TicketPriority | undefined,
    userId: string | null
  ): Promise<TicketPriority> {
    let priority = SUPPORT_CATEGORIES[category]?.defaultPriority ?? TicketPriority.MEDIUM;
    if (requested) {
      priority = higherPriority(
        priority,
        requested === TicketPriority.URGENT ? TicketPriority.HIGH : requested
      );
    }
    if (userId) {
      try {
        const { getActiveEntitlementsForUser } = await import('./entitlement.service');
        const snapshot = await getActiveEntitlementsForUser(userId);
        const hasPriority =
          snapshot.features['feature.priority_support'] ||
          snapshot.features['feature.whatsapp_priority'] ||
          snapshot.features['feature.whatsapp_support'] ||
          snapshot.features['feature.dedicated_support'];
        if (hasPriority) priority = higherPriority(priority, TicketPriority.HIGH);
      } catch {
        /* keep what we have */
      }
    }
    return priority;
  }

  private slaDates(priority: TicketPriority, from: Date, settings: SupportSettings) {
    if (!settings.sla.enabled) return { firstResponseDueAt: null, resolutionDueAt: null };
    return {
      firstResponseDueAt: dueAfter(from, settings.sla.firstResponseHours[priority], settings),
      resolutionDueAt: dueAfter(from, settings.sla.resolutionHours[priority], settings),
    };
  }

  private responseTimeLabel(priority: TicketPriority, settings: SupportSettings) {
    return hoursLabel(settings.sla.firstResponseHours[priority], settings.sla.businessHoursOnly);
  }

  // ── Access ──

  private async load(ticketId: string): Promise<TicketWithPeople> {
    const ticket = await prisma.supportTicket.findUnique({
      where: { id: ticketId },
      include: ticketInclude,
    });
    if (!ticket) throw new AppError('Ticket not found', 404, 'TICKET_NOT_FOUND');
    return ticket;
  }

  /** Staff work on a ticket they can see: the whole queue, or their own assignment. */
  private assertStaffAccess(ticket: { assignedToId: string | null }, actor: StaffActor) {
    if (!actor.viewAll && ticket.assignedToId !== actor.id) {
      throw new AppError('This ticket is assigned to someone else', 403, 'FORBIDDEN');
    }
  }

  /** Agents who see the whole queue (and super-admins). */
  private async queueAgents(): Promise<
    Array<{ id: string; email: string; firstName: string | null }>
  > {
    const admins = await prisma.user.findMany({
      where: {
        role: { in: [Role.ADMIN, Role.SUPER_ADMIN] },
        isActive: true,
        isSuspended: false,
      },
      select: { id: true, email: true, firstName: true, role: true },
    });
    const allowed = await Promise.all(
      admins.map(async (a) =>
        a.role === Role.SUPER_ADMIN
          ? true
          : can(a.id, a.role, 'support.tickets.view_all').catch(() => false)
      )
    );
    return admins.filter((_, i) => allowed[i]).map(({ role: _r, ...a }) => a);
  }

  /** Least-busy agent for round-robin assignment. */
  private async pickAgent(settings: SupportSettings): Promise<string | null> {
    let pool = settings.assignment.agentIds;
    if (pool.length === 0) pool = (await this.queueAgents()).map((a) => a.id);
    if (pool.length === 0) return null;
    const active = await prisma.user.findMany({
      where: {
        id: { in: pool },
        role: { in: [Role.ADMIN, Role.SUPER_ADMIN] },
        isActive: true,
        isSuspended: false,
      },
      select: { id: true },
    });
    if (active.length === 0) return null;
    const loads = await prisma.supportTicket.groupBy({
      by: ['assignedToId'],
      where: { assignedToId: { in: active.map((a) => a.id) }, status: { in: OPEN_STATUSES } },
      _count: { id: true },
    });
    const load = new Map(loads.map((l) => [l.assignedToId, l._count.id]));
    return active
      .map((a) => ({ id: a.id, n: load.get(a.id) ?? 0 }))
      .sort((a, b) => a.n - b.n || a.id.localeCompare(b.id))[0].id;
  }

  // ── Creating tickets ──

  /** A ticket from a signed-in user (help centre, contact page or modal). */
  async createTicket(userId: string, input: NewTicketInput) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, firstName: true, lastName: true, email: true, role: true },
    });
    if (!user) throw new AppError('User not found', 404, 'USER_NOT_FOUND');
    const ticket = await this.open({
      input,
      requester: {
        userId: user.id,
        name: nameOf(user),
        email: user.email,
        audience: audienceOf(user.role),
      },
      limits: ATTACHMENT_LIMITS,
      allowVideo: true,
      source: 'WEB',
    });
    return this.getTicketById(ticket.id, userId);
  }

  /** A ticket from someone signed out (public contact form, auth pages). */
  async createGuestTicket(input: GuestTicketInput) {
    const name = cleanLine(input.name, 100);
    const email = cleanLine(input.email, 254).toLowerCase();
    if (name.length < 2) throw validationError('name', 'Enter your name');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw validationError('email', 'Enter a valid email');
    }
    const ticket = await this.open({
      input,
      requester: { userId: null, name, email, audience: 'GUEST' },
      limits: GUEST_ATTACHMENT_LIMITS,
      allowVideo: false,
      source: input.context?.surface === 'api' ? 'API' : 'WEB',
    });
    // The person who sent it gets the link that opens it (no account needed)
    return { id: ticket.id, ticketNumber: ticket.ticketNumber, trackUrl: ticketLink(ticket) };
  }

  /**
   * A ticket an agent opens for someone (a phone call, a message elsewhere).
   * An existing account with that email owns it; otherwise it's a guest ticket.
   */
  async createStaffTicket(
    actor: StaffActor,
    input: NewTicketInput & {
      requesterEmail: string;
      requesterName?: string | null;
      internalNote?: string | null;
      notifyRequester?: boolean;
    }
  ) {
    const email = cleanLine(input.requesterEmail, 254).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw validationError('requesterEmail', 'Enter a valid email');
    }
    const user = await prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
      select: { id: true, firstName: true, lastName: true, email: true, role: true },
    });
    const name = user ? nameOf(user) : cleanLine(input.requesterName, 100) || email;
    const ticket = await this.open({
      input: { ...input, context: { surface: 'staff', form: 'staff' } },
      requester: {
        userId: user?.id ?? null,
        name,
        email: user?.email ?? email,
        audience: user ? audienceOf(user.role) : 'GUEST',
      },
      limits: ATTACHMENT_LIMITS,
      allowVideo: true,
      source: 'STAFF',
      staff: { actor, notifyRequester: input.notifyRequester !== false },
    });
    if (input.internalNote && !isBlankHtml(input.internalNote)) {
      await this.addMessage(
        ticket.id,
        { type: 'ADMIN', id: actor.id, name: actor.name, actor },
        { body: input.internalNote, isInternal: true }
      ).catch((e) => logger.warn(`Staff ticket note failed: ${(e as Error).message}`));
    }
    return this.getTicketById(ticket.id, actor.id, actor.viewAll);
  }

  private async open(args: {
    input: NewTicketInput;
    requester: { userId: string | null; name: string; email: string; audience: SupportAudience };
    limits: typeof ATTACHMENT_LIMITS;
    allowVideo: boolean;
    source: 'WEB' | 'API' | 'STAFF' | 'EMAIL';
    staff?: { actor: StaffActor; notifyRequester: boolean };
  }) {
    const { input, requester } = args;
    const subject = cleanLine(input.subject, 200);
    if (subject.length < 3) {
      throw validationError('subject', 'Add a subject of at least 3 characters');
    }
    const description = stripTags(input.description).slice(0, REQUESTER_BODY_MAX);
    if (description.replace(/\s+/g, '').length < 10) {
      throw validationError('description', 'Describe the problem in at least 10 characters');
    }
    const category =
      input.category && input.category in SUPPORT_CATEGORIES
        ? input.category
        : TicketCategory.GENERAL;
    const settings = await getSupportSettings();
    // Agents choose freely; requesters' choice is a floor, never URGENT
    const priority =
      args.staff && input.priority
        ? input.priority
        : await this.resolvePriority(category, input.priority, requester.userId);
    const phone = cleanPhone(input.phone);
    const preferredContact = pick(input.preferredContact, ['EMAIL', 'PHONE', 'WHATSAPP'] as const);
    const callbackWindow = pick(input.callbackWindow, [
      'MORNING',
      'AFTERNOON',
      'EVENING',
      'ANYTIME',
    ] as const);
    const context = contextColumns(input.context);
    const files = await storeAttachments(input.attachments, {
      limits: args.limits,
      kinds: input.attachmentKinds,
      allowVideo: args.allowVideo,
    });
    const now = new Date();
    const sla = this.slaDates(priority, now, settings);
    let created: { id: string; ticketNumber: string };
    try {
      created = await prisma.$transaction(async (tx) => {
        const ticketNumber = await this.allocateNumber(tx);
        const ticket = await tx.supportTicket.create({
          data: {
            ticketNumber,
            subject,
            description,
            category,
            priority,
            userId: requester.userId,
            guestName: requester.userId ? null : requester.name,
            guestEmail: requester.userId ? null : requester.email,
            source: args.source,
            audience: requester.audience,
            requesterPhone: phone,
            preferredContact: preferredContact ?? (phone && input.callbackWindow ? 'PHONE' : null),
            callbackWindow,
            emailDomain: officialDomainOf(requester.email),
            lastRequesterReplyAt: now,
            ...sla,
            ...context,
            ...(args.staff
              ? { assignedToId: args.staff.actor.id, status: TicketStatus.IN_PROGRESS }
              : {}),
          },
          select: { id: true, ticketNumber: true },
        });
        const message = await tx.ticketMessage.create({
          data: {
            ticketId: ticket.id,
            senderId: requester.userId,
            senderType: requester.userId ? 'USER' : 'GUEST',
            senderName: requester.name,
            body: plainTextToHtml(description),
            channel: args.source === 'STAFF' ? 'STAFF' : args.source === 'EMAIL' ? 'EMAIL' : 'WEB',
          },
          select: { id: true },
        });
        if (files.length) {
          await tx.ticketAttachment.createMany({
            data: attachmentRows(files, {
              ticketId: ticket.id,
              messageId: message.id,
              uploaderType: args.source === 'STAFF' ? 'ADMIN' : requester.userId ? 'USER' : 'GUEST',
              uploadedById: args.source === 'STAFF' ? args.staff!.actor.id : requester.userId,
              isInternal: false,
            }),
          });
        }
        return ticket;
      });
    } catch (err) {
      await discardAttachments(files);
      throw err;
    }

    // Assignment and auto-replies first, so alerts show the final state.
    let autoReplyHtml: string | null = null;
    try {
      if (!args.staff && settings.assignment.mode === 'ROUND_ROBIN') {
        const agentId = await this.pickAgent(settings);
        if (agentId) {
          await prisma.supportTicket.update({
            where: { id: created.id },
            data: { assignedToId: agentId },
          });
          await this.systemNote(created.id, 'Assigned automatically (round robin)', true);
        }
      }
      autoReplyHtml = await this.runAutomation(
        'TICKET_CREATED',
        created.id,
        description,
        settings,
        {
          emailRequester: false,
        }
      );
    } catch (err) {
      logger.warn(
        `Ticket ${created.ticketNumber} post-create steps failed: ${(err as Error).message}`
      );
    }

    const ticket = await this.load(created.id);
    const attachmentNames = files.map((f) => f.fileName);
    if (!args.staff || args.staff.notifyRequester) {
      this.sendConfirmation(ticket, settings, attachmentNames, autoReplyHtml).catch((e) =>
        logger.warn(`Ticket confirmation failed: ${(e as Error).message}`)
      );
    }
    if (!args.staff) {
      this.notifyNewTicket(ticket, settings, files.length).catch((e) =>
        logger.warn(`New ticket alert failed: ${(e as Error).message}`)
      );
      if (ticket.assignedToId) {
        this.notifyAssignee(ticket, ticket.assignedToId, null).catch(() => {});
      }
    }
    return ticket;
  }

  // ── Reading ──

  /**
   * One ticket with its conversation. `staff` = may read any ticket in the
   * queue (view_all); the assignee and the owner are let in too. Staff see
   * internal notes and the where-it-came-from details; the owner doesn't.
   */
  async getTicketById(
    ticketId: string,
    requestingUserId?: string,
    staffViewAll = false,
    opts: { ownerOverride?: boolean } = {}
  ) {
    const ticket = await prisma.supportTicket.findUnique({
      where: { id: ticketId },
      include: {
        ...ticketInclude,
        messages: { orderBy: { createdAt: 'asc' }, include: { attachments: true } },
        mergedInto: { select: { id: true, ticketNumber: true, subject: true } },
        mergedFrom: { select: { id: true, ticketNumber: true, subject: true, createdAt: true } },
      },
    });
    if (!ticket) throw new AppError('Ticket not found', 404, 'TICKET_NOT_FOUND');

    const isOwner =
      opts.ownerOverride || (!!requestingUserId && ticket.userId === requestingUserId);
    const isAssignee = !!requestingUserId && ticket.assignedToId === requestingUserId;
    const staff = staffViewAll || isAssignee;
    if (!staff && !isOwner) throw new AppError('Forbidden', 403, 'FORBIDDEN');

    const messages = ticket.messages
      .filter((m) => staff || !m.isInternal)
      .map((m) => publicMessage(m, staff));
    const shaped = {
      ...ticket,
      messages,
      attachmentCount: messages.reduce((n, m) => n + m.attachments.length, 0),
      requesterName: requesterOf(ticket).name,
      requesterEmail: requesterOf(ticket).email,
    };
    if (staff) return shaped;
    return requesterView(shaped);
  }

  /** By number, for the requester's own lookups (same access rule). */
  async getTicketByNumber(ticketNumber: string, requestingUserId?: string, staffViewAll = false) {
    const row = await prisma.supportTicket.findUnique({
      where: { ticketNumber },
      select: { id: true },
    });
    if (!row) throw new AppError('Ticket not found', 404, 'TICKET_NOT_FOUND');
    return this.getTicketById(row.id, requestingUserId, staffViewAll);
  }

  /** The queue. `actor.viewAll` false narrows it to their own assignments. */
  async listTickets(filters: TicketListFilters, actor: StaffActor) {
    const page = Math.max(1, filters.page || 1);
    const limit = Math.min(100, Math.max(1, filters.limit || 20));
    const and: Prisma.SupportTicketWhereInput[] = [];

    if (filters.spam === 'only') and.push({ isSpam: true });
    else if (filters.spam !== 'include') and.push({ isSpam: false });

    if (filters.status === 'ACTIVE') and.push({ status: { in: OPEN_STATUSES } });
    else if (filters.status) and.push({ status: filters.status });
    if (filters.priority) and.push({ priority: filters.priority });
    if (filters.category) and.push({ category: filters.category });
    if (filters.surface) and.push({ sourceSurface: filters.surface });
    if (filters.audience) and.push({ audience: filters.audience });
    if (filters.tag) and.push({ tags: { has: filters.tag.toLowerCase() } });

    if (!actor.viewAll) and.push({ assignedToId: actor.id });
    else if (filters.assignedToId === 'unassigned') and.push({ assignedToId: null });
    else if (filters.assignedToId === 'me') and.push({ assignedToId: actor.id });
    else if (filters.assignedToId) and.push({ assignedToId: filters.assignedToId });

    const now = new Date();
    if (filters.sla === 'breached') {
      and.push({
        status: { in: OPEN_STATUSES },
        OR: [{ firstResponseBreachedAt: { not: null } }, { resolutionBreachedAt: { not: null } }],
      });
    } else if (filters.sla === 'due_soon') {
      const soon = new Date(now.getTime() + 4 * 60 * 60_000);
      and.push({
        status: { in: OPEN_STATUSES },
        OR: [
          { firstResponseAt: null, firstResponseDueAt: { gte: now, lte: soon } },
          { resolutionDueAt: { gte: now, lte: soon } },
        ],
      });
    }

    const search = filters.search?.trim().slice(0, 100);
    if (search) {
      and.push({
        OR: [
          { subject: { contains: search, mode: 'insensitive' } },
          { ticketNumber: { contains: search, mode: 'insensitive' } },
          { description: { contains: search, mode: 'insensitive' } },
          { guestName: { contains: search, mode: 'insensitive' } },
          { guestEmail: { contains: search, mode: 'insensitive' } },
          { requesterPhone: { contains: search } },
          { user: { email: { contains: search, mode: 'insensitive' } } },
          { user: { firstName: { contains: search, mode: 'insensitive' } } },
          { user: { lastName: { contains: search, mode: 'insensitive' } } },
        ],
      });
    }

    const where: Prisma.SupportTicketWhereInput = and.length ? { AND: and } : {};
    const listed: Prisma.SupportTicketOrderByWithRelationInput[] =
      filters.sort === 'created'
        ? [{ createdAt: 'desc' }]
        : filters.sort === 'priority'
          ? [{ priority: 'desc' }, { updatedAt: 'desc' }]
          : filters.sort === 'due'
            ? [
                { firstResponseDueAt: { sort: 'asc', nulls: 'last' } },
                { resolutionDueAt: { sort: 'asc', nulls: 'last' } },
              ]
            : [{ updatedAt: 'desc' }];
    const orderBy = listOrderBy<Prisma.SupportTicketOrderByWithRelationInput>(
      filters.columnSort,
      {
        ticketNumber: (o) => ({ ticketNumber: o }),
        subject: (o) => ({ subject: o }),
        status: (o) => ({ status: o }),
        priority: (o) => ({ priority: o }),
        sla: (o) => [
          { firstResponseDueAt: { sort: o, nulls: 'last' } },
          { resolutionDueAt: { sort: o, nulls: 'last' } },
        ],
        assignee: (o) => [{ assignedTo: { firstName: o } }, { assignedTo: { lastName: o } }],
        updatedAt: (o) => ({ updatedAt: o }),
        createdAt: (o) => ({ createdAt: o }),
        messages: (o) => ({ messages: { _count: o } }),
      },
      listed,
      (o) => ({ id: o })
    );

    const [items, total] = await Promise.all([
      prisma.supportTicket.findMany({
        where,
        include: {
          user: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              email: true,
              role: true,
              avatar: true,
            },
          },
          assignedTo: { select: { id: true, firstName: true, lastName: true } },
          _count: { select: { messages: true, attachments: true } },
        },
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.supportTicket.count({ where }),
    ]);

    return {
      items: items.map(({ clientMeta: _c, ...t }) => t),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      hasMore: page * limit < total,
    };
  }

  /** A requester's own tickets. */
  async listUserTickets(userId: string, page = 1, limit = 20, status?: TicketStatus | 'ACTIVE') {
    const where: Prisma.SupportTicketWhereInput = {
      userId,
      ...(status === 'ACTIVE'
        ? { status: { in: OPEN_STATUSES } }
        : status && (Object.values(TicketStatus) as string[]).includes(status)
          ? { status }
          : {}),
    };
    const take = Math.min(100, Math.max(1, limit));
    const [items, total] = await Promise.all([
      prisma.supportTicket.findMany({
        where,
        include: {
          assignedTo: { select: { id: true, firstName: true, lastName: true } },
          _count: {
            select: {
              messages: { where: { isInternal: false } },
              attachments: { where: { isInternal: false } },
            },
          },
        },
        orderBy: { updatedAt: 'desc' },
        skip: (Math.max(1, page) - 1) * take,
        take,
      }),
      prisma.supportTicket.count({ where }),
    ]);
    return {
      items: items.map((t) => requesterView(t as unknown as Record<string, unknown>)),
      total,
      page,
      limit: take,
      totalPages: Math.ceil(total / take),
      hasMore: page * take < total,
    };
  }

  // ── Messages ──

  /**
   * Add a message. Staff replies wait on the requester afterwards (or take
   * `statusAfter` / the canned reply's status); a requester's reply reopens
   * a ticket that was waiting on them or resolved.
   */
  async addMessage(
    ticketId: string,
    sender: Sender,
    input: MessageInput,
    opts: MessageOptions = {}
  ) {
    let ticket = await this.load(ticketId);

    // ── Authorisation ──
    if (sender.type === 'ADMIN') {
      if (!sender.actor) throw new AppError('Forbidden', 403, 'FORBIDDEN');
      this.assertStaffAccess(ticket, sender.actor);
    } else if (sender.type === 'USER') {
      if (!sender.id || ticket.userId !== sender.id) {
        throw new AppError('Forbidden', 403, 'FORBIDDEN');
      }
    } else if (ticket.userId) {
      // Guests reply only to guest tickets (the access link or email checked upstream)
      throw new AppError('Sign in to reply to this ticket', 403, 'SIGN_IN_REQUIRED');
    }

    const isInternal = sender.type === 'ADMIN' && !!input.isInternal;
    if (ticket.status === TicketStatus.CLOSED && !(opts.reopenClosed && sender.type !== 'ADMIN')) {
      throw new AppError(
        'Cannot reply to a closed ticket. Please reopen it first.',
        400,
        'TICKET_CLOSED'
      );
    }

    const html = bodyHtml(input.body ?? '', sender.type, opts.plainText);
    const hasFiles = (input.attachments?.length ?? 0) > 0;
    if (isBlankHtml(html) && !hasFiles) {
      throw validationError('body', 'Write a message or attach a file');
    }
    const subject = input.subject ? cleanLine(input.subject, 200) || null : null;

    const macro =
      sender.type === 'ADMIN' && input.macroId
        ? await prisma.ticketMacro.findUnique({ where: { id: input.macroId } })
        : null;

    const files = await storeAttachments(input.attachments, {
      limits: sender.type === 'GUEST' ? GUEST_ATTACHMENT_LIMITS : ATTACHMENT_LIMITS,
      kinds: input.attachmentKinds,
      allowVideo: sender.type !== 'GUEST',
    });

    let message: MessageRow;
    try {
      message = await prisma.$transaction(async (tx) => {
        const created = await tx.ticketMessage.create({
          data: {
            ticketId,
            senderId: sender.id,
            senderType: sender.type,
            senderName: sender.name,
            subject,
            body: isBlankHtml(html) ? '' : html,
            isInternal,
            channel: opts.channel ?? 'WEB',
            emailMessageId: opts.emailMessageId ?? null,
            macroId: macro?.id ?? null,
          },
        });
        if (files.length) {
          await tx.ticketAttachment.createMany({
            data: attachmentRows(files, {
              ticketId,
              messageId: created.id,
              uploaderType: opts.channel === 'EMAIL' ? 'EMAIL' : sender.type,
              uploadedById: sender.id,
              isInternal,
            }),
          });
        }
        return tx.ticketMessage.findUniqueOrThrow({
          where: { id: created.id },
          include: { attachments: true },
        });
      });
    } catch (err) {
      await discardAttachments(files);
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        // The same emailed reply, fetched twice
        throw new AppError('Already added', 409, 'DUPLICATE_MESSAGE');
      }
      throw err;
    }

    const now = new Date();
    const settings = await getSupportSettings();
    const data: Prisma.SupportTicketUpdateInput = {};

    if (sender.type === 'ADMIN') {
      if (!isInternal) {
        if (!ticket.firstResponseAt) data.firstResponseAt = now;
        data.lastAgentReplyAt = now;
        data.awaitingReminderSentAt = null;
      }
      const next =
        input.statusAfter ?? macro?.setStatus ?? (isInternal ? null : TicketStatus.AWAITING_REPLY);
      if (next && next !== ticket.status) {
        Object.assign(data, this.statusData(ticket, next, settings));
      } else if (!isInternal && ticket.status === TicketStatus.AWAITING_REPLY) {
        // Another reply while waiting: the wait, and its reminder, start again
        data.awaitingSince = now;
      }
      if (macro) {
        if (macro.setPriority && macro.setPriority !== ticket.priority) {
          data.priority = macro.setPriority;
        }
        if (macro.addTags.length) {
          data.tags = Array.from(new Set([...ticket.tags, ...macro.addTags]));
        }
        recordMacroUse(macro.id).catch(() => {});
      }
    } else {
      data.lastRequesterReplyAt = now;
      if (!ticket.isSpam) {
        const reopening =
          ticket.status === TicketStatus.RESOLVED || ticket.status === TicketStatus.CLOSED;
        if (reopening || ticket.status === TicketStatus.AWAITING_REPLY) {
          Object.assign(data, this.statusData(ticket, TicketStatus.OPEN, settings));
        }
      }
    }
    if (Object.keys(data).length) {
      ticket = await prisma.supportTicket.update({
        where: { id: ticketId },
        data,
        include: ticketInclude,
      });
    }
    if (sender.type === 'ADMIN') settleWorkItem('ticket', ticketId);

    const shaped = publicMessage(message, sender.type === 'ADMIN');
    if (isInternal || ticket.isSpam) return shaped;

    const attachmentNames = files.map((f) => f.fileName);
    if (sender.type === 'ADMIN') {
      this.notifyRequesterReply(ticket, {
        html: message.body,
        subject,
        agentName: sender.name,
        automated: false,
        attachmentNames,
      }).catch((e) => logger.warn(`Ticket reply notification failed: ${(e as Error).message}`));
      if (ticket.status === TicketStatus.RESOLVED && !settings.survey.enabled) {
        this.notifyRequesterStatus(ticket, TicketStatus.RESOLVED, null).catch(() => {});
      }
    } else {
      this.notifyStaffOfReply(
        ticket,
        sender.name,
        htmlToPlainText(message.body),
        opts.channel === 'EMAIL',
        files.length
      ).catch((e) => logger.warn(`Ticket reply alert failed: ${(e as Error).message}`));
      this.runAutomation('REQUESTER_REPLIED', ticketId, htmlToPlainText(message.body), settings, {
        emailRequester: true,
      }).catch((e) => logger.warn(`Ticket automation failed: ${(e as Error).message}`));
    }
    return shaped;
  }

  /** A system line in the conversation (internal by default). */
  private async systemNote(ticketId: string, body: string, isInternal = true, ruleId?: string) {
    await prisma.ticketMessage.create({
      data: {
        ticketId,
        senderType: 'SYSTEM',
        senderName: 'System',
        body: plainTextToHtml(body),
        isInternal,
        channel: 'SYSTEM',
        automationRuleId: ruleId ?? null,
      },
    });
  }

  /** Column changes for moving a ticket to `next`. */
  private statusData(
    ticket: ReviewRound & {
      status: TicketStatus;
      isSpam: boolean;
      priority: TicketPriority;
      userId: string | null;
      guestEmail: string | null;
    },
    next: TicketStatus,
    settings: SupportSettings
  ): Prisma.SupportTicketUpdateInput {
    const now = new Date();
    const data: Prisma.SupportTicketUpdateInput = { status: next };
    const wasDone =
      ticket.status === TicketStatus.RESOLVED || ticket.status === TicketStatus.CLOSED;
    if (next !== ticket.status) {
      // Every wait on the requester gets its own reminder, counted from its start
      data.awaitingReminderSentAt = null;
      data.awaitingSince = next === TicketStatus.AWAITING_REPLY ? now : null;
    }
    if (next === TicketStatus.RESOLVED) {
      data.resolvedAt = now;
      // One survey per resolution. After a reopen it goes out again only if
      // the last review wasn't "Satisfied" (happy people, and people who
      // ignored the first survey, aren't asked twice).
      const firstRound = !ticket.surveySentAt && !ticket.satisfaction;
      const unhappyBefore =
        !!ticket.satisfaction && ticket.satisfaction !== TicketSatisfaction.SATISFIED;
      const canSurvey =
        settings.survey.enabled &&
        !ticket.isSpam &&
        (ticket.userId || ticket.guestEmail) &&
        !surveyedThisRound(ticket) &&
        !ratedThisRound(ticket) &&
        (firstRound || unhappyBefore);
      data.surveyDueAt = canSurvey
        ? new Date(now.getTime() + settings.survey.delayMinutes * 60_000)
        : null;
    } else if (next === TicketStatus.CLOSED) {
      data.closedAt = now;
      if (ticket.status !== TicketStatus.RESOLVED) data.surveyDueAt = null;
    } else if (wasDone) {
      data.resolvedAt = null;
      data.closedAt = null;
      data.surveyDueAt = null;
      data.reopenCount = { increment: 1 };
      data.reopenedAt = now;
      data.resolutionBreachedAt = null;
      if (settings.sla.enabled) {
        data.resolutionDueAt = dueAfter(
          now,
          settings.sla.resolutionHours[ticket.priority],
          settings
        );
      }
    }
    return data;
  }

  // ── Staff actions ──

  async assignTicket(ticketId: string, adminId: string | null, actor: StaffActor) {
    const ticket = await this.load(ticketId);
    this.assertStaffAccess(ticket, actor);
    if (adminId === ticket.assignedToId) {
      return this.getTicketById(ticketId, actor.id, actor.viewAll);
    }

    let adminName = 'nobody';
    if (adminId) {
      const admin = await prisma.user.findUnique({
        where: { id: adminId },
        select: {
          id: true,
          role: true,
          firstName: true,
          lastName: true,
          email: true,
          isActive: true,
        },
      });
      if (
        !admin ||
        (admin.role !== Role.ADMIN && admin.role !== Role.SUPER_ADMIN) ||
        !admin.isActive
      ) {
        throw new AppError('Invalid admin user', 400, 'INVALID_ADMIN');
      }
      adminName = nameOf(admin);
    }
    await prisma.supportTicket.update({
      where: { id: ticketId },
      data: {
        assignedToId: adminId,
        ...(adminId && ticket.status === TicketStatus.OPEN
          ? { status: TicketStatus.IN_PROGRESS }
          : {}),
      },
    });
    await this.systemNote(
      ticketId,
      adminId ? `Assigned to ${adminName} by ${actor.name}` : `Unassigned by ${actor.name}`
    );
    settleWorkItem('ticket', ticketId);
    if (adminId && adminId !== actor.id) {
      const fresh = await this.load(ticketId);
      this.notifyAssignee(fresh, adminId, actor.name).catch(() => {});
    }
    // An agent who handed their own ticket on can no longer read it
    const keepsAccess = actor.viewAll || adminId === actor.id;
    return keepsAccess
      ? this.getTicketById(ticketId, actor.id, actor.viewAll)
      : { id: ticketId, assignedToId: adminId };
  }

  async updateStatus(
    ticketId: string,
    status: TicketStatus,
    actor: StaffActor,
    note?: string | null
  ) {
    const ticket = await this.load(ticketId);
    this.assertStaffAccess(ticket, actor);
    if (ticket.status === status) return this.getTicketById(ticketId, actor.id, actor.viewAll);
    const settings = await getSupportSettings();
    const updated = await prisma.supportTicket.update({
      where: { id: ticketId },
      data: this.statusData(ticket, status, settings),
      include: ticketInclude,
    });
    await this.systemNote(
      ticketId,
      `Status changed from ${STATUS_LABEL[ticket.status]} to ${STATUS_LABEL[status]} by ${actor.name}`,
      false
    );
    settleWorkItem('ticket', ticketId);
    if (!updated.isSpam) {
      // When the survey is on, it doubles as the "resolved" email
      const skipEmail = status === TicketStatus.RESOLVED && settings.survey.enabled;
      this.notifyRequesterStatus(updated, status, note ?? null, { email: !skipEmail }).catch(
        () => {}
      );
    }
    return this.getTicketById(ticketId, actor.id, actor.viewAll);
  }

  /** The owner closes their own ticket; an agent closes any ticket they can work on. */
  async closeTicket(ticketId: string, closedById: string, staff: StaffActor | null) {
    const ticket = await this.load(ticketId);
    if (staff) {
      return this.updateStatus(ticketId, TicketStatus.CLOSED, staff);
    }
    if (ticket.userId !== closedById) throw new AppError('Forbidden', 403, 'FORBIDDEN');
    if (ticket.status === TicketStatus.CLOSED) return this.getTicketById(ticketId, closedById);
    const settings = await getSupportSettings();
    await prisma.supportTicket.update({
      where: { id: ticketId },
      data: { ...this.statusData(ticket, TicketStatus.CLOSED, settings), surveyDueAt: null },
    });
    await this.systemNote(ticketId, 'Closed by the requester', false);
    settleWorkItem('ticket', ticketId);
    return this.getTicketById(ticketId, closedById);
  }

  /** The owner reopens their resolved or closed ticket. */
  async reopenTicket(ticketId: string, userId: string) {
    const ticket = await this.load(ticketId);
    if (ticket.userId !== userId) throw new AppError('Forbidden', 403, 'FORBIDDEN');
    return this.reopen(ticket, 'Reopened by the requester').then(() =>
      this.getTicketById(ticketId, userId)
    );
  }

  private async reopen(ticket: TicketWithPeople, note: string) {
    if (ticket.status !== TicketStatus.CLOSED && ticket.status !== TicketStatus.RESOLVED) {
      throw new AppError('Only closed or resolved tickets can be reopened', 400, 'INVALID_STATUS');
    }
    if (ticket.isSpam || ticket.mergedIntoId) {
      throw new AppError('This ticket can no longer be reopened', 400, 'INVALID_STATUS');
    }
    const settings = await getSupportSettings();
    const updated = await prisma.supportTicket.update({
      where: { id: ticket.id },
      data: this.statusData(ticket, TicketStatus.OPEN, settings),
      include: ticketInclude,
    });
    await this.systemNote(ticket.id, note, false);
    this.notifyStaffOfReply(updated, requesterOf(updated).name, note, false, 0).catch(() => {});
    return updated;
  }

  /** Priority, category, tags and subject (support.tickets.triage). */
  async triageTicket(
    ticketId: string,
    patch: {
      priority?: TicketPriority;
      category?: TicketCategory;
      tags?: string[];
      subject?: string;
    },
    actor: StaffActor
  ) {
    const ticket = await this.load(ticketId);
    this.assertStaffAccess(ticket, actor);
    const settings = await getSupportSettings();
    const data: Prisma.SupportTicketUpdateInput = {};
    const changes: string[] = [];
    if (patch.priority && patch.priority !== ticket.priority) {
      data.priority = patch.priority;
      changes.push(`priority ${ticket.priority.toLowerCase()} → ${patch.priority.toLowerCase()}`);
      if (settings.sla.enabled && OPEN_STATUSES.includes(ticket.status)) {
        if (!ticket.firstResponseAt) {
          data.firstResponseDueAt = dueAfter(
            ticket.createdAt,
            settings.sla.firstResponseHours[patch.priority],
            settings
          );
          data.firstResponseBreachedAt = null;
        }
        data.resolutionDueAt = dueAfter(
          ticket.createdAt,
          settings.sla.resolutionHours[patch.priority],
          settings
        );
        data.resolutionBreachedAt = null;
      }
    }
    if (patch.category && patch.category !== ticket.category) {
      data.category = patch.category;
      changes.push(`category ${categoryLabel(ticket.category)} → ${categoryLabel(patch.category)}`);
    }
    if (patch.tags) {
      const tags = Array.from(
        new Set(
          patch.tags.map((t) => cleanLine(t, 40).toLowerCase().replace(/\s+/g, '-')).filter(Boolean)
        )
      ).slice(0, 15);
      if (tags.join(',') !== ticket.tags.join(',')) {
        data.tags = tags;
        changes.push(`tags: ${tags.length ? tags.join(', ') : 'none'}`);
      }
    }
    if (patch.subject !== undefined) {
      const subject = cleanLine(patch.subject, 200);
      if (subject.length >= 3 && subject !== ticket.subject) {
        data.subject = subject;
        changes.push(`subject "${ticket.subject}" → "${subject}"`);
      }
    }
    if (changes.length) {
      await prisma.supportTicket.update({ where: { id: ticketId }, data });
      await this.systemNote(ticketId, `${actor.name} changed ${changes.join('; ')}`);
    }
    return this.getTicketById(ticketId, actor.id, actor.viewAll);
  }

  /** Spam: closed quietly, out of the queue and the numbers; reversible. */
  async setSpam(ticketId: string, spam: boolean, actor: StaffActor) {
    const ticket = await this.load(ticketId);
    this.assertStaffAccess(ticket, actor);
    if (ticket.isSpam === spam) return this.getTicketById(ticketId, actor.id, actor.viewAll);
    await prisma.supportTicket.update({
      where: { id: ticketId },
      data: spam
        ? {
            isSpam: true,
            spamMarkedAt: new Date(),
            spamMarkedById: actor.id,
            status: TicketStatus.CLOSED,
            closedAt: new Date(),
            surveyDueAt: null,
          }
        : {
            isSpam: false,
            spamMarkedAt: null,
            spamMarkedById: null,
            status: TicketStatus.OPEN,
            closedAt: null,
          },
    });
    await this.systemNote(
      ticketId,
      spam ? `Marked as spam by ${actor.name}` : `Not spam (restored by ${actor.name})`
    );
    if (spam) settleWorkItem('ticket', ticketId);
    return this.getTicketById(ticketId, actor.id, actor.viewAll);
  }

  /** Fold a duplicate into another ticket; the duplicate closes and points to it. */
  async mergeTickets(sourceId: string, targetNumberOrId: string, actor: StaffActor) {
    const source = await this.load(sourceId);
    this.assertStaffAccess(source, actor);
    const target = await prisma.supportTicket.findFirst({
      where: { OR: [{ id: targetNumberOrId }, { ticketNumber: targetNumberOrId.toUpperCase() }] },
      include: ticketInclude,
    });
    if (!target) throw validationError('target', 'No ticket with that number');
    this.assertStaffAccess(target, actor);
    if (target.id === source.id) throw validationError('target', 'Choose a different ticket');
    if (target.mergedIntoId || target.isSpam) {
      throw validationError('target', 'That ticket was merged or marked as spam');
    }
    if (source.mergedIntoId) throw validationError('target', 'This ticket is already merged');

    await prisma.supportTicket.update({
      where: { id: source.id },
      data: {
        mergedIntoId: target.id,
        status: TicketStatus.CLOSED,
        closedAt: new Date(),
        surveyDueAt: null,
      },
    });
    await this.systemNote(source.id, `Merged into ${target.ticketNumber} by ${actor.name}`, false);
    settleWorkItem('ticket', source.id);
    await this.systemNote(
      target.id,
      `${source.ticketNumber} ("${source.subject}") was merged into this ticket by ${actor.name}`
    );
    const fresh = await this.load(source.id);
    this.notifyRequesterStatus(
      fresh,
      TicketStatus.CLOSED,
      `We've joined this ticket to ${target.ticketNumber}, so the conversation continues there.`,
      {
        url: ticketLink(target),
      }
    ).catch(() => {});
    return this.getTicketById(target.id, actor.id, actor.viewAll);
  }

  /** Turn a ticket that is really a hiring enquiry into one (support.enquiries.manage). */
  async convertToEnquiry(ticketId: string, actor: StaffActor) {
    const ticket = await this.load(ticketId);
    this.assertStaffAccess(ticket, actor);
    if (ticket.convertedEnquiryId) {
      throw new AppError('This ticket was already converted', 409, 'ALREADY_CONVERTED');
    }
    const { hiringEnquiryService } = await import('./hiring-enquiry.service');
    const requester = requesterOf(ticket);
    const enquiry = await hiringEnquiryService.createFromTicket(
      {
        id: ticket.id,
        ticketNumber: ticket.ticketNumber,
        userId: ticket.userId,
        name: requester.name,
        email: requester.email ?? '',
        phone: ticket.requesterPhone,
        subject: ticket.subject,
        description: ticket.description,
        context: {
          surface: ticket.sourceSurface,
          context: ticket.sourceContext,
          pageUrl: ticket.sourceUrl,
          pageTitle: ticket.sourcePageTitle,
          previousUrl: ticket.previousUrl,
          referrer: ticket.referrer,
          clientMeta: ticket.clientMeta,
        },
      },
      actor
    );
    await prisma.supportTicket.update({
      where: { id: ticketId },
      data: {
        convertedEnquiryId: enquiry.id,
        status: TicketStatus.CLOSED,
        closedAt: new Date(),
        surveyDueAt: null,
      },
    });
    await this.systemNote(
      ticketId,
      `Turned into hiring enquiry ${enquiry.enquiryNumber} by ${actor.name}. The hiring team takes it from here.`,
      false
    );
    settleWorkItem('ticket', ticketId);
    return { ticket: await this.getTicketById(ticketId, actor.id, actor.viewAll), enquiry };
  }

  /** The same change on many tickets; each one is checked on its own. */
  async bulkUpdate(
    ids: string[],
    action:
      | { type: 'assign'; assignedToId: string | null }
      | { type: 'status'; status: TicketStatus }
      | { type: 'priority'; priority: TicketPriority }
      | { type: 'category'; category: TicketCategory }
      | { type: 'spam' }
      | { type: 'notSpam' },
    actor: StaffActor
  ) {
    const unique = Array.from(new Set(ids)).slice(0, 100);
    let updated = 0;
    const skipped: Array<{ id: string; reason: string }> = [];
    for (const id of unique) {
      try {
        if (action.type === 'assign') await this.assignTicket(id, action.assignedToId, actor);
        else if (action.type === 'status') await this.updateStatus(id, action.status, actor);
        else if (action.type === 'priority') {
          await this.triageTicket(id, { priority: action.priority }, actor);
        } else if (action.type === 'category') {
          await this.triageTicket(id, { category: action.category }, actor);
        } else await this.setSpam(id, action.type === 'spam', actor);
        updated++;
      } catch (err) {
        skipped.push({ id, reason: (err as Error).message });
      }
    }
    return { updated, skipped };
  }

  // ── Satisfaction ──

  async submitSatisfaction(
    ticketId: string,
    userId: string,
    satisfaction: TicketSatisfaction,
    comment?: string
  ) {
    const ticket = await this.load(ticketId);
    if (ticket.userId !== userId) throw new AppError('Forbidden', 403, 'FORBIDDEN');
    await this.recordSatisfaction(ticket, satisfaction, comment ?? null, 'DASHBOARD');
    return this.getTicketById(ticketId, userId);
  }

  private async recordSatisfaction(
    ticket: TicketWithPeople,
    rating: TicketSatisfaction,
    comment: string | null,
    source: 'DASHBOARD' | 'PORTAL' | 'EMAIL_SURVEY'
  ) {
    if (ticket.isSpam || ticket.mergedIntoId) {
      throw new AppError('This ticket can no longer be rated', 400, 'INVALID_STATUS');
    }
    if (ticket.status !== TicketStatus.RESOLVED && ticket.status !== TicketStatus.CLOSED) {
      throw new AppError('You can rate a ticket once it is resolved', 400, 'INVALID_STATUS');
    }
    const text = comment ? stripTags(comment).slice(0, 1000) || null : null;
    // "Not satisfied" again after a reopen and a new resolution escalates again
    const wasNegative =
      ticket.satisfaction === TicketSatisfaction.NOT_SATISFIED && ratedThisRound(ticket);
    const settings = await getSupportSettings();
    await prisma.supportTicket.update({
      where: { id: ticket.id },
      data: {
        satisfaction: rating,
        satisfactionComment: text,
        satisfactionAt: new Date(),
        satisfactionSource: source,
        surveyDueAt: null,
      },
    });
    const label =
      rating === 'SATISFIED' ? 'Satisfied' : rating === 'NEUTRAL' ? 'Neutral' : 'Not satisfied';
    await this.systemNote(ticket.id, `Rated "${label}"${text ? `: ${text}` : ''}`);

    if (rating === TicketSatisfaction.NOT_SATISFIED && !wasNegative) {
      await prisma.supportTicket.update({
        where: { id: ticket.id },
        data: this.statusData(ticket, TicketStatus.OPEN, settings),
      });
      await this.systemNote(
        ticket.id,
        'Rated "Not satisfied". Ticket reopened and escalated.',
        false
      );
      this.escalate(ticket, text).catch(() => {});
    } else if (
      settings.survey.notifySuperAdmins === 'ALL' &&
      rating !== TicketSatisfaction.NOT_SATISFIED
    ) {
      this.notifyFeedback(ticket, rating, text).catch(() => {});
    }
  }

  // ── The emailed link (guests; rating for everyone) ──

  private async loadByToken(ticketNumber: string, token: string | null | undefined) {
    const ticket = await prisma.supportTicket.findUnique({
      where: { ticketNumber: ticketNumber.toUpperCase() },
      include: ticketInclude,
    });
    if (!ticket || !verifyTicketAccessToken(ticket.id, ticket.accessTokenVersion, token)) {
      throw new AppError('This link is not valid or has expired', 404, 'TICKET_LINK_INVALID');
    }
    return ticket;
  }

  /** What the access link shows: the whole conversation for guests, status only for accounts. */
  async getPublicTicket(ticketNumber: string, token: string | null | undefined) {
    const ticket = await this.loadByToken(ticketNumber, token);
    // A review from before the last reopen belongs to the earlier resolution
    const current = ratedThisRound(ticket);
    const base = {
      id: ticket.id,
      ticketNumber: ticket.ticketNumber,
      subject: ticket.subject,
      category: ticket.category,
      status: ticket.status,
      createdAt: ticket.createdAt,
      updatedAt: ticket.updatedAt,
      resolvedAt: ticket.resolvedAt,
      closedAt: ticket.closedAt,
      satisfaction: current ? ticket.satisfaction : null,
      satisfactionComment: current ? ticket.satisfactionComment : null,
      previousSatisfaction: current ? null : ticket.satisfaction,
      canRate:
        !ticket.isSpam &&
        !ticket.mergedIntoId &&
        (ticket.status === TicketStatus.RESOLVED || ticket.status === TicketStatus.CLOSED),
      mergedInto: ticket.mergedIntoId
        ? await prisma.supportTicket.findUnique({
            where: { id: ticket.mergedIntoId },
            select: { ticketNumber: true },
          })
        : null,
      requesterName: requesterOf(ticket).name,
    };
    if (ticket.userId) {
      return { ...base, requiresSignIn: true, signInUrl: ticketLink(ticket), messages: [] };
    }
    const messages = await prisma.ticketMessage.findMany({
      where: { ticketId: ticket.id, isInternal: false },
      orderBy: { createdAt: 'asc' },
      include: { attachments: true },
    });
    return {
      ...base,
      requiresSignIn: false,
      messages: messages.map((m) => publicMessage(m, false)),
    };
  }

  async addPublicMessage(
    ticketNumber: string,
    token: string | null | undefined,
    input: MessageInput
  ) {
    const ticket = await this.loadByToken(ticketNumber, token);
    if (ticket.userId) {
      throw new AppError('Sign in to reply to this ticket', 403, 'SIGN_IN_REQUIRED');
    }
    return this.addMessage(
      ticket.id,
      { type: 'GUEST', id: null, name: ticket.guestName || 'Guest' },
      { body: input.body, attachments: input.attachments, attachmentKinds: input.attachmentKinds },
      { channel: 'WEB' }
    );
  }

  async reopenPublic(ticketNumber: string, token: string | null | undefined) {
    const ticket = await this.loadByToken(ticketNumber, token);
    if (ticket.userId) throw new AppError('Sign in to reopen this ticket', 403, 'SIGN_IN_REQUIRED');
    await this.reopen(ticket, 'Reopened by the requester');
    return this.getPublicTicket(ticketNumber, token);
  }

  async rateByToken(
    ticketNumber: string,
    token: string | null | undefined,
    rating: TicketSatisfaction,
    comment: string | null,
    fromSurvey: boolean
  ) {
    const ticket = await this.loadByToken(ticketNumber, token);
    await this.recordSatisfaction(ticket, rating, comment, fromSurvey ? 'EMAIL_SURVEY' : 'PORTAL');
    return this.getPublicTicket(ticketNumber, token);
  }

  async publicAttachment(
    ticketNumber: string,
    token: string | null | undefined,
    attachmentId: string,
    thumbnail: boolean
  ) {
    const ticket = await this.loadByToken(ticketNumber, token);
    if (ticket.userId) throw new AppError('Sign in to open this file', 403, 'SIGN_IN_REQUIRED');
    return readAttachment(ticket.id, attachmentId, { staff: false, thumbnail });
  }

  /** An attachment for a signed-in reader (owner or staff with access). */
  async attachmentFor(
    ticketId: string,
    attachmentId: string,
    reader: { userId: string; staff: StaffActor | null },
    thumbnail: boolean
  ) {
    const ticket = await prisma.supportTicket.findUnique({
      where: { id: ticketId },
      select: { userId: true, assignedToId: true },
    });
    if (!ticket) throw new AppError('Ticket not found', 404, 'TICKET_NOT_FOUND');
    const staff = !!reader.staff && (reader.staff.viewAll || ticket.assignedToId === reader.userId);
    if (!staff && ticket.userId !== reader.userId) {
      throw new AppError('Forbidden', 403, 'FORBIDDEN');
    }
    return readAttachment(ticketId, attachmentId, { staff, thumbnail });
  }

  // ── Email replies ──

  /**
   * An inbound email that answers ticket mail ("[TKT-000123]" in the subject).
   * Added to the ticket only when it comes from the requester's own address;
   * returns false otherwise, and the normal inbox handling takes it.
   */
  async ingestEmailReply(email: InboundTicketEmail): Promise<boolean> {
    const number = email.subject?.match(/\[(TKT-\d{6,})\]/i)?.[1]?.toUpperCase();
    if (!number) return false;
    let ticket = await prisma.supportTicket.findUnique({
      where: { ticketNumber: number },
      include: ticketInclude,
    });
    if (!ticket) return false;
    if (ticket.mergedIntoId) {
      const target = await prisma.supportTicket.findUnique({
        where: { id: ticket.mergedIntoId },
        include: ticketInclude,
      });
      if (target) ticket = target;
    }
    const from = (email.from.match(/<([^>]+)>/)?.[1] ?? email.from).trim().toLowerCase();
    const requesterEmail = (ticket.user?.email ?? ticket.guestEmail ?? '').toLowerCase();
    if (!from || from !== requesterEmail) {
      logger.info(`Email for ${number} from a different address went to the inbox instead`);
      return false;
    }
    const exists = await prisma.ticketMessage.findUnique({
      where: { emailMessageId: email.messageId },
      select: { id: true },
    });
    if (exists) return true;
    if (email.automated) {
      // An out-of-office must not reopen a resolved ticket or answer itself;
      // the team still learns the requester may be away
      await this.systemNote(
        ticket.id,
        `An automatic reply from the requester wasn't added to the conversation${email.subject ? `: "${cleanLine(email.subject, 150)}"` : ''}. They may be away.`
      );
      return true;
    }

    const raw = email.text?.trim() ? email.text : htmlToPlainText(email.html ?? '');
    const body = extractEmailReply(raw ?? '');
    const files: UploadedFile[] = (email.attachments ?? [])
      .filter((a) => a.content && a.size > 0)
      .map((a) => ({
        originalname: a.filename || 'attachment',
        mimetype: a.contentType,
        size: a.size,
        buffer: a.content,
      }));
    const subject = email.subject
      ? cleanLine(
          email.subject
            .replace(/\[(TKT-\d{6,})\]/i, '')
            .replace(/^\s*((re|fwd?|aw)\s*:\s*)+/i, 'Re: '),
          200
        )
      : null;
    const sender: Sender = ticket.userId
      ? { type: 'USER', id: ticket.userId, name: requesterOf(ticket).name }
      : { type: 'GUEST', id: null, name: ticket.guestName || from };
    const attempt = (attachments: UploadedFile[]) =>
      this.addMessage(
        ticket!.id,
        sender,
        { body, subject, attachments },
        { channel: 'EMAIL', emailMessageId: email.messageId, reopenClosed: true, plainText: true }
      );
    try {
      await attempt(files);
    } catch (err) {
      if (err instanceof AppError && err.code === 'DUPLICATE_MESSAGE') return true;
      if (err instanceof AppError && err.statusCode === 400 && files.length && body) {
        // Keep the words even if a file was refused
        await attempt([]);
        await this.systemNote(ticket.id, `An emailed attachment was not added: ${err.message}`);
      } else {
        throw err;
      }
    }
    return true;
  }

  // ── Reply help for agents ──

  async replyAssist(ticketId: string, actor: StaffActor) {
    const ticket = await this.load(ticketId);
    this.assertStaffAccess(ticket, actor);
    await ensureDefaultMacros();
    const [macros, lastRequester] = await Promise.all([
      prisma.ticketMacro.findMany({
        where: { isActive: true },
        orderBy: [{ usageCount: 'desc' }, { title: 'asc' }],
      }),
      prisma.ticketMessage.findFirst({
        where: { ticketId, senderType: { in: ['USER', 'GUEST'] }, isInternal: false },
        orderBy: { createdAt: 'desc' },
        select: { body: true },
      }),
    ]);
    const settings = await getSupportSettings();
    const ctx = this.placeholderContext(ticket, actor.name);
    const extra = this.businessPlaceholders(settings);
    const text = `${ticket.subject}\n${ticket.description}\n${htmlToPlainText(lastRequester?.body)}`;
    const suggestions = rankMacros(macros, {
      category: ticket.category,
      audience: ticket.audience,
      text,
    });
    const similar = await similarResolvedReplies({
      id: ticket.id,
      category: ticket.category,
      text,
    });
    return {
      macros: macros.map((m) => ({
        id: m.id,
        title: m.title,
        shortcut: m.shortcut,
        categories: m.categories,
        setStatus: m.setStatus,
        setPriority: m.setPriority,
        addTags: m.addTags,
        usageCount: m.usageCount,
        html: renderPlaceholders(m.body, ctx, extra),
      })),
      suggestions,
      similar,
    };
  }

  private placeholderContext(ticket: TicketWithPeople, agentName: string): PlaceholderContext {
    const r = requesterOf(ticket);
    return {
      requester: { firstName: r.firstName, name: r.name, email: r.email ?? '', role: r.role },
      ticket: {
        number: ticket.ticketNumber,
        subject: ticket.subject,
        category: ticket.category,
        link: ticketLink(ticket),
      },
      agent: { firstName: firstNameOf(agentName), name: agentName },
    };
  }

  private businessPlaceholders(settings: SupportSettings): Record<string, string> {
    return {
      'business.hours': describeBusinessHours(settings.businessHours),
      'business.nextOpening': describeNextOpening(settings.businessHours),
    };
  }

  // ── Auto-replies ──

  /**
   * Run the auto-reply rules for `trigger`. Returns the reply posted (for
   * the confirmation email to carry) or null.
   */
  private async runAutomation(
    trigger: AutomationTrigger,
    ticketId: string,
    latestText: string,
    settings: SupportSettings,
    opts: { emailRequester: boolean }
  ): Promise<string | null> {
    if (!settings.autoReply.enabled) return null;
    const ticket = await this.load(ticketId);
    if (ticket.isSpam || ticket.status === TicketStatus.CLOSED) return null;
    const rule = await pickRule(
      trigger,
      {
        id: ticket.id,
        category: ticket.category,
        priority: ticket.priority,
        audience: ticket.audience,
        sourceSurface: ticket.sourceSurface,
        subject: ticket.subject,
        body: latestText,
      },
      settings
    );
    if (!rule) return null;

    const data: Prisma.SupportTicketUpdateInput = {};
    const done: string[] = [];
    if (rule.setPriority && rule.setPriority !== ticket.priority) {
      data.priority = rule.setPriority;
      done.push(`priority → ${rule.setPriority.toLowerCase()}`);
    }
    if (rule.addTags.length) {
      data.tags = Array.from(new Set([...ticket.tags, ...rule.addTags]));
      done.push(`tags +${rule.addTags.join(', +')}`);
    }
    let assigned: string | null = null;
    if (rule.assignToId && !ticket.assignedToId) {
      const agent = await prisma.user.findFirst({
        where: {
          id: rule.assignToId,
          role: { in: [Role.ADMIN, Role.SUPER_ADMIN] },
          isActive: true,
        },
        select: { id: true },
      });
      if (agent) {
        data.assignedTo = { connect: { id: agent.id } };
        assigned = agent.id;
        done.push('assigned');
      }
    }

    let replyHtml: string | null = null;
    if (rule.replyBody && ticket.autoReplyCount < settings.autoReply.maxPerTicket) {
      replyHtml = sanitizeRichHtml(
        renderPlaceholders(
          rule.replyBody,
          this.placeholderContext(ticket, SYSTEM_NAME),
          this.businessPlaceholders(settings)
        )
      );
      if (isBlankHtml(replyHtml)) replyHtml = null;
    }
    if (replyHtml) data.autoReplyCount = { increment: 1 };
    if (Object.keys(data).length) {
      await prisma.supportTicket.update({ where: { id: ticket.id }, data });
    }

    if (replyHtml) {
      await prisma.ticketMessage.create({
        data: {
          ticketId: ticket.id,
          senderType: 'ADMIN',
          senderName: SYSTEM_NAME,
          body: replyHtml,
          isInternal: false,
          isAutoReply: true,
          channel: 'AUTO',
          automationRuleId: rule.id,
        },
      });
    }
    await this.systemNote(
      ticket.id,
      `Auto-reply rule "${rule.name}" applied${done.length ? `: ${done.join('; ')}` : ''}${replyHtml ? ' (reply sent)' : ''}`,
      true,
      replyHtml ? undefined : rule.id
    );
    recordFiring(rule.id).catch(() => {});

    if (assigned) {
      const fresh = await this.load(ticket.id);
      this.notifyAssignee(fresh, assigned, null).catch(() => {});
    }
    if (replyHtml && opts.emailRequester) {
      const fresh = await this.load(ticket.id);
      this.notifyRequesterReply(fresh, {
        html: replyHtml,
        subject: null,
        agentName: null,
        automated: true,
        attachmentNames: [],
      }).catch(() => {});
    }
    return replyHtml;
  }

  // ── Scheduled work (jobs/support-maintenance.worker.ts) ──

  /** Mark missed first-reply and resolution targets, and tell someone. */
  async runSlaSweep(): Promise<{ firstResponse: number; resolution: number }> {
    const settings = await getSupportSettings();
    if (!settings.sla.enabled) return { firstResponse: 0, resolution: 0 };
    const now = new Date();
    const firstDue = await prisma.supportTicket.findMany({
      where: {
        isSpam: false,
        status: { in: OPEN_STATUSES },
        firstResponseAt: null,
        firstResponseBreachedAt: null,
        firstResponseDueAt: { lt: now },
      },
      include: ticketInclude,
      take: 100,
    });
    const resolutionDue = await prisma.supportTicket.findMany({
      where: {
        isSpam: false,
        status: { in: [TicketStatus.OPEN, TicketStatus.IN_PROGRESS] },
        resolutionBreachedAt: null,
        resolutionDueAt: { lt: now },
      },
      include: ticketInclude,
      take: 100,
    });
    for (const t of firstDue) {
      const marked = await prisma.supportTicket.updateMany({
        where: { id: t.id, firstResponseBreachedAt: null },
        data: { firstResponseBreachedAt: now },
      });
      if (marked.count && settings.sla.notifyOnBreach) {
        this.notifySlaBreach(t, 'first_response', t.firstResponseDueAt!).catch(() => {});
      }
    }
    for (const t of resolutionDue) {
      const marked = await prisma.supportTicket.updateMany({
        where: { id: t.id, resolutionBreachedAt: null },
        data: { resolutionBreachedAt: now },
      });
      if (marked.count && settings.sla.notifyOnBreach) {
        this.notifySlaBreach(t, 'resolution', t.resolutionDueAt!).catch(() => {});
      }
    }
    return { firstResponse: firstDue.length, resolution: resolutionDue.length };
  }

  /** Send the resolution surveys that are due. */
  async dispatchSurveys(): Promise<number> {
    const settings = await getSupportSettings();
    if (!settings.survey.enabled) return 0;
    // A due date is set only when a resolution should be surveyed, and cleared by
    // a reopen or a review, so it alone decides. Closed counts too: a ticket can
    // be resolved and then closed before the survey's delay is up.
    const due = await prisma.supportTicket.findMany({
      where: {
        isSpam: false,
        mergedIntoId: null,
        status: { in: [TicketStatus.RESOLVED, TicketStatus.CLOSED] },
        surveyDueAt: { lte: new Date() },
      },
      include: ticketInclude,
      take: 50,
    });
    let sent = 0;
    for (const t of due) {
      const claimed = await prisma.supportTicket.updateMany({
        where: { id: t.id, surveyDueAt: { not: null, lte: new Date() } },
        data: { surveyDueAt: null, surveySentAt: new Date() },
      });
      if (!claimed.count) continue;
      const r = requesterOf(t);
      if (!r.email) continue;
      const lastAgent = await prisma.ticketMessage.findFirst({
        where: { ticketId: t.id, senderType: 'ADMIN', isInternal: false, isAutoReply: false },
        orderBy: { createdAt: 'desc' },
        select: { body: true, senderName: true },
      });
      const tmpl = ticketSurvey({
        name: r.firstName,
        ticketNumber: t.ticketNumber,
        subject: t.subject,
        categoryLabel: categoryLabel(t.category),
        surveyGroup: SUPPORT_CATEGORIES[t.category]?.surveyGroup ?? 'general',
        agentName: lastAgent?.senderName ?? (t.assignedTo ? nameOf(t.assignedTo) : null),
        resolutionExcerpt: lastAgent ? excerpt(lastAgent.body, 280) : null,
        satisfiedUrl: ticketFeedbackUrl(t, 'SATISFIED'),
        neutralUrl: ticketFeedbackUrl(t, 'NEUTRAL'),
        notSatisfiedUrl: ticketFeedbackUrl(t, 'NOT_SATISFIED'),
        ticketUrl: ticketLink(t),
      });
      try {
        if (t.userId && t.user) {
          await notificationService.send({
            userId: t.userId,
            title: `How did we do on ${t.ticketNumber}?`,
            message: `Your ticket "${t.subject}" is resolved. Tell us how it went.`,
            type: NotificationType.INFO,
            category: 'support_ticket',
            link: ticketLink(t).replace(/^https?:\/\/[^/]+/, ''),
            channels: ['in_app', 'email'],
            emailOptions: { to: t.user.email, ...tmpl },
          });
          // The rating page itself (preselects nothing, records nothing until Submit)
          notificationService
            .sendWhatsappTemplate(
              t.userId,
              ticketFeedbackRequestWhatsapp(t.ticketNumber, t.subject, ticketFeedbackUrl(t)),
              { category: 'support_ticket', method: 'ticketFeedbackRequest' }
            )
            .catch(() => {});
        } else {
          await emailService.sendEmail({
            to: r.email,
            subject: tmpl.subject,
            html: tmpl.html,
            text: tmpl.text,
          });
        }
        sent++;
      } catch (err) {
        logger.warn(`Survey email for ${t.ticketNumber} failed: ${(err as Error).message}`);
      }
    }
    return sent;
  }

  /** Close resolved tickets after a while; remind, then close, tickets waiting on the requester. */
  async runAutoClose(): Promise<{
    closedResolved: number;
    reminded: number;
    closedAwaiting: number;
  }> {
    const settings = await getSupportSettings();
    const result = { closedResolved: 0, reminded: 0, closedAwaiting: 0 };
    if (!settings.autoClose.enabled) return result;
    const day = 24 * 60 * 60_000;
    const now = Date.now();

    // Each ticket closed gets an entry (audit/system-changes.ts)
    const autoClosed: SystemChange[] = [];
    const resolved = await prisma.supportTicket.findMany({
      where: {
        status: TicketStatus.RESOLVED,
        resolvedAt: { lt: new Date(now - settings.autoClose.resolvedAfterDays * day) },
      },
      select: { id: true, userId: true },
      take: 200,
    });
    for (const t of resolved) {
      const closed = await prisma.supportTicket.updateMany({
        where: { id: t.id, status: TicketStatus.RESOLVED },
        data: { status: TicketStatus.CLOSED, closedAt: new Date() },
      });
      if (closed.count) {
        result.closedResolved++;
        autoClosed.push({
          entityId: t.id,
          subjectId: t.userId,
          changes: { status: { before: TicketStatus.RESOLVED, after: TicketStatus.CLOSED } },
          reason: `Closed ${settings.autoClose.resolvedAfterDays} days after it was resolved`,
        });
        await this.systemNote(
          t.id,
          `Closed automatically ${settings.autoClose.resolvedAfterDays} days after it was resolved`,
          false
        );
      }
    }

    const remindBefore = new Date(now - settings.autoClose.awaitingReminderDays * day);
    const toRemind = await prisma.supportTicket.findMany({
      where: {
        isSpam: false,
        status: TicketStatus.AWAITING_REPLY,
        awaitingReminderSentAt: null,
        // Counted from when this wait began (tickets waiting since before
        // 25 Oct 2026 have no start, so the last agent reply stands in)
        OR: [
          { awaitingSince: { lt: remindBefore } },
          { awaitingSince: null, lastAgentReplyAt: { lt: remindBefore } },
        ],
      },
      include: ticketInclude,
      take: 100,
    });
    for (const t of toRemind) {
      const claimed = await prisma.supportTicket.updateMany({
        where: { id: t.id, awaitingReminderSentAt: null, status: TicketStatus.AWAITING_REPLY },
        data: { awaitingReminderSentAt: new Date() },
      });
      if (!claimed.count) continue;
      result.reminded++;
      const r = requesterOf(t);
      if (!r.email) continue;
      const tmpl = ticketAwaitingReminder({
        name: r.firstName,
        ticketNumber: t.ticketNumber,
        subject: t.subject,
        ticketUrl: ticketLink(t),
        closeInDays: settings.autoClose.awaitingCloseDays,
      });
      this.emailRequester(t, tmpl, `We're waiting for your reply on ${t.ticketNumber}`).catch(
        () => {}
      );
      if (t.userId) {
        notificationService
          .sendWhatsappTemplate(
            t.userId,
            ticketAwaitingReplyWhatsapp(
              t.ticketNumber,
              t.subject,
              settings.autoClose.awaitingCloseDays,
              ticketLink(t)
            ),
            { category: 'support_ticket', method: 'ticketAwaitingReply' }
          )
          .catch(() => {});
      }
    }

    const toClose = await prisma.supportTicket.findMany({
      where: {
        status: TicketStatus.AWAITING_REPLY,
        awaitingReminderSentAt: { lt: new Date(now - settings.autoClose.awaitingCloseDays * day) },
      },
      include: ticketInclude,
      take: 100,
    });
    for (const t of toClose) {
      const closed = await prisma.supportTicket.updateMany({
        where: { id: t.id, status: TicketStatus.AWAITING_REPLY },
        data: { status: TicketStatus.CLOSED, closedAt: new Date(), surveyDueAt: null },
      });
      if (!closed.count) continue;
      result.closedAwaiting++;
      autoClosed.push({
        entityId: t.id,
        subjectId: t.userId,
        changes: { status: { before: TicketStatus.AWAITING_REPLY, after: TicketStatus.CLOSED } },
        reason: 'No reply after the reminder',
      });
      await this.systemNote(
        t.id,
        "Closed automatically: we didn't hear back after the reminder",
        false
      );
      if (!t.isSpam) {
        this.notifyRequesterStatus(
          t,
          TicketStatus.CLOSED,
          "We closed it because we didn't hear back. Reply any time to reopen it."
        ).catch(() => {});
      }
    }
    if (autoClosed.length) {
      const { recordSystemChanges } = await import('../audit/system-changes');
      await recordSystemChanges('TICKET_CLOSED_AUTOMATICALLY', 'SupportTicket', autoClosed);
    }
    return result;
  }

  // ── Numbers for the dashboards ──

  async listAssignableAgents() {
    const admins = await prisma.user.findMany({
      where: { role: { in: [Role.ADMIN, Role.SUPER_ADMIN] }, isActive: true, isSuspended: false },
      select: { id: true, firstName: true, lastName: true, email: true, role: true },
      orderBy: [{ firstName: 'asc' }, { email: 'asc' }],
    });
    const allowed = await Promise.all(
      admins.map((a) =>
        a.role === Role.SUPER_ADMIN
          ? Promise.resolve(true)
          : Promise.all([
              can(a.id, a.role, 'support.tickets.view').catch(() => false),
              can(a.id, a.role, 'support.tickets.view_all').catch(() => false),
            ]).then(([own, all]) => own || all)
      )
    );
    return admins.filter((_, i) => allowed[i]).map(({ role: _r, ...a }) => a);
  }

  async getTicketStats() {
    const notSpam = { isSpam: false };
    const count = (where: Prisma.SupportTicketWhereInput) =>
      prisma.supportTicket.count({ where: { ...notSpam, ...where } });
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const [
      total,
      open,
      inProgress,
      awaitingReply,
      resolved,
      closed,
      todayNew,
      todayResolved,
      unassigned,
      breached,
      spam,
    ] = await Promise.all([
      count({}),
      count({ status: TicketStatus.OPEN }),
      count({ status: TicketStatus.IN_PROGRESS }),
      count({ status: TicketStatus.AWAITING_REPLY }),
      count({ status: TicketStatus.RESOLVED }),
      count({ status: TicketStatus.CLOSED }),
      count({ createdAt: { gte: todayStart } }),
      count({ resolvedAt: { gte: todayStart } }),
      count({ status: { in: OPEN_STATUSES }, assignedToId: null }),
      count({
        status: { in: OPEN_STATUSES },
        OR: [{ firstResponseBreachedAt: { not: null } }, { resolutionBreachedAt: { not: null } }],
      }),
      prisma.supportTicket.count({ where: { isSpam: true } }),
    ]);

    const responded = await prisma.supportTicket.findMany({
      where: { ...notSpam, firstResponseAt: { not: null } },
      select: { createdAt: true, firstResponseAt: true },
      take: 100,
      orderBy: { createdAt: 'desc' },
    });
    const avgResponseTimeHours = responded.length
      ? Math.round(
          (responded.reduce(
            (s, t) => s + (t.firstResponseAt!.getTime() - t.createdAt.getTime()),
            0
          ) /
            responded.length /
            3_600_000) *
            10
        ) / 10
      : 0;
    const [satisfiedCount, ratedCount] = await Promise.all([
      count({ satisfaction: TicketSatisfaction.SATISFIED }),
      count({ satisfaction: { not: null } }),
    ]);
    return {
      total,
      open,
      inProgress,
      awaitingReply,
      resolved,
      closed,
      todayNew,
      todayResolved,
      avgResponseTimeHours,
      satisfactionRate: ratedCount > 0 ? Math.round((satisfiedCount / ratedCount) * 100) : 0,
      unassigned,
      slaBreachedOpen: breached,
      spam,
    };
  }

  /** Detailed analytics for the super-admin dashboard. */
  async getTicketAnalytics(startDate?: Date, endDate?: Date) {
    const start = startDate || new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const end = endDate || new Date();
    const range: Prisma.SupportTicketWhereInput = {
      createdAt: { gte: start, lte: end },
      isSpam: false,
    };

    const [byCategory, byStatus, bySatisfaction, bySource, byAudience, byPriority] =
      await Promise.all([
        prisma.supportTicket.groupBy({ by: ['category'], where: range, _count: { id: true } }),
        prisma.supportTicket.groupBy({ by: ['status'], where: range, _count: { id: true } }),
        prisma.supportTicket.groupBy({
          by: ['satisfaction'],
          where: { ...range, satisfaction: { not: null } },
          _count: { id: true },
        }),
        prisma.supportTicket.groupBy({ by: ['sourceSurface'], where: range, _count: { id: true } }),
        prisma.supportTicket.groupBy({ by: ['audience'], where: range, _count: { id: true } }),
        prisma.supportTicket.groupBy({ by: ['priority'], where: range, _count: { id: true } }),
      ]);

    const rows = await prisma.supportTicket.findMany({
      where: range,
      select: {
        createdAt: true,
        resolvedAt: true,
        firstResponseAt: true,
        firstResponseDueAt: true,
        resolutionDueAt: true,
        firstResponseBreachedAt: true,
        resolutionBreachedAt: true,
        satisfaction: true,
        category: true,
        assignedToId: true,
        surveySentAt: true,
        satisfactionSource: true,
        status: true,
      },
      orderBy: { createdAt: 'asc' },
    });

    const dailyVolume: Record<string, { created: number; resolved: number }> = {};
    const csat: Record<string, { rated: number; satisfied: number }> = {};
    const agents: Record<
      string,
      {
        assigned: number;
        resolved: number;
        responseMs: number;
        responses: number;
        rated: number;
        satisfied: number;
      }
    > = {};
    let frMet = 0;
    let frMissed = 0;
    let resMet = 0;
    let resMissed = 0;
    let surveysSent = 0;
    let surveyAnswers = 0;
    for (const t of rows) {
      const day = t.createdAt.toISOString().split('T')[0];
      (dailyVolume[day] ??= { created: 0, resolved: 0 }).created++;
      if (t.resolvedAt) {
        const rd = t.resolvedAt.toISOString().split('T')[0];
        (dailyVolume[rd] ??= { created: 0, resolved: 0 }).resolved++;
      }
      if (t.firstResponseDueAt) {
        if (
          t.firstResponseBreachedAt ||
          (t.firstResponseAt && t.firstResponseAt > t.firstResponseDueAt)
        ) {
          frMissed++;
        } else if (t.firstResponseAt) frMet++;
      }
      if (t.resolutionDueAt && t.resolvedAt) {
        if (t.resolvedAt > t.resolutionDueAt || t.resolutionBreachedAt) resMissed++;
        else resMet++;
      } else if (t.resolutionBreachedAt) resMissed++;
      if (t.satisfaction) {
        const c = (csat[t.category] ??= { rated: 0, satisfied: 0 });
        c.rated++;
        if (t.satisfaction === 'SATISFIED') c.satisfied++;
      }
      if (t.surveySentAt) {
        surveysSent++;
        if (t.satisfactionSource === 'EMAIL_SURVEY') surveyAnswers++;
      }
      if (t.assignedToId) {
        const a = (agents[t.assignedToId] ??= {
          assigned: 0,
          resolved: 0,
          responseMs: 0,
          responses: 0,
          rated: 0,
          satisfied: 0,
        });
        a.assigned++;
        if (t.resolvedAt) a.resolved++;
        if (t.firstResponseAt) {
          a.responseMs += t.firstResponseAt.getTime() - t.createdAt.getTime();
          a.responses++;
        }
        if (t.satisfaction) {
          a.rated++;
          if (t.satisfaction === 'SATISFIED') a.satisfied++;
        }
      }
    }

    const agentIds = Object.keys(agents);
    const agentUsers = agentIds.length
      ? await prisma.user.findMany({
          where: { id: { in: agentIds } },
          select: { id: true, firstName: true, lastName: true, email: true },
        })
      : [];
    const openByAgent = agentIds.length
      ? await prisma.supportTicket.groupBy({
          by: ['assignedToId'],
          where: { assignedToId: { in: agentIds }, status: { in: OPEN_STATUSES }, isSpam: false },
          _count: { id: true },
        })
      : [];

    const now = Date.now();
    const openTickets = await prisma.supportTicket.findMany({
      where: { isSpam: false, status: { in: OPEN_STATUSES } },
      select: { createdAt: true },
    });
    const backlog = { underDay: 0, oneToThree: 0, threeToSeven: 0, overWeek: 0 };
    for (const t of openTickets) {
      const days = (now - t.createdAt.getTime()) / 86_400_000;
      if (days < 1) backlog.underDay++;
      else if (days < 3) backlog.oneToThree++;
      else if (days < 7) backlog.threeToSeven++;
      else backlog.overWeek++;
    }

    const [escalatedTickets, recentFeedback] = await Promise.all([
      prisma.supportTicket.findMany({
        where: { satisfaction: TicketSatisfaction.NOT_SATISFIED, ...range },
        include: {
          user: { select: { id: true, firstName: true, lastName: true, email: true } },
          assignedTo: { select: { id: true, firstName: true, lastName: true } },
        },
        orderBy: { updatedAt: 'desc' },
        take: 20,
      }),
      prisma.supportTicket.findMany({
        where: { ...range, satisfaction: { not: null } },
        select: {
          id: true,
          ticketNumber: true,
          subject: true,
          category: true,
          satisfaction: true,
          satisfactionComment: true,
          satisfactionAt: true,
          satisfactionSource: true,
          assignedTo: { select: { firstName: true, lastName: true } },
        },
        orderBy: { satisfactionAt: { sort: 'desc', nulls: 'last' } },
        take: 15,
      }),
    ]);

    const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : null);
    return {
      byCategory: byCategory.map((c) => ({ category: c.category, count: c._count.id })),
      byStatus: byStatus.map((s) => ({ status: s.status, count: s._count.id })),
      bySatisfaction: bySatisfaction.map((s) => ({
        satisfaction: s.satisfaction,
        count: s._count.id,
      })),
      bySource: bySource.map((s) => ({
        surface: s.sourceSurface,
        label: surfaceLabel(s.sourceSurface),
        count: s._count.id,
      })),
      byAudience: byAudience.map((s) => ({ audience: s.audience ?? 'GUEST', count: s._count.id })),
      byPriority: byPriority.map((s) => ({ priority: s.priority, count: s._count.id })),
      dailyVolume: Object.entries(dailyVolume)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, d]) => ({ date, ...d })),
      sla: {
        firstResponseMet: frMet,
        firstResponseMissed: frMissed,
        firstResponseRate: pct(frMet, frMet + frMissed),
        resolutionMet: resMet,
        resolutionMissed: resMissed,
        resolutionRate: pct(resMet, resMet + resMissed),
      },
      csatByCategory: Object.entries(csat).map(([category, c]) => ({
        category,
        rated: c.rated,
        satisfied: c.satisfied,
        rate: pct(c.satisfied, c.rated),
      })),
      survey: {
        sent: surveysSent,
        answered: surveyAnswers,
        responseRate: pct(surveyAnswers, surveysSent),
      },
      agents: agentIds
        .map((id) => {
          const a = agents[id];
          const u = agentUsers.find((x) => x.id === id);
          return {
            id,
            name: u ? nameOf(u) : 'Former agent',
            assigned: a.assigned,
            resolved: a.resolved,
            openNow: openByAgent.find((o) => o.assignedToId === id)?._count.id ?? 0,
            avgFirstResponseHours: a.responses
              ? Math.round((a.responseMs / a.responses / 3_600_000) * 10) / 10
              : null,
            csatRate: pct(a.satisfied, a.rated),
          };
        })
        .sort((x, y) => y.resolved - x.resolved),
      backlog,
      escalatedTickets,
      recentFeedback,
    };
  }

  // ── Notifications ──

  private async emailRequester(
    ticket: TicketWithPeople,
    tmpl: { subject: string; html: string; text?: string },
    inAppTitle: string,
    inAppMessage?: string
  ) {
    if (ticket.userId && ticket.user) {
      await notificationService.send({
        userId: ticket.userId,
        title: inAppTitle,
        message: inAppMessage ?? `"${ticket.subject}"`,
        type: NotificationType.INFO,
        category: 'support_ticket',
        link: ticketLink(ticket).replace(/^https?:\/\/[^/]+/, ''),
        channels: ['in_app', 'fcm', 'web_push', 'email'],
        emailOptions: { to: ticket.user.email, ...tmpl },
      });
      return;
    }
    if (ticket.guestEmail) {
      await emailService.sendEmail({
        to: ticket.guestEmail,
        subject: tmpl.subject,
        html: tmpl.html,
        text: tmpl.text,
      });
    }
  }

  private async sendConfirmation(
    ticket: TicketWithPeople,
    settings: SupportSettings,
    attachmentNames: string[],
    noteHtml: string | null
  ) {
    const r = requesterOf(ticket);
    if (!r.email) return;
    const tmpl = ticketConfirmation({
      name: r.firstName,
      ticketNumber: ticket.ticketNumber,
      subject: ticket.subject,
      categoryLabel: categoryLabel(ticket.category),
      ticketUrl: ticketLink(ticket),
      responseTime: this.responseTimeLabel(ticket.priority, settings),
      callbackRequested: !!ticket.callbackWindow && !!ticket.requesterPhone,
      phone: ticket.requesterPhone,
      attachmentNames,
      noteHtml,
    });
    if (ticket.userId && ticket.user) {
      // The help centre already shows the ticket; the email is the receipt
      await emailService.sendEmail({
        to: ticket.user.email,
        subject: tmpl.subject,
        html: tmpl.html,
        text: tmpl.text,
      });
      return;
    }
    await emailService.sendEmail({
      to: r.email,
      subject: tmpl.subject,
      html: tmpl.html,
      text: tmpl.text,
    });
  }

  private async notifyNewTicket(
    ticket: TicketWithPeople,
    settings: SupportSettings,
    attachmentCount: number
  ) {
    const r = requesterOf(ticket);
    let recipients: Array<{ id: string; email: string }>;
    if (settings.alerts.newTicket === 'ASSIGNEE' && ticket.assignedTo) {
      recipients = [{ id: ticket.assignedTo.id, email: ticket.assignedTo.email }];
    } else {
      recipients = await this.queueAgents();
    }
    const tmpl = ticketNewAdmin({
      ticketNumber: ticket.ticketNumber,
      subject: ticket.subject,
      requesterName: r.name,
      requesterKind: r.kind,
      email: r.email,
      categoryLabel: categoryLabel(ticket.category),
      priority: ticket.priority.toLowerCase(),
      sourceLabel: surfaceLabel(ticket.sourceSurface, ticket.sourceContext),
      pageUrl: ticket.sourceUrl,
      excerpt: excerpt(ticket.description, 400),
      attachmentCount,
      ticketId: ticket.id,
    });
    for (const admin of recipients) {
      notificationService
        .send({
          userId: admin.id,
          title: `New ticket: ${ticket.ticketNumber}`,
          message: `${r.name} (${r.kind}) asked: "${ticket.subject}"`,
          type:
            ticket.priority === 'HIGH' || ticket.priority === 'URGENT'
              ? NotificationType.WARNING
              : NotificationType.INFO,
          category: 'support_ticket',
          link: `/admin/tickets/${ticket.id}`,
          metadata: workItem('ticket', ticket.id, 'new'),
          channels: ['in_app', 'fcm', 'web_push', 'email'],
          emailOptions: { to: admin.email, ...tmpl },
        })
        .catch(() => {});
    }
    const known = new Set(recipients.map((a) => a.email.toLowerCase()));
    for (const to of settings.alerts.extraEmails) {
      if (known.has(to.toLowerCase())) continue;
      emailService
        .sendEmail({ to, subject: tmpl.subject, html: tmpl.html, text: tmpl.text })
        .catch(() => {});
    }
  }

  private async notifyStaffOfReply(
    ticket: TicketWithPeople,
    senderName: string,
    text: string,
    viaEmail: boolean,
    attachmentCount: number
  ) {
    const recipients =
      ticket.assignedTo && ticket.assignedToId
        ? [{ id: ticket.assignedTo.id, email: ticket.assignedTo.email }]
        : await this.queueAgents();
    const tmpl = ticketReplyAdmin({
      ticketNumber: ticket.ticketNumber,
      subject: ticket.subject,
      senderName,
      excerpt: text.slice(0, 600),
      viaEmail,
      attachmentCount,
      ticketId: ticket.id,
    });
    for (const admin of recipients) {
      notificationService
        .send({
          userId: admin.id,
          title: `Reply on ${ticket.ticketNumber}`,
          message: `${senderName} replied: "${text.substring(0, 100)}${text.length > 100 ? '…' : ''}"`,
          type: NotificationType.INFO,
          category: 'support_ticket',
          link: `/admin/tickets/${ticket.id}`,
          metadata: workItem('ticket', ticket.id, 'reply'),
          channels: ['in_app', 'fcm', 'web_push', 'email'],
          emailOptions: { to: admin.email, ...tmpl },
        })
        .catch(() => {});
    }
  }

  private async notifyRequesterReply(
    ticket: TicketWithPeople,
    reply: {
      html: string;
      subject: string | null;
      agentName: string | null;
      automated: boolean;
      attachmentNames: string[];
    }
  ) {
    const r = requesterOf(ticket);
    const args = {
      name: r.firstName,
      ticketNumber: ticket.ticketNumber,
      subject: ticket.subject,
      replySubject: reply.subject,
      messageHtml: reply.html,
      agentName: reply.agentName,
      ticketUrl: ticketLink(ticket),
      automated: reply.automated,
      attachmentNames: reply.attachmentNames,
    };
    if (ticket.userId && ticket.user) {
      await this.emailRequester(
        ticket,
        ticketReplyUser(args),
        `Reply on ${ticket.ticketNumber}`,
        `Support team responded to: "${ticket.subject}"`
      );
      if (!reply.automated) {
        // Through the notification service: verified number, WhatsApp setting, inbox opt-outs
        notificationService
          .sendWhatsappTemplate(
            ticket.userId,
            ticketReplyWhatsapp(ticket.ticketNumber, ticket.subject.substring(0, 50)),
            { category: 'support_ticket', method: 'ticketReply' }
          )
          .catch(() => {});
      }
      return;
    }
    if (ticket.guestEmail) {
      const tmpl = ticketReplyGuest(args);
      await emailService
        .sendEmail({
          to: ticket.guestEmail,
          subject: tmpl.subject,
          html: tmpl.html,
          text: tmpl.text,
        })
        .catch((err) => logger.warn('Failed to send guest ticket reply email', { error: err }));
    }
  }

  private async notifyRequesterStatus(
    ticket: TicketWithPeople,
    status: TicketStatus,
    note: string | null,
    opts: { email?: boolean; url?: string } = {}
  ) {
    const r = requesterOf(ticket);
    const label = STATUS_LABEL[status];
    const url = opts.url ?? ticketLink(ticket);
    const tmpl = ticketStatusChange({
      name: r.firstName,
      ticketNumber: ticket.ticketNumber,
      subject: ticket.subject,
      statusLabel: label,
      ticketUrl: url,
      note,
    });
    if (ticket.userId && ticket.user) {
      await notificationService.send({
        userId: ticket.userId,
        title: `Ticket ${ticket.ticketNumber}: ${label.toLowerCase()}`,
        message: `Your ticket "${ticket.subject}" is now ${label.toLowerCase()}.${status === TicketStatus.RESOLVED ? ' Tell us how we did.' : ''}`,
        type: status === TicketStatus.RESOLVED ? NotificationType.SUCCESS : NotificationType.INFO,
        category: 'support_ticket',
        link: url.replace(/^https?:\/\/[^/]+/, ''),
        channels:
          opts.email === false
            ? ['in_app', 'fcm', 'web_push']
            : ['in_app', 'fcm', 'web_push', 'email'],
        emailOptions: opts.email === false ? undefined : { to: ticket.user.email, ...tmpl },
      });
      notificationService
        .sendWhatsappTemplate(
          ticket.userId,
          ticketStatusUpdateWhatsapp(ticket.ticketNumber, label.toLowerCase()),
          { category: 'support_ticket', method: 'ticketStatus' }
        )
        .catch(() => {});
      return;
    }
    if (ticket.guestEmail && opts.email !== false) {
      await emailService.sendEmail({
        to: ticket.guestEmail,
        subject: tmpl.subject,
        html: tmpl.html,
        text: tmpl.text,
      });
    }
  }

  private async notifyAssignee(
    ticket: TicketWithPeople,
    adminId: string,
    assignedBy: string | null
  ) {
    const admin = await prisma.user.findUnique({
      where: { id: adminId },
      select: { id: true, email: true, firstName: true, lastName: true },
    });
    if (!admin) return;
    const r = requesterOf(ticket);
    const tmpl = ticketAssignedAgent({
      agentName: admin.firstName,
      ticketNumber: ticket.ticketNumber,
      subject: ticket.subject,
      requesterName: r.name,
      categoryLabel: categoryLabel(ticket.category),
      priority: ticket.priority.toLowerCase(),
      dueLabel:
        !ticket.firstResponseAt && ticket.firstResponseDueAt
          ? this.whenLabel(ticket.firstResponseDueAt)
          : null,
      assignedBy,
      ticketId: ticket.id,
    });
    await notificationService.send({
      userId: admin.id,
      title: `Assigned to you: ${ticket.ticketNumber}`,
      message: `"${ticket.subject}" from ${r.name}`,
      type: NotificationType.INFO,
      category: 'support_ticket',
      link: `/admin/tickets/${ticket.id}`,
      metadata: workItem('ticket', ticket.id, 'assigned'),
      channels: ['in_app', 'fcm', 'web_push', 'email'],
      emailOptions: { to: admin.email, ...tmpl },
    });
  }

  private async notifySlaBreach(
    ticket: TicketWithPeople,
    kind: 'first_response' | 'resolution',
    due: Date
  ) {
    const recipients =
      ticket.assignedTo && ticket.assignedToId
        ? [{ id: ticket.assignedTo.id, email: ticket.assignedTo.email }]
        : await this.queueAgents();
    const tmpl = ticketSlaBreached({
      ticketNumber: ticket.ticketNumber,
      subject: ticket.subject,
      kind,
      dueLabel: this.whenLabel(due),
      priority: ticket.priority.toLowerCase(),
      assigneeName: ticket.assignedTo ? nameOf(ticket.assignedTo) : null,
      ticketId: ticket.id,
    });
    for (const admin of recipients) {
      notificationService
        .send({
          userId: admin.id,
          title: `SLA missed: ${ticket.ticketNumber}`,
          message: `${kind === 'first_response' ? 'First reply' : 'Resolution'} overdue on "${ticket.subject}"`,
          type: NotificationType.WARNING,
          category: 'support_ticket',
          link: `/admin/tickets/${ticket.id}`,
          metadata: workItem('ticket', ticket.id, 'sla'),
          channels: ['in_app', 'fcm', 'web_push', 'email'],
          emailOptions: { to: admin.email, ...tmpl },
        })
        .catch(() => {});
    }
  }

  private async escalate(ticket: TicketWithPeople, comment: string | null) {
    const superAdmins = await prisma.user.findMany({
      where: { role: Role.SUPER_ADMIN, isActive: true },
      select: { id: true, email: true },
    });
    const recipients = [...superAdmins];
    if (ticket.assignedTo && !recipients.some((s) => s.id === ticket.assignedTo!.id)) {
      recipients.push({ id: ticket.assignedTo.id, email: ticket.assignedTo.email });
    }
    const tmpl = ticketEscalation({
      ticketNumber: ticket.ticketNumber,
      subject: ticket.subject,
      categoryLabel: categoryLabel(ticket.category),
      agentName: ticket.assignedTo ? nameOf(ticket.assignedTo) : null,
      comment,
      ticketId: ticket.id,
    });
    for (const sa of recipients) {
      notificationService
        .send({
          userId: sa.id,
          title: `Escalation: ${ticket.ticketNumber}`,
          message: `Rated "Not satisfied": "${ticket.subject}"`,
          type: NotificationType.WARNING,
          category: 'support_ticket_escalation',
          link: `/admin/tickets/${ticket.id}`,
          metadata: workItem('ticket', ticket.id, 'escalation'),
          channels: ['in_app', 'fcm', 'web_push', 'email'],
          emailOptions: { to: sa.email, ...tmpl },
        })
        .catch(() => {});
    }
  }

  private async notifyFeedback(
    ticket: TicketWithPeople,
    rating: TicketSatisfaction,
    comment: string | null
  ) {
    const superAdmins = await prisma.user.findMany({
      where: { role: Role.SUPER_ADMIN, isActive: true },
      select: { id: true, email: true },
    });
    const tmpl = ticketFeedbackAdmin({
      ticketNumber: ticket.ticketNumber,
      subject: ticket.subject,
      rating,
      comment,
      categoryLabel: categoryLabel(ticket.category),
      agentName: ticket.assignedTo ? nameOf(ticket.assignedTo) : null,
      requesterName: requesterOf(ticket).name,
      ticketId: ticket.id,
    });
    for (const sa of superAdmins) {
      notificationService
        .send({
          userId: sa.id,
          title: `Review on ${ticket.ticketNumber}`,
          message: `Rated "${rating === 'SATISFIED' ? 'Satisfied' : 'Neutral'}": "${ticket.subject}"`,
          type: NotificationType.INFO,
          category: 'support_ticket',
          link: `/admin/tickets/${ticket.id}`,
          // For reading: it never settles
          metadata: workItem('ticket', ticket.id, 'review'),
          channels: ['in_app', 'email'],
          emailOptions: { to: sa.email, ...tmpl },
        })
        .catch(() => {});
    }
  }

  private whenLabel(d: Date): string {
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
}

export const ticketService = new TicketService();
