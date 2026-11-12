import type { Request, Response, NextFunction } from 'express';
import type { Role } from '@prisma/client';
import { hiringEnquiryService, type EnquiryActor } from '../services/hiring-enquiry.service';
import { readListSort } from '../utils/list-sort';
import { trackServerEvent } from '../tracking/ingest';

/** Hiring enquiries: the public form, an employer's own list, and the team's pipeline. */

const actorOf = (req: Request): EnquiryActor => ({
  id: req.user!.id,
  name: [req.user!.firstName, req.user!.lastName].filter(Boolean).join(' ') || req.user!.email,
  email: req.user!.email,
});

export const createEnquiry = async (req: Request, res: Response, next: NextFunction) => {
  try {
    // A filled honeypot: answer like a success and keep nothing
    if (typeof req.body.website === 'string' && req.body.website.trim()) {
      res.status(201).json({ status: 'success', data: { id: null, enquiryNumber: null } });
      return;
    }
    const enquiry = await hiringEnquiryService.create(
      {
        ...req.body,
        context: { ...(req.body.context ?? {}), userAgent: req.get('user-agent'), ip: req.ip },
      },
      req.user ? { id: req.user.id, role: req.user.role as Role } : null
    );
    // Conversion: a lead from the hiring enquiry form (src/tracking)
    void trackServerEvent(
      req.user?.id ?? null,
      { name: 'generate_lead', params: { kind: 'hiring_enquiry' } },
      { subject: 'hiring_enquiry', dedupeKey: `generate_lead:hiring_enquiry:${enquiry.id}` }
    );
    res.status(201).json({
      status: 'success',
      message: `Thanks. Our hiring team will contact you soon (reference ${enquiry.enquiryNumber}).`,
      data: { id: enquiry.id, enquiryNumber: enquiry.enquiryNumber },
    });
  } catch (error) {
    next(error);
  }
};

export const listMine = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const items = await hiringEnquiryService.listMine(req.user!.id);
    res.status(200).json({ status: 'success', data: items });
  } catch (error) {
    next(error);
  }
};

export const listEnquiries = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const q = req.query as Record<string, string | undefined>;
    const result = await hiringEnquiryService.list({
      page: parseInt(q.page ?? '') || 1,
      limit: parseInt(q.limit ?? '') || 20,
      status: q.status as never,
      assignedToId: q.assignedToId,
      search: q.search,
      service: q.service,
      timeline: q.timeline,
      followUp: q.followUp as 'due' | undefined,
      sort: q.sort as never,
      columnSort: readListSort(q),
      actorId: req.user!.id,
    });
    res.status(200).json({ status: 'success', data: result });
  } catch (error) {
    next(error);
  }
};

export const listTeam = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.status(200).json({ status: 'success', data: await hiringEnquiryService.listTeam() });
  } catch (error) {
    next(error);
  }
};

export const getStats = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.status(200).json({ status: 'success', data: await hiringEnquiryService.stats() });
  } catch (error) {
    next(error);
  }
};

export const getEnquiry = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res
      .status(200)
      .json({ status: 'success', data: await hiringEnquiryService.get(req.params.id as string) });
  } catch (error) {
    next(error);
  }
};

export const setStatus = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await hiringEnquiryService.setStatus(
      req.params.id as string,
      req.body.status,
      actorOf(req),
      req.body.lostReason
    );
    res.status(200).json({ status: 'success', data });
  } catch (error) {
    next(error);
  }
};

export const assign = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await hiringEnquiryService.assign(
      req.params.id as string,
      req.body.assignedToId,
      actorOf(req)
    );
    res.status(200).json({ status: 'success', data });
  } catch (error) {
    next(error);
  }
};

export const setFollowUp = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const at = req.body.followUpAt ? new Date(req.body.followUpAt) : null;
    const data = await hiringEnquiryService.setFollowUp(
      req.params.id as string,
      at,
      req.body.note ?? null,
      actorOf(req)
    );
    res.status(200).json({ status: 'success', data });
  } catch (error) {
    next(error);
  }
};

export const addNote = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await hiringEnquiryService.addNote(
      req.params.id as string,
      req.body.kind,
      req.body.body,
      actorOf(req)
    );
    res.status(201).json({ status: 'success', data });
  } catch (error) {
    next(error);
  }
};

export const sendEmail = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await hiringEnquiryService.sendEmail(
      req.params.id as string,
      req.body.subject,
      req.body.body,
      actorOf(req)
    );
    res.status(200).json({ status: 'success', data });
  } catch (error) {
    next(error);
  }
};

export const updateDetails = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await hiringEnquiryService.updateDetails(
      req.params.id as string,
      req.body,
      actorOf(req)
    );
    res.status(200).json({ status: 'success', data });
  } catch (error) {
    next(error);
  }
};

export const linkAccount = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await hiringEnquiryService.linkAccount(
      req.params.id as string,
      req.body.userId,
      actorOf(req)
    );
    res.status(200).json({ status: 'success', data });
  } catch (error) {
    next(error);
  }
};
