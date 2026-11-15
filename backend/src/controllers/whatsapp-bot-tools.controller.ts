import type { Request, Response, NextFunction } from 'express';
import * as versions from '../services/whatsapp-bot-versions.service';
import { stepReport } from '../services/whatsapp-bot-stats';
import { simulateBotFlow } from '../services/whatsapp-bot-simulator.service';

/** A bot flow's versions (draft and live), its drop-off report, and its test. */

/** GET /bot-flows/:id/versions */
export const listVersions = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await versions.listVersions(String(req.params.id)) });
  } catch (e) {
    next(e);
  }
};

/** POST /bot-flows/:id/publish — the draft becomes a new live version */
export const publish = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const by =
      [req.user?.firstName, req.user?.lastName].filter(Boolean).join(' ') ||
      req.user?.email ||
      null;
    res.json({
      success: true,
      data: await versions.publishFlow(String(req.params.id), req.body?.note ?? null, by),
    });
  } catch (e) {
    next(e);
  }
};

/** POST /bot-flows/:id/versions/:versionId/live — a rollback (or forward) */
export const makeLive = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({
      success: true,
      data: await versions.makeVersionLive(String(req.params.id), String(req.params.versionId)),
    });
  } catch (e) {
    next(e);
  }
};

/** POST /bot-flows/:id/versions/:versionId/restore — the version back into the draft */
export const restore = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({
      success: true,
      data: await versions.restoreDraft(String(req.params.id), String(req.params.versionId)),
    });
  } catch (e) {
    next(e);
  }
};

/** GET /bot-flows/:id/report?days=30 — each step's reach and drop-off */
export const report = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({
      success: true,
      data: await stepReport(String(req.params.id), Number(req.query.days) || 30),
    });
  } catch (e) {
    next(e);
  }
};

/** POST /bot-flows/:id/simulate — one turn of a test, nothing sent or saved */
export const simulate = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await simulateBotFlow(String(req.params.id), req.body ?? {}) });
  } catch (e) {
    next(e);
  }
};
