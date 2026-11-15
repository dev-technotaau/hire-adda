import type { Request, Response, NextFunction } from 'express';
import { apiSend } from '../services/whatsapp-send-api.service';

/** POST /api/v1/whatsapp/ingest/send — a message from a system of yours, with a key */
export const send = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await apiSend(
      String(res.locals.waApiKeyId),
      (res.locals.waApiKeySendPerMinute as number | null) ?? null,
      req.body
    );
    res.status(result.duplicate ? 200 : 201).json({ success: true, data: result });
  } catch (e) {
    next(e);
  }
};
