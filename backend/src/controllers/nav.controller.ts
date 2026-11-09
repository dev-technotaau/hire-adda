import type { NextFunction, Request, Response } from 'express';
import { navCountersFor } from '../services/nav-counters.service';

/**
 * GET /api/v1/nav/counters: the numbers the dashboard sidebar shows beside
 * its tabs, for the signed-in user (services/nav-counters.service.ts). Only
 * the counters they may see are in it; one that couldn't be counted is left
 * out rather than failing the rest.
 */
export const getNavCounters = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const counts = await navCountersFor(req);
    // Someone's own numbers: never kept by a browser or proxy cache
    res.set('Cache-Control', 'private, no-store');
    res.status(200).json({
      status: 'success',
      data: { counts, generatedAt: new Date().toISOString() },
    });
  } catch (error) {
    next(error);
  }
};
