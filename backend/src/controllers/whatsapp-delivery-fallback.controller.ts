import type { Request, Response, NextFunction } from 'express';
import {
  clearFollowUp,
  flagCampaignFailures,
} from '../services/whatsapp-delivery-fallback.service';

/** POST /campaigns/:id/follow-up-failed — flag the chats of those it could not reach */
export const followUpCampaign = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await flagCampaignFailures(String(req.params.id)) });
  } catch (e) {
    next(e);
  }
};

/** POST /conversations/:id/follow-up/clear — the customer was reached another way */
export const clear = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: { cleared: await clearFollowUp(String(req.params.id)) } });
  } catch (e) {
    next(e);
  }
};
