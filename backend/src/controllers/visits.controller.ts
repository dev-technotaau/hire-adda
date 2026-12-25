/**
 * Visitor analytics (16 Nov 2026), under /super-admin/conversions/visits:
 * traffic, pages, landing pages, journeys, entry points and calls to action,
 * where visitors are, heatmaps, problems, what needs attention, campaign
 * links, and single visits. src/tracking/visits holds the rules.
 */
import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { AppError } from '../middleware/error';
import { visitsQuerySchema, visitsScopeOf } from '../tracking/visits/sql';
import { trafficReport } from '../tracking/visits/traffic';
import { pageDetail, pagesReport } from '../tracking/visits/pages';
import { landingDetail, landingReport } from '../tracking/visits/landing';
import { journeysReport } from '../tracking/visits/journeys';
import { entryPointsReport } from '../tracking/visits/ctas';
import { geoReport } from '../tracking/visits/geo';
import { heatmapReport } from '../tracking/visits/heatmap';
import { problemsReport } from '../tracking/visits/problems';
import { periodReport } from '../tracking/visits/period';
import { listSessions, sessionTimeline } from '../tracking/visits/sessions';
import {
  actOnAlert,
  listAlerts,
  runAttentionCheck,
  type AlertAction,
} from '../tracking/visits/attention';
import {
  campaignLinkInputSchema,
  campaignLinkUpdateSchema,
  campaignLinksReport,
  createCampaignLink,
  deleteCampaignLink,
  updateCampaignLink,
} from '../tracking/visits/campaigns';

const parse = (req: Request) => visitsQuerySchema.parse(req.query);
const scope = (req: Request) => visitsScopeOf(parse(req));

/** A report that needs one page: its path (or kind of address) */
function pageScope(req: Request) {
  const s = scope(req);
  if (!s.path) throw new AppError('Choose a page', 400, 'PAGE_REQUIRED');
  return s;
}

const send =
  <T>(report: (req: Request) => Promise<T>) =>
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.status(200).json({ status: 'success', data: await report(req) });
    } catch (error) {
      next(error);
    }
  };

/** GET /visits/period — how many visits are left out, and whether there is a period before to compare */
export const period = send((req) => periodReport(scope(req)));
/** GET /visits/traffic */
export const traffic = send((req) => trafficReport(scope(req)));
/** GET /visits/pages */
export const pages = send((req) => pagesReport(scope(req)));
/** GET /visits/page?path= */
export const page = send((req) => pageDetail(pageScope(req)));
/** GET /visits/landing */
export const landing = send((req) => landingReport(scope(req)));
/** GET /visits/landing-page?path= */
export const landingPage = send((req) => landingDetail(pageScope(req)));
/** GET /visits/journeys */
export const journeys = send((req) => journeysReport(scope(req)));
/** GET /visits/entry-points */
export const entryPoints = send((req) => entryPointsReport(scope(req)));
/** GET /visits/geo */
export const geo = send((req) => geoReport(scope(req)));
/** GET /visits/heatmap?path=&heatDevice=&heatKind= */
export const heatmap = send((req) => {
  const q = parse(req);
  return heatmapReport(pageScope(req), q.heatDevice ?? 'desktop', q.heatKind);
});
/** GET /visits/problems */
export const problems = send((req) => problemsReport(scope(req)));

// ── Single visits (analytics.journeys) ──

/** GET /visits/sessions */
export const sessions = send((req) => {
  const q = parse(req);
  return listSessions(visitsScopeOf(q), { page: q.page, limit: q.limit, converted: q.converted });
});

const sessionIdSchema = z
  .string()
  .max(100)
  .regex(/^[0-9a-zA-Z-]+$/);

/** GET /visits/sessions/:id */
export const session = send(async (req) => {
  const id = sessionIdSchema.safeParse(req.params.id);
  if (!id.success) throw new AppError('No such visit', 404, 'VISIT_NOT_FOUND');
  const timeline = await sessionTimeline(id.data);
  if (!timeline) throw new AppError('No such visit', 404, 'VISIT_NOT_FOUND');
  return timeline;
});

// ── Needs attention ──

export const attentionQuerySchema = z.object({
  status: z.enum(['active', 'open', 'acknowledged', 'snoozed', 'resolved']).optional(),
});

/** GET /visits/attention */
export const attention = send((req) => listAlerts(attentionQuerySchema.parse(req.query).status));

/** POST /visits/attention/check — run the hourly check now */
export const attentionCheck = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await runAttentionCheck();
    res.locals.auditEntityId = 'attention';
    res.locals.auditDetails = result;
    res.status(200).json({ status: 'success', data: { ...result, ...(await listAlerts()) } });
  } catch (error) {
    next(error);
  }
};

export const alertActionSchema = z.object({
  action: z.enum(['acknowledge', 'snooze', 'resolve', 'reopen']),
  /** Snooze: how many days */
  days: z.coerce.number().int().min(1).max(90).optional(),
});

/** POST /visits/attention/:id — acknowledge, snooze, resolve or reopen */
export const alertAction = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = alertActionSchema.parse(req.body);
    const done = await actOnAlert(
      String(req.params.id),
      body.action as AlertAction,
      req.user!.id,
      body.days ?? 7
    );
    if (!done) throw new AppError('No such alert', 404, 'ALERT_NOT_FOUND');
    res.locals.auditEntityId = String(req.params.id);
    res.locals.auditDetails = {
      key: done.key,
      action: body.action,
      from: done.before,
      to: done.after,
      ...(body.action === 'snooze' ? { days: body.days ?? 7 } : {}),
    };
    res.status(200).json({ status: 'success', data: await listAlerts() });
  } catch (error) {
    next(error);
  }
};

// ── Campaign links ──

const linksQuerySchema = z.object({ archived: z.enum(['yes', 'no']).optional() });

/** GET /visits/campaign-links */
export const campaignLinks = send((req) => {
  const archived = linksQuerySchema.parse(req.query).archived === 'yes';
  return campaignLinksReport(scope(req), archived);
});

/** POST /visits/campaign-links */
export const createLink = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const input = campaignLinkInputSchema.parse(req.body);
    const link = await createCampaignLink(input, req.user!.id);
    res.locals.auditEntityId = link.id;
    res.locals.auditDetails = {
      name: link.name,
      destination: link.destination,
      utm: [link.utmSource, link.utmMedium, link.utmCampaign].join(' / '),
    };
    res.status(201).json({ status: 'success', data: { id: link.id } });
  } catch (error) {
    next(error);
  }
};

/** PATCH /visits/campaign-links/:id */
export const updateLink = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const input = campaignLinkUpdateSchema.parse(req.body);
    const done = await updateCampaignLink(String(req.params.id), input);
    if (!done) throw new AppError('No such campaign link', 404, 'CAMPAIGN_LINK_NOT_FOUND');
    res.locals.auditEntityId = done.after.id;
    res.locals.auditDetails = {
      changed: Object.keys(input),
      ...(input.archived !== undefined ? { archived: input.archived } : {}),
    };
    res.status(200).json({ status: 'success', data: { id: done.after.id } });
  } catch (error) {
    next(error);
  }
};

/** DELETE /visits/campaign-links/:id */
export const deleteLink = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const link = await deleteCampaignLink(String(req.params.id));
    if (!link) throw new AppError('No such campaign link', 404, 'CAMPAIGN_LINK_NOT_FOUND');
    res.locals.auditEntityId = link.id;
    res.locals.auditDetails = { name: link.name, campaign: link.utmCampaign };
    res.status(200).json({ status: 'success', data: { id: link.id } });
  } catch (error) {
    next(error);
  }
};
