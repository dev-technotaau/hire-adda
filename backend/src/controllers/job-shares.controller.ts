/**
 * Job shares: the share buttons' and shared pages' reports
 * (POST /public/job-shares) and the super-admin reads
 * (/super-admin/job-shares). services/job-share.service.ts holds the rules.
 */
import type { Request, Response, NextFunction } from 'express';
import logger from '../config/logger';
import { readListSort } from '../utils/list-sort';
import {
  jobShareBeaconSchema,
  jobShareDetail,
  jobShareListQuerySchema,
  jobShareSummaryForJob,
  jobSharesLists,
  jobSharesQuerySchema,
  jobSharesScopeOf,
  jobSharesSummary,
  listJobShares,
  recordJobShareBeacon,
} from '../services/job-share.service';

/**
 * POST /public/job-shares — a link shared, a shared link opened, or a
 * sign-in after one. Always answers 202: a report that can't be stored is
 * logged, never an error the page has to deal with. Who sent it comes from
 * the request (account, address, browser), never from the report.
 */
export const record = async (req: Request, res: Response) => {
  const parsed = jobShareBeaconSchema.safeParse(req.body);
  if (parsed.success) {
    try {
      await recordJobShareBeacon(parsed.data, {
        userId: req.user?.id ?? null,
        role: req.user?.role ?? null,
        ip: req.ip ?? null,
        userAgent: req.get('user-agent') ?? null,
      });
    } catch (error) {
      logger.warn(`Job share report not kept: ${(error as Error).message}`);
    }
  }
  res.status(202).json({ status: 'success' });
};

/** GET /super-admin/job-shares/summary — the overview. */
export const summary = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const scope = jobSharesScopeOf(jobSharesQuerySchema.parse(req.query));
    res.status(200).json({ status: 'success', data: await jobSharesSummary(scope) });
  } catch (error) {
    next(error);
  }
};

/** GET /super-admin/job-shares/lists — the most shared jobs and the people who share most. */
export const lists = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const scope = jobSharesScopeOf(jobSharesQuerySchema.parse(req.query));
    res.status(200).json({ status: 'success', data: await jobSharesLists(scope) });
  } catch (error) {
    next(error);
  }
};

/** GET /super-admin/job-shares/shares — every shared link, a page at a time. */
export const list = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const q = jobShareListQuerySchema.parse(req.query);
    const data = await listJobShares(q, readListSort(req.query as Record<string, unknown>));
    res.status(200).json({ status: 'success', data });
  } catch (error) {
    next(error);
  }
};

/** GET /super-admin/job-shares/shares/:id — one link from start to finish. */
export const detail = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.status(200).json({ status: 'success', data: await jobShareDetail(String(req.params.id)) });
  } catch (error) {
    next(error);
  }
};

/** GET /super-admin/job-shares/jobs/:jobId — one job's shares (its admin page). */
export const forJob = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.status(200).json({
      status: 'success',
      data: await jobShareSummaryForJob(String(req.params.jobId)),
    });
  } catch (error) {
    next(error);
  }
};
