import type { Request, Response, NextFunction } from 'express';
import * as automations from '../services/whatsapp-automation.service';

/** Automations: when something happens to a contact, run steps. */

/** GET /automations */
export const list = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await automations.listAutomations() });
  } catch (e) {
    next(e);
  }
};

/** GET /automations/:id */
export const get = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await automations.getAutomation(String(req.params.id)) });
  } catch (e) {
    next(e);
  }
};

/** POST /automations */
export const create = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const by =
      [req.user?.firstName, req.user?.lastName].filter(Boolean).join(' ') ||
      req.user?.email ||
      null;
    res.status(201).json({ success: true, data: await automations.createAutomation(req.body, by) });
  } catch (e) {
    next(e);
  }
};

/** PATCH /automations/:id */
export const update = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({
      success: true,
      data: await automations.updateAutomation(String(req.params.id), req.body),
    });
  } catch (e) {
    next(e);
  }
};

/** DELETE /automations/:id */
export const remove = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await automations.deleteAutomation(String(req.params.id)) });
  } catch (e) {
    next(e);
  }
};

/** GET /automations/:id/runs — the latest runs, newest first */
export const runs = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({
      success: true,
      data: await automations.listRuns(String(req.params.id), {
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        limit: Number(req.query.limit) || 50,
      }),
    });
  } catch (e) {
    next(e);
  }
};

/** POST /automations/runs/:runId/cancel — stop a waiting run */
export const cancelRun = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await automations.cancelRun(String(req.params.runId)) });
  } catch (e) {
    next(e);
  }
};
