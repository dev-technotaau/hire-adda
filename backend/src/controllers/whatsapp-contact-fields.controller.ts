import type { Request, Response, NextFunction } from 'express';
import * as fields from '../services/whatsapp-contact-fields.service';
import * as scoring from '../services/whatsapp-scoring.service';

/** Contact fields (typed attributes) and lead scoring. */

/** GET /contact-fields — the fields, with how many contacts hold a value for each */
export const listFields = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const [list, usage] = await Promise.all([
      fields.listFields({ fresh: true }),
      req.query.usage === '1' ? fields.fieldUsage() : Promise.resolve(null),
    ]);
    res.json({
      success: true,
      data: list.map((f) => ({ ...f, ...(usage ? { usage: usage[f.key] ?? 0 } : {}) })),
    });
  } catch (e) {
    next(e);
  }
};

/** POST /contact-fields */
export const createField = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.status(201).json({ success: true, data: await fields.createField(req.body) });
  } catch (e) {
    next(e);
  }
};

/** PATCH /contact-fields/:id */
export const updateField = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({
      success: true,
      data: await fields.updateField(String(req.params.id), req.body),
    });
  } catch (e) {
    next(e);
  }
};

/** DELETE /contact-fields/:id — the values stay on the contacts */
export const deleteField = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await fields.deleteField(String(req.params.id)) });
  } catch (e) {
    next(e);
  }
};

/** GET /score-rules */
export const listScoreRules = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await scoring.listScoreRules() });
  } catch (e) {
    next(e);
  }
};

/** POST /score-rules */
export const createScoreRule = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.status(201).json({ success: true, data: await scoring.createScoreRule(req.body) });
  } catch (e) {
    next(e);
  }
};

/** PATCH /score-rules/:id */
export const updateScoreRule = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({
      success: true,
      data: await scoring.updateScoreRule(String(req.params.id), req.body),
    });
  } catch (e) {
    next(e);
  }
};

/** DELETE /score-rules/:id */
export const deleteScoreRule = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await scoring.deleteScoreRule(String(req.params.id)) });
  } catch (e) {
    next(e);
  }
};

/** GET /contacts/:id/score — the score and its latest changes */
export const contactScore = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({
      success: true,
      data: await scoring.scoreHistory(String(req.params.id), Number(req.query.limit) || 50),
    });
  } catch (e) {
    next(e);
  }
};

/** POST /contacts/:id/score — points added or taken by hand */
export const adjustContactScore = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const by =
      [req.user?.firstName, req.user?.lastName].filter(Boolean).join(' ') ||
      req.user?.email ||
      null;
    res.json({
      success: true,
      data: await scoring.adjustScore(
        String(req.params.id),
        req.body.points,
        req.body.reason ?? '',
        by
      ),
    });
  } catch (e) {
    next(e);
  }
};
