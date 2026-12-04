import type { Request, Response, NextFunction } from 'express';
import {
  selfServeWhatsappOptIn,
  selfServeWhatsappOptInStatus,
} from '../services/whatsapp-optin.service';

/**
 * POST /whatsapp-optin — the logged-in user opts THEIR OWN WhatsApp number in
 * (or out). Defaults to opting IN unless `optIn: false` is explicitly sent.
 */
export const setOptIn = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const optIn = req.body?.optIn !== false;
    const contact = await selfServeWhatsappOptIn(req.user!.id, optIn);
    res.json({ success: true, data: contact });
  } catch (e) {
    next(e);
  }
};

/**
 * GET /whatsapp-optin — the logged-in user's own choice for their number, so
 * Settings shows the switch as it is (not set reads as on: it sends).
 */
export const getOptIn = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const data = await selfServeWhatsappOptInStatus(req.user!.id);
    res.json({ success: true, data });
  } catch (e) {
    next(e);
  }
};
