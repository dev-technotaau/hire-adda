import prisma from '../config/prisma';
import { emailQueue } from '../jobs/email.queue';
import { ticketService } from './ticket.service';
import logger from '../config/logger';
import { contactFormSubmission } from '../templates/email/contact';
import { cleanLine, stripTags } from '../utils/rich-text';

/**
 * POST /contact: the original public contact endpoint. The site's own forms
 * now open help desk tickets directly; this one still works for anything
 * that posts to it, and opens a ticket the same way (surface "api"), so
 * every submission can be answered from the help desk.
 */
class ContactService {
  async submitMessage(
    data: { name: string; email: string; subject: string; message: string },
    meta: { ip?: string | null; userAgent?: string | null } = {}
  ) {
    const clean = {
      name: cleanLine(data.name, 100),
      email: cleanLine(data.email, 254).toLowerCase(),
      subject: cleanLine(data.subject, 200),
      message: stripTags(data.message).slice(0, 5000),
    };
    const contact = await prisma.contactMessage.create({ data: clean });

    let ticket: { id: string; ticketNumber: string } | null = null;
    try {
      const created = await ticketService.createGuestTicket({
        name: clean.name,
        email: clean.email,
        subject: clean.subject,
        description: clean.message,
        context: { surface: 'api', form: 'contact', ip: meta.ip, userAgent: meta.userAgent },
      });
      ticket = { id: created.id, ticketNumber: created.ticketNumber };
      await prisma.contactMessage.update({
        where: { id: contact.id },
        data: { ticketId: created.id },
      });
    } catch (err) {
      logger.warn('Failed to create support ticket from contact form', { error: err });
    }

    // Notify the support inbox via the email queue (rate-limited, fire-and-forget)
    const contactEmail = contactFormSubmission(
      clean.name,
      clean.email,
      clean.subject,
      clean.message,
      contact.id,
      ticket ? { ticketNumber: ticket.ticketNumber, ticketId: ticket.id } : null
    );
    emailQueue
      .add('send-email', {
        to: 'support@hireadda.in',
        subject: contactEmail.subject,
        html: contactEmail.html,
      })
      .catch((err) => logger.warn('Failed to enqueue contact notification email', { error: err }));

    return { ...contact, ticketId: ticket?.id ?? null, ticketNumber: ticket?.ticketNumber ?? null };
  }

  async listMessages(page: number, limit: number, isRead?: boolean, search?: string) {
    const q = search?.trim().slice(0, 100);
    const where = {
      ...(isRead !== undefined ? { isRead } : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: 'insensitive' as const } },
              { email: { contains: q, mode: 'insensitive' as const } },
              { subject: { contains: q, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      prisma.contactMessage.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.contactMessage.count({ where }),
    ]);
    const ticketIds = rows.map((r) => r.ticketId).filter((id): id is string => !!id);
    const tickets = ticketIds.length
      ? await prisma.supportTicket.findMany({
          where: { id: { in: ticketIds } },
          select: { id: true, ticketNumber: true, status: true },
        })
      : [];
    const items = rows.map((r) => ({
      ...r,
      ticket: tickets.find((t) => t.id === r.ticketId) ?? null,
    }));
    const totalPages = Math.ceil(total / limit) || 1;
    return { items, total, page, limit, totalPages, hasMore: page < totalPages };
  }

  async markAsRead(id: string) {
    return prisma.contactMessage.update({ where: { id }, data: { isRead: true } });
  }

  async deleteMessage(id: string) {
    return prisma.contactMessage.delete({ where: { id } });
  }
}

export const contactService = new ContactService();
