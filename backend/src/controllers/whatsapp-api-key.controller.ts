import type { Request, Response, NextFunction } from 'express';
import { env } from '../config/env';
import {
  createApiKey,
  listApiKeys,
  revokeApiKey,
  updateApiKey,
} from '../services/whatsapp-api-key.service';

/**
 * The keys a website or CRM reports conversions with, and what it needs to
 * know to do so: the address, the header, and whether the original environment
 * key is still set.
 */

/** The public address of the conversion ingest. */
function ingestUrl(req: Request): string {
  let base = env.PUBLIC_SHORT_LINK_BASE || `${req.protocol}://${req.get('host')}`;
  while (base.endsWith('/')) base = base.slice(0, -1);
  return `${base}/api/v1/whatsapp/ingest/conversions`;
}

/** GET /conversion-keys */
export const list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    res.json({
      success: true,
      data: {
        items: await listApiKeys(),
        endpoint: ingestUrl(req),
        header: 'X-Conversion-Key',
        // The original single key, still accepted beside these
        environmentKey: !!env.WA_CONVERSION_API_KEY,
      },
    });
  } catch (e) {
    next(e);
  }
};

/** POST /conversion-keys — the key is in this response and nowhere else, ever. */
export const create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { key, record } = await createApiKey({
      name: req.body.name,
      allowedIps: req.body.allowedIps,
      scopes: req.body.scopes,
      sendPerMinute: req.body.sendPerMinute,
      createdBy: req.user!.id,
    });
    res.status(201).json({ success: true, data: { ...record, key } });
  } catch (e) {
    next(e);
  }
};

/** PATCH /conversion-keys/:id — its name, or the addresses it may be used from. */
export const update = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    res.json({
      success: true,
      data: await updateApiKey(String(req.params.id), {
        name: req.body.name,
        allowedIps: req.body.allowedIps,
      }),
    });
  } catch (e) {
    next(e);
  }
};

/** POST /conversion-keys/:id/revoke */
export const revoke = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    res.json({
      success: true,
      data: await revokeApiKey(String(req.params.id), req.user?.id ?? null),
    });
  } catch (e) {
    next(e);
  }
};
