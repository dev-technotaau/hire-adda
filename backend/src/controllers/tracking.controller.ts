/**
 * Conversion tracking (12 Nov 2026): the pages' events
 * (POST /public/track), the tag settings browsers read
 * (GET /public/tracking-config), and the super-admin reports and settings
 * (/super-admin/conversions). src/tracking holds the rules.
 */
import type { Request, Response, NextFunction } from 'express';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { CONVERSIONS, FORM_LABELS, FUNNELS, TRACKING_EVENTS } from '../tracking/catalog';
import { requestTrackingContext } from '../tracking/context';
import { recordWebEvents, trackBatchSchema } from '../tracking/ingest';
import { geoOf } from '../tracking/visits/classify';
import {
  activationReport,
  attributionReport,
  conversionsOverview,
  eventsReport,
  formsReport,
  funnelReport,
  funnelSummaries,
  tagHealthReport,
} from '../tracking/reports';
import { conversionsQuerySchema, conversionsScopeOf } from '../tracking/scope';
import {
  publicTrackingConfig,
  trackingSettingsUpdateSchema,
  trackingSettingsView,
  updateTrackingSettings,
} from '../tracking/settings';

/**
 * POST /public/track — a page's batch of events. Always answers 202: an
 * event that can't be stored is logged, never an error the page sees. Who
 * sent it comes from the request (account, browser), never from the batch.
 */
export const record = async (req: Request, res: Response) => {
  const parsed = trackBatchSchema.safeParse(req.body);
  if (parsed.success) {
    try {
      await recordWebEvents(parsed.data, {
        userId: req.user?.id ?? null,
        role: req.user?.role ?? null,
        userAgent: req.get('user-agent') ?? null,
        header: requestTrackingContext(req),
        // Where the visitor is, as Cloudflare says: no IP address is kept
        geo: geoOf(req.headers),
      });
    } catch (error) {
      logger.warn(`Tracking events not kept: ${(error as Error).message}`);
    }
  }
  res.status(202).json({ status: 'success' });
};

/** GET /public/tracking-config — what the browser's tags need (no secrets). */
export const publicConfig = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.set('Cache-Control', 'public, max-age=60');
    res.status(200).json({ status: 'success', data: await publicTrackingConfig() });
  } catch (error) {
    next(error);
  }
};

const scope = (req: Request) => conversionsScopeOf(conversionsQuerySchema.parse(req.query));

/** GET /super-admin/conversions/overview */
export const overview = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.status(200).json({ status: 'success', data: await conversionsOverview(scope(req)) });
  } catch (error) {
    next(error);
  }
};

/** GET /super-admin/conversions/funnels — every funnel at a glance */
export const funnels = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.status(200).json({ status: 'success', data: await funnelSummaries(scope(req)) });
  } catch (error) {
    next(error);
  }
};

/** GET /super-admin/conversions/funnels/:id — one funnel, step by step */
export const funnel = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const report = await funnelReport(scope(req), String(req.params.id));
    if (!report) throw new AppError('No such funnel', 404, 'FUNNEL_NOT_FOUND');
    res.status(200).json({ status: 'success', data: report });
  } catch (error) {
    next(error);
  }
};

/** GET /super-admin/conversions/forms */
export const forms = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.status(200).json({ status: 'success', data: await formsReport(scope(req)) });
  } catch (error) {
    next(error);
  }
};

/** GET /super-admin/conversions/events */
export const events = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.status(200).json({ status: 'success', data: await eventsReport(scope(req)) });
  } catch (error) {
    next(error);
  }
};

/** GET /super-admin/conversions/attribution */
export const attribution = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.status(200).json({ status: 'success', data: await attributionReport(scope(req)) });
  } catch (error) {
    next(error);
  }
};

/** GET /super-admin/conversions/activation — what the period's new accounts went on to do */
export const activation = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.status(200).json({ status: 'success', data: await activationReport(scope(req)) });
  } catch (error) {
    next(error);
  }
};

/** GET /super-admin/conversions/tag-health */
export const tagHealth = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.status(200).json({ status: 'success', data: await tagHealthReport(scope(req)) });
  } catch (error) {
    next(error);
  }
};

/** GET /super-admin/conversions/plan — the tracking plan: events, conversions, funnels, forms */
export const plan = (_req: Request, res: Response) => {
  res.status(200).json({
    status: 'success',
    data: {
      events: Object.entries(TRACKING_EVENTS).map(([name, def]) => ({
        name,
        label: def.label,
        category: def.category,
        conversion: def.conversion ?? null,
        fromBrowser: def.web !== false,
      })),
      conversions: CONVERSIONS,
      funnels: FUNNELS,
      forms: FORM_LABELS,
    },
  });
};

/** GET /super-admin/conversions/settings */
export const getSettings = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.status(200).json({ status: 'success', data: await trackingSettingsView() });
  } catch (error) {
    next(error);
  }
};

/** PUT /super-admin/conversions/settings */
export const putSettings = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const input = trackingSettingsUpdateSchema.parse(req.body);
    const { changed } = await updateTrackingSettings(input, req.user!.id);
    res.locals.auditEntityId = 'settings';
    res.locals.auditDetails = { changed };
    res.status(200).json({ status: 'success', data: await trackingSettingsView() });
  } catch (error) {
    next(error);
  }
};
