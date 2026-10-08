import type { Request, Response, NextFunction } from 'express';
import { hasPermission } from '../middleware/require-permission';
import {
  NEEDS_ATTENTION_QUEUES,
  getNeedsAttention,
  getResumeParseUsage,
  getUnmatchedSearches,
} from '../services/admin-insights.service';

/** GET /super-admin/insights/needs-attention — only queues the caller can open. */
export const needsAttention = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const visible: typeof NEEDS_ATTENTION_QUEUES = [];
    for (const queue of NEEDS_ATTENTION_QUEUES) {
      if (await hasPermission(req, queue.permission)) visible.push(queue);
    }
    const items = await getNeedsAttention(visible);
    res.status(200).json({ status: 'success', data: { items } });
  } catch (error) {
    next(error);
  }
};

/** GET /super-admin/insights/unmatched-searches — last 7 days. */
export const unmatchedSearches = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const items = await getUnmatchedSearches(7);
    res.status(200).json({ status: 'success', data: { days: 7, items } });
  } catch (error) {
    next(error);
  }
};

/** GET /super-admin/insights/resume-parse-usage — this calendar month (IST). */
export const resumeParseUsage = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const summary = await getResumeParseUsage();
    res.status(200).json({ status: 'success', data: summary });
  } catch (error) {
    next(error);
  }
};
