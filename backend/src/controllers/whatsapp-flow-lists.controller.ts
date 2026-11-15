import type { Request, Response, NextFunction } from 'express';
import * as lists from '../services/whatsapp-flow-lists.service';

/** Choice lists a WhatsApp Flow reads from our endpoint. */

export const list = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await lists.listChoiceLists() });
  } catch (e) {
    next(e);
  }
};

export const create = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.status(201).json({ success: true, data: await lists.createChoiceList(req.body) });
  } catch (e) {
    next(e);
  }
};

export const update = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({
      success: true,
      data: await lists.updateChoiceList(String(req.params.id), req.body),
    });
  } catch (e) {
    next(e);
  }
};

export const remove = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await lists.deleteChoiceList(String(req.params.id)) });
  } catch (e) {
    next(e);
  }
};
