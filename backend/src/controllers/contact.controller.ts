import type { Request, Response, NextFunction } from 'express';
import { contactService } from '../services/contact.service';
import { trackServerEvent } from '../tracking/ingest';

export const submitContactMessage = async (req: Request, res: Response, next: NextFunction) => {
  try {
    // A filled honeypot: answer like a success and keep nothing
    if (typeof req.body?.website === 'string' && req.body.website.trim()) {
      res.status(201).json({
        status: 'success',
        message: 'Your message has been sent. We will get back to you within 24 hours.',
        data: { id: null, ticketNumber: null },
      });
      return;
    }
    const { name, email, subject, message } = req.body;
    const contact = await contactService.submitMessage(
      { name, email, subject, message },
      { ip: req.ip, userAgent: req.get('user-agent') }
    );
    // Conversion: a lead from the contact form (src/tracking)
    void trackServerEvent(
      req.user?.id ?? null,
      { name: 'generate_lead', params: { kind: 'contact' } },
      { subject: 'contact', dedupeKey: `generate_lead:contact:${contact.id}` }
    );
    res.status(201).json({
      status: 'success',
      message: 'Your message has been sent. We will get back to you within 24 hours.',
      data: { id: contact.id, ticketNumber: contact.ticketNumber },
    });
  } catch (error) {
    next(error);
  }
};

export const listContactMessages = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 20;
    const isRead =
      req.query.isRead === 'true' ? true : req.query.isRead === 'false' ? false : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const result = await contactService.listMessages(page, Math.min(limit, 100), isRead, search);
    res.status(200).json({ status: 'success', data: result });
  } catch (error) {
    next(error);
  }
};

export const markContactMessageRead = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const msg = await contactService.markAsRead(req.params.id as string);
    res.status(200).json({ status: 'success', data: msg });
  } catch (error) {
    next(error);
  }
};

export const deleteContactMessage = async (req: Request, res: Response, next: NextFunction) => {
  try {
    await contactService.deleteMessage(req.params.id as string);
    res.status(200).json({ status: 'success', message: 'Message deleted' });
  } catch (error) {
    next(error);
  }
};
