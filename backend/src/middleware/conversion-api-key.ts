import crypto from 'crypto';
import type { RequestHandler } from 'express';
import { env } from '../config/env';
import { AppError } from './error';
import { hasActiveApiKeys, verifyApiKey } from '../services/whatsapp-api-key.service';

/**
 * Auth for the server-to-server WhatsApp conversion ingest
 * (POST /api/v1/whatsapp/ingest/conversions, mounted in app.ts).
 *
 * A website or CRM reporting a conversion has no staff session, and must never
 * be handed anything that opens the console. It presents a key in
 * `X-Conversion-Key` (or as a Bearer token):
 *
 *  - a key made under WhatsApp → Settings (whatsapp-api-key.service): named,
 *    optionally limited to the caller's addresses, revocable, its last use
 *    shown — and named on the audit entry and on every conversion it reports;
 *  - or WA_CONVERSION_API_KEY from the environment, the original single key,
 *    still accepted (constant-time compare).
 *
 * Fails closed: with no environment key and no live key the route is off
 * (503), never "open to anyone".
 */
export const requireConversionApiKey: RequestHandler = async (req, res, next) => {
  try {
    const auth = req.header('authorization') ?? '';
    const presented = (
      req.header('x-conversion-key') ?? (auth.startsWith('Bearer ') ? auth.slice(7) : '')
    ).trim();
    const environmentKey = env.WA_CONVERSION_API_KEY;

    if (presented) {
      const managed = await verifyApiKey(presented, req.ip, 'conversions');
      if (managed.ok) {
        res.locals.waApiKeyId = managed.key.id;
        res.locals.auditDetails = { apiKey: managed.key.name, apiKeyPrefix: managed.key.prefix };
        return next();
      }
      if (managed.reason === 'revoked') {
        return next(
          new AppError('This conversion key has been revoked', 401, 'WA_CONVERSION_KEY_REVOKED')
        );
      }
      if (managed.reason === 'ip') {
        return next(
          new AppError(
            'This conversion key may not be used from this address',
            403,
            'WA_CONVERSION_KEY_IP_REFUSED'
          )
        );
      }
      if (environmentKey) {
        const a = Buffer.from(presented);
        const b = Buffer.from(environmentKey);
        if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
          res.locals.auditDetails = { apiKey: 'Environment key (WA_CONVERSION_API_KEY)' };
          return next();
        }
      }
    }

    if (!environmentKey && !(await hasActiveApiKeys())) {
      return next(
        new AppError(
          'Conversion ingest is not set up: make a key under WhatsApp → Settings → Marketing & ads',
          503,
          'WA_CONVERSION_API_DISABLED'
        )
      );
    }
    return next(new AppError('Invalid conversion API key', 401, 'WA_CONVERSION_API_UNAUTHORIZED'));
  } catch (err) {
    next(err);
  }
};
