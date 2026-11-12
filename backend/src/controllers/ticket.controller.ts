import type { Request, Response, NextFunction } from 'express';
import type { TicketStatus } from '@prisma/client';
import {
  ticketService,
  type StaffActor,
  type SubmissionContext,
  type TicketListFilters,
} from '../services/ticket.service';
import type { UploadedFile } from '../services/support-attachment.service';
import { ticketInsights } from '../services/support-insight.service';
import { assertPermission, hasPermission } from '../middleware/require-permission';
import { sendDocument } from '../utils/send-document';
import { AppError } from '../middleware/error';
import { readListSort } from '../utils/list-sort';
import { trackServerEvent } from '../tracking/ingest';

/**
 * Help desk tickets. Staff identity on a ticket is the reply permission;
 * reach across the queue is `support.tickets.view_all` (StaffActor.viewAll),
 * otherwise only the agent's own assignments (helpdesk plan D17).
 */

const isAdminRole = (req: Request) =>
  req.user?.role === 'ADMIN' || req.user?.role === 'SUPER_ADMIN';

const displayName = (req: Request) =>
  [req.user!.firstName, req.user!.lastName].filter(Boolean).join(' ') || req.user!.email;

async function staffActor(req: Request): Promise<StaffActor> {
  return {
    id: req.user!.id,
    name: displayName(req),
    viewAll: await hasPermission(req, 'support.tickets.view_all'),
  };
}

/** The page context the form sent, plus what only the server knows. */
function submissionContext(req: Request): SubmissionContext {
  const ctx = (req.body?.context ?? {}) as SubmissionContext;
  return {
    ...ctx,
    userAgent: req.get('user-agent') ?? null,
    ip: req.ip ?? null,
  };
}

const files = (req: Request) => (req.files as UploadedFile[] | undefined) ?? [];

/** A filled honeypot: answer like a success and keep nothing. */
const isBot = (req: Request) =>
  typeof req.body?.website === 'string' && req.body.website.trim().length > 0;

export const createTicket = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (isBot(req)) {
      res.status(201).json({
        status: 'success',
        message: "Thanks, we've received your message.",
        data: { id: null, ticketNumber: null },
      });
      return;
    }
    const ticket = await ticketService.createTicket(req.user!.id, {
      subject: req.body.subject,
      description: req.body.description,
      category: req.body.category,
      priority: req.body.priority,
      phone: req.body.phone,
      preferredContact: req.body.preferredContact,
      callbackWindow: req.body.callbackWindow,
      attachments: files(req),
      attachmentKinds: req.body.attachmentKinds,
      context: submissionContext(req),
    });
    // Tracking: a signed-in person's support ticket (src/tracking)
    void trackServerEvent(
      req.user!.id,
      { name: 'support_ticket', params: { kind: String(req.body.category ?? 'other') } },
      { subject: String(req.body.category ?? 'other').slice(0, 64) }
    );
    res.status(201).json({
      status: 'success',
      message: `Ticket ${ticket.ticketNumber} created successfully`,
      data: ticket,
    });
  } catch (error) {
    next(error);
  }
};

export const createGuestTicket = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (isBot(req)) {
      res.status(201).json({
        status: 'success',
        message: "Thanks, we've received your message.",
        data: { id: null, ticketNumber: null },
      });
      return;
    }
    const ticket = await ticketService.createGuestTicket({
      name: req.body.name,
      email: req.body.email,
      subject: req.body.subject,
      description: req.body.description,
      category: req.body.category,
      phone: req.body.phone,
      preferredContact: req.body.preferredContact,
      callbackWindow: req.body.callbackWindow,
      attachments: files(req),
      attachmentKinds: req.body.attachmentKinds,
      context: submissionContext(req),
    });
    // Conversion: a guest writing to support is a lead (src/tracking)
    void trackServerEvent(
      null,
      { name: 'generate_lead', params: { kind: 'support_ticket' } },
      { subject: 'support_ticket', dedupeKey: `generate_lead:support_ticket:${ticket.id}` }
    );
    res.status(201).json({
      status: 'success',
      message: `Your ticket ${ticket.ticketNumber} has been created. We will respond within 24 hours.`,
      data: ticket,
    });
  } catch (error) {
    next(error);
  }
};

/** An agent opens a ticket for a caller or an emailer (support.tickets.create). */
export const createStaffTicket = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const actor = await staffActor(req);
    const ticket = await ticketService.createStaffTicket(actor, {
      requesterEmail: req.body.requesterEmail,
      requesterName: req.body.requesterName,
      subject: req.body.subject,
      description: req.body.description,
      category: req.body.category,
      priority: req.body.priority,
      phone: req.body.phone,
      preferredContact: req.body.preferredContact,
      callbackWindow: req.body.callbackWindow,
      internalNote: req.body.internalNote,
      notifyRequester: req.body.notifyRequester,
      attachments: files(req),
      attachmentKinds: req.body.attachmentKinds,
    });
    res.status(201).json({ status: 'success', data: ticket });
  } catch (error) {
    next(error);
  }
};

export const getTicket = async (req: Request, res: Response, next: NextFunction) => {
  try {
    // "May read ANY ticket, including internal notes" is a permission, not
    // a role: an admin without view_all reads only their own assignments.
    const viewAll = isAdminRole(req) && (await hasPermission(req, 'support.tickets.view_all'));
    const ticket = await ticketService.getTicketById(
      req.params.id as string,
      req.user!.id,
      viewAll
    );
    res.status(200).json({ status: 'success', data: ticket });
  } catch (error) {
    next(error);
  }
};

export const getTicketByNumber = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const viewAll = isAdminRole(req) && (await hasPermission(req, 'support.tickets.view_all'));
    const ticket = await ticketService.getTicketByNumber(
      req.params.ticketNumber as string,
      req.user!.id,
      viewAll
    );
    res.status(200).json({ status: 'success', data: ticket });
  } catch (error) {
    next(error);
  }
};

export const listMyTickets = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 20;
    const status = req.query.status as TicketStatus | 'ACTIVE' | undefined;
    const result = await ticketService.listUserTickets(req.user!.id, page, limit, status);
    res.status(200).json({ status: 'success', data: result });
  } catch (error) {
    next(error);
  }
};

export const listAllTickets = async (req: Request, res: Response, next: NextFunction) => {
  try {
    // Without view_all the queue is narrowed to the caller's assignments
    // server-side, so omitting the filter can't widen it.
    const actor = await staffActor(req);
    const q = req.query as Record<string, string | undefined>;
    const result = await ticketService.listTickets(
      {
        page: parseInt(q.page ?? '') || 1,
        limit: parseInt(q.limit ?? '') || 20,
        status: q.status as TicketListFilters['status'],
        priority: q.priority as TicketListFilters['priority'],
        category: q.category as TicketListFilters['category'],
        assignedToId: q.assignedToId,
        search: q.search,
        surface: q.surface,
        audience: q.audience,
        tag: q.tag,
        sla: q.sla as TicketListFilters['sla'],
        spam: q.spam as TicketListFilters['spam'],
        sort: q.sort as TicketListFilters['sort'],
        columnSort: readListSort(q),
      },
      actor
    );
    res.status(200).json({ status: 'success', data: result });
  } catch (error) {
    next(error);
  }
};

export const addMessage = async (req: Request, res: Response, next: NextFunction) => {
  try {
    // ── "Am I replying AS STAFF?" is the REPLY permission, not view_all ──
    // An agent granted `.view` + `.reply` and assigned to the ticket must
    // reply as staff; candidates and employers replying to their own
    // ticket take the USER path (`hasPermission` is false for them).
    const isStaff = isAdminRole(req) && (await hasPermission(req, 'support.tickets.reply'));
    if (isStaff && req.body.isInternal) await assertPermission(req, 'support.tickets.notes');
    const input = {
      body: req.body.body,
      isInternal: isStaff ? !!req.body.isInternal : false,
      subject: req.body.subject,
      macroId: isStaff ? req.body.macroId : undefined,
      statusAfter: isStaff ? req.body.statusAfter : undefined,
      attachments: files(req),
      attachmentKinds: req.body.attachmentKinds,
    };
    if (isStaff && input.statusAfter) await assertPermission(req, 'support.tickets.status');
    const message = await ticketService.addMessage(
      req.params.id as string,
      isStaff
        ? { type: 'ADMIN', id: req.user!.id, name: displayName(req), actor: await staffActor(req) }
        : { type: 'USER', id: req.user!.id, name: displayName(req) },
      input
    );
    res.status(201).json({ status: 'success', data: message });
  } catch (error) {
    next(error);
  }
};

export const getAttachment = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const staff = isAdminRole(req) ? await staffActor(req) : null;
    const file = await ticketService.attachmentFor(
      req.params.id as string,
      req.params.attachmentId as string,
      { userId: req.user!.id, staff },
      req.query.variant === 'thumb'
    );
    sendDocument(res, file);
  } catch (error) {
    next(error);
  }
};

export const assignTicket = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const ticket = await ticketService.assignTicket(
      req.params.id as string,
      req.body.assignedToId ?? null,
      await staffActor(req)
    );
    res.status(200).json({ status: 'success', data: ticket });
  } catch (error) {
    next(error);
  }
};

export const updateStatus = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const ticket = await ticketService.updateStatus(
      req.params.id as string,
      req.body.status,
      await staffActor(req),
      req.body.note
    );
    res.status(200).json({ status: 'success', data: ticket });
  } catch (error) {
    next(error);
  }
};

export const triageTicket = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const ticket = await ticketService.triageTicket(
      req.params.id as string,
      {
        priority: req.body.priority,
        category: req.body.category,
        tags: req.body.tags,
        subject: req.body.subject,
      },
      await staffActor(req)
    );
    res.status(200).json({ status: 'success', data: ticket });
  } catch (error) {
    next(error);
  }
};

export const mergeTicket = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const ticket = await ticketService.mergeTickets(
      req.params.id as string,
      req.body.target,
      await staffActor(req)
    );
    res.status(200).json({ status: 'success', data: ticket });
  } catch (error) {
    next(error);
  }
};

export const setSpam = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const ticket = await ticketService.setSpam(
      req.params.id as string,
      !!req.body.spam,
      await staffActor(req)
    );
    res.status(200).json({ status: 'success', data: ticket });
  } catch (error) {
    next(error);
  }
};

export const convertToEnquiry = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await ticketService.convertToEnquiry(
      req.params.id as string,
      await staffActor(req)
    );
    res.status(200).json({ status: 'success', data: result });
  } catch (error) {
    next(error);
  }
};

/** Bulk actions: each kind needs its own permission, and each ticket its own access check. */
export const bulkUpdate = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const action = req.body.action as {
      type: 'assign' | 'status' | 'priority' | 'category' | 'spam' | 'notSpam';
    };
    // The same permission as each ticket's own button
    const needs: Record<typeof action.type, string> = {
      assign: 'support.tickets.assign',
      status: 'support.tickets.status',
      priority: 'support.tickets.triage',
      category: 'support.tickets.triage',
      spam: 'support.tickets.spam',
      notSpam: 'support.tickets.spam',
    };
    await assertPermission(req, needs[action.type]);
    const result = await ticketService.bulkUpdate(
      req.body.ids,
      req.body.action,
      await staffActor(req)
    );
    res.status(200).json({ status: 'success', data: result });
  } catch (error) {
    next(error);
  }
};

export const closeTicket = async (req: Request, res: Response, next: NextFunction) => {
  try {
    // Closing someone ELSE's ticket is the agent action; the owner closes
    // their own through the service's ownership check.
    const isAgent = isAdminRole(req) && (await hasPermission(req, 'support.tickets.close'));
    const ticket = await ticketService.closeTicket(
      req.params.id as string,
      req.user!.id,
      isAgent ? await staffActor(req) : null
    );
    res.status(200).json({ status: 'success', data: ticket });
  } catch (error) {
    next(error);
  }
};

export const reopenTicket = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const ticket = await ticketService.reopenTicket(req.params.id as string, req.user!.id);
    res.status(200).json({ status: 'success', data: ticket });
  } catch (error) {
    next(error);
  }
};

export const submitSatisfaction = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const ticket = await ticketService.submitSatisfaction(
      req.params.id as string,
      req.user!.id,
      req.body.satisfaction,
      req.body.comment
    );
    res.status(200).json({ status: 'success', data: ticket });
  } catch (error) {
    next(error);
  }
};

/** Requester and company cards on the ticket page. */
export const getInsights = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const actor = await staffActor(req);
    const ticket = await ticketService.getTicketById(
      req.params.id as string,
      actor.id,
      actor.viewAll
    );
    if (!ticket) throw new AppError('Ticket not found', 404, 'TICKET_NOT_FOUND');
    const insights = await ticketInsights(req.params.id as string);
    res.status(200).json({ status: 'success', data: insights });
  } catch (error) {
    next(error);
  }
};

/** Canned replies filled for this ticket, ranked suggestions, similar resolved replies. */
export const getReplyAssist = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await ticketService.replyAssist(req.params.id as string, await staffActor(req));
    res.status(200).json({ status: 'success', data: result });
  } catch (error) {
    next(error);
  }
};

// ── The emailed link (no account) ──

const token = (req: Request) => (typeof req.query.t === 'string' ? req.query.t : null);

export const getPublicTicket = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const ticket = await ticketService.getPublicTicket(
      req.params.ticketNumber as string,
      token(req)
    );
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(200).json({ status: 'success', data: ticket });
  } catch (error) {
    next(error);
  }
};

export const addPublicMessage = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const message = await ticketService.addPublicMessage(
      req.params.ticketNumber as string,
      token(req),
      {
        body: req.body.body,
        attachments: files(req),
        attachmentKinds: req.body.attachmentKinds,
      }
    );
    res.status(201).json({ status: 'success', data: message });
  } catch (error) {
    next(error);
  }
};

export const reopenPublicTicket = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const ticket = await ticketService.reopenPublic(req.params.ticketNumber as string, token(req));
    res.status(200).json({ status: 'success', data: ticket });
  } catch (error) {
    next(error);
  }
};

export const ratePublicTicket = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const ticket = await ticketService.rateByToken(
      req.params.ticketNumber as string,
      token(req),
      req.body.satisfaction,
      req.body.comment ?? null,
      !!req.body.fromSurvey
    );
    res.status(200).json({ status: 'success', data: ticket });
  } catch (error) {
    next(error);
  }
};

export const getPublicAttachment = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const file = await ticketService.publicAttachment(
      req.params.ticketNumber as string,
      token(req),
      req.params.attachmentId as string,
      req.query.variant === 'thumb'
    );
    sendDocument(res, file);
  } catch (error) {
    next(error);
  }
};

// ── Dashboards ──

export const getTicketStats = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const stats = await ticketService.getTicketStats();
    res.status(200).json({ status: 'success', data: stats });
  } catch (error) {
    next(error);
  }
};

export const getTicketAnalytics = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const startDate = req.query.startDate ? new Date(req.query.startDate as string) : undefined;
    const endDate = req.query.endDate ? new Date(req.query.endDate as string) : undefined;
    const valid = (d?: Date) => (d && !Number.isNaN(d.getTime()) ? d : undefined);
    const analytics = await ticketService.getTicketAnalytics(valid(startDate), valid(endDate));
    res.status(200).json({ status: 'success', data: analytics });
  } catch (error) {
    next(error);
  }
};

/**
 * Agents a ticket can be assigned to: admins who can open the queue, and
 * super-admins. Purpose-built so the general user listing never has to
 * enumerate admin accounts.
 */
export const listAssignableAgents = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const agents = await ticketService.listAssignableAgents();
    res.status(200).json({ status: 'success', data: agents });
  } catch (error) {
    next(error);
  }
};
