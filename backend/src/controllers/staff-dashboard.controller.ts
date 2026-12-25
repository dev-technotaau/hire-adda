import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { latestActivityFor, staffDashboardFor } from '../staff-dashboard';
import { failedJobs, retryFailedJob, systemReport } from '../staff-dashboard/system';
import { DEFAULT_PERIOD, PERIOD_DAYS, type PeriodDays } from '../staff-dashboard/when';

export const staffDashboardQuery = z.object({
  /** The last 24 hours (1), 7 or 30 days */
  days: z.coerce
    .number()
    .refine((n): n is PeriodDays => (PERIOD_DAYS as readonly number[]).includes(n), {
      message: `Choose ${PERIOD_DAYS.join(', ')} days`,
    })
    .default(DEFAULT_PERIOD),
});

/** GET /admin/dashboard?days= — each part only for someone who may open its page */
export const dashboard = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { days } = staffDashboardQuery.parse(req.query);
    res.status(200).json({ status: 'success', data: await staffDashboardFor(req, days) });
  } catch (error) {
    next(error);
  }
};

/** GET /admin/dashboard/latest — what people did last, by name (each look is audited) */
export const latest = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.status(200).json({ status: 'success', data: await latestActivityFor(req) });
  } catch (error) {
    next(error);
  }
};

/** GET /admin/system/queues/:name/failed — a queue's latest failures (super admins) */
export const queueFailures = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.status(200).json({ status: 'success', data: await failedJobs(String(req.params.name)) });
  } catch (error) {
    next(error);
  }
};

/** POST /admin/system/queues/:name/failed/:jobId/retry (super admins) */
export const retryQueueJob = async (req: Request, res: Response, next: NextFunction) => {
  try {
    await retryFailedJob(String(req.params.name), String(req.params.jobId));
    res.status(200).json({ status: 'success', data: null });
  } catch (error) {
    next(error);
  }
};

/** GET /admin/system — the System page (super admins) */
export const system = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.status(200).json({ status: 'success', data: await systemReport() });
  } catch (error) {
    next(error);
  }
};
