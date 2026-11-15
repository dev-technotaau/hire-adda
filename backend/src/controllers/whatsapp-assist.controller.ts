import type { Request, Response, NextFunction } from 'express';
import * as assist from '../services/whatsapp-assist.service';

/** The free assistant: suggestions, intent, mood and a summary for a chat. */

/** GET /conversations/:id/assist */
export const conversation = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await assist.conversationAssist(String(req.params.id)) });
  } catch (e) {
    next(e);
  }
};

/** GET /assist/intents — the built-in intents with the operator's own */
export const intents = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await assist.listIntents() });
  } catch (e) {
    next(e);
  }
};
