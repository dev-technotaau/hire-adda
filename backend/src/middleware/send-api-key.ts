import type { RequestHandler } from 'express';
import { AppError } from './error';
import { verifyApiKey } from '../services/whatsapp-api-key.service';

/**
 * Auth for the send API (POST /api/v1/whatsapp/ingest/send): a key made under
 * WhatsApp → Settings that may send (its "Send messages" scope). There is no
 * environment key for sending, and a key that may only report conversions is
 * refused. The key is named on the audit entry and on the sends it makes.
 */
export const requireSendApiKey: RequestHandler = async (req, res, next) => {
  try {
    const auth = req.header('authorization') ?? '';
    const presented = (
      req.header('x-api-key') ?? (auth.startsWith('Bearer ') ? auth.slice(7) : '')
    ).trim();
    if (!presented) {
      return next(new AppError('An API key is required (X-API-Key)', 401, 'WA_API_KEY_MISSING'));
    }
    const managed = await verifyApiKey(presented, req.ip, 'send');
    if (managed.ok) {
      res.locals.waApiKeyId = managed.key.id;
      res.locals.waApiKeySendPerMinute = managed.key.sendPerMinute;
      res.locals.auditDetails = { apiKey: managed.key.name, apiKeyPrefix: managed.key.prefix };
      return next();
    }
    const message =
      managed.reason === 'revoked'
        ? ['This key has been revoked', 401, 'WA_API_KEY_REVOKED']
        : managed.reason === 'ip'
          ? ['This key may not be used from this address', 403, 'WA_API_KEY_IP_REFUSED']
          : managed.reason === 'scope'
            ? ['This key may not send messages (give it the Send scope)', 403, 'WA_API_KEY_SCOPE']
            : ['Unknown API key', 401, 'WA_API_KEY_UNKNOWN'];
    return next(new AppError(String(message[0]), Number(message[1]), String(message[2])));
  } catch (e) {
    next(e);
  }
};
