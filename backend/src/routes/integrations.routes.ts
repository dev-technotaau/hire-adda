import { Router, type NextFunction, type Request, type Response } from 'express';
import { AppError } from '../middleware/error';
import { cache } from '../middleware/cache';
import { cvLinkLimiter, integrationsFailureLimiter } from '../middleware/rate-limit';
import {
  assertScope,
  authenticateApiKey,
  enforceApiKeyRate,
  presentedApiKey,
  touchApiKey,
  type ApiKeyContext,
} from '../services/webhooks/api-keys';
import { publicCatalog } from '../services/webhooks/catalog';
import {
  apiApplicationCv,
  apiGetApplication,
  apiGetJob,
  apiListApplications,
  apiListJobs,
  apiMe,
  cvLinkFile,
  listApplicationsQuery,
  listJobsQuery,
} from '../services/webhooks/public-api';
import { sendDocument } from '../utils/send-document';
import { integrationsOpenApiDoc } from '../controllers/well-known.controller';

/**
 * /api/v1/integrations — the read-only API for a company's own systems
 * (11 Nov 2026, services/webhooks; documented at /developers/api).
 *
 * Mounted in app.ts before the per-IP API limiter and CSRF: callers carry an
 * API key, not a session. Every request is authenticated by the key, then
 * its scope and its own rate limit. Three routes need no key: the webhook
 * event catalogue (the developer page reads it), the signed CV links in
 * webhook messages, and this API's OpenAPI description.
 */

type KeyRequest = Request & { apiKey?: ApiKeyContext };

const router = Router();

const wrap =
  (fn: (req: KeyRequest, res: Response) => Promise<void>) =>
  async (req: KeyRequest, res: Response, next: NextFunction): Promise<void> => {
    try {
      await fn(req, res);
    } catch (error) {
      next(error);
    }
  };

// ── No key ──

/** The webhook events with a sample message each (the developer page). */
router.get(
  '/catalog',
  cache({ ttl: 600 }),
  wrap(async (_req, res) => {
    res.json({ success: true, data: publicCatalog() });
  })
);

/**
 * A CV link (a webhook message's, or the API's 5-minute download): the CV
 * itself, with the company's footer and reference on it, if the company may
 * still see it.
 */
router.get(
  '/cv/:token',
  cvLinkLimiter,
  wrap(async (req, res) => {
    const file = await cvLinkFile(String(req.params.token));
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-CV-Reference', file.reference);
    sendDocument(res, file, 'attachment');
  })
);

/** This API described for machines (OpenAPI 3.1; the API catalog's service-desc, 9 Dec 2026) */
router.get('/openapi.json', integrationsOpenApiDoc);

// ── With a key ──

router.use(integrationsFailureLimiter);
router.use(async (req: KeyRequest, res: Response, next: NextFunction) => {
  try {
    const ctx = await authenticateApiKey(presentedApiKey(req.headers));
    const rate = await enforceApiKeyRate(ctx);
    res.setHeader('X-RateLimit-Limit', String(rate.limit));
    res.setHeader('X-RateLimit-Remaining', String(rate.remaining));
    res.setHeader('Cache-Control', 'no-store');
    void touchApiKey(ctx, req.ip);
    req.apiKey = ctx;
    next();
  } catch (err) {
    next(err);
  }
});

router.get(
  '/me',
  wrap(async (req, res) => {
    res.json({ success: true, data: await apiMe(req.apiKey!) });
  })
);

router.get(
  '/jobs',
  wrap(async (req, res) => {
    assertScope(req.apiKey!, 'jobs:read');
    const parsed = listJobsQuery.safeParse(req.query);
    if (!parsed.success) {
      throw new AppError(
        parsed.error.issues.map((i) => i.message).join('; '),
        400,
        'VALIDATION_ERROR'
      );
    }
    const out = await apiListJobs(req.apiKey!, parsed.data);
    res.json({ success: true, data: out.data, nextCursor: out.nextCursor });
  })
);

router.get(
  '/jobs/:id',
  wrap(async (req, res) => {
    assertScope(req.apiKey!, 'jobs:read');
    res.json({ success: true, data: await apiGetJob(req.apiKey!, String(req.params.id)) });
  })
);

router.get(
  '/applications',
  wrap(async (req, res) => {
    assertScope(req.apiKey!, 'applications:read');
    const parsed = listApplicationsQuery.safeParse(req.query);
    if (!parsed.success) {
      throw new AppError(
        parsed.error.issues.map((i) => i.message).join('; '),
        400,
        'VALIDATION_ERROR'
      );
    }
    const out = await apiListApplications(req.apiKey!, parsed.data);
    res.json({ success: true, data: out.data, nextCursor: out.nextCursor });
  })
);

router.get(
  '/applications/:id',
  wrap(async (req, res) => {
    assertScope(req.apiKey!, 'applications:read');
    res.json({ success: true, data: await apiGetApplication(req.apiKey!, String(req.params.id)) });
  })
);

router.get(
  '/applications/:id/cv',
  wrap(async (req, res) => {
    assertScope(req.apiKey!, 'applications:read');
    res.json({ success: true, data: await apiApplicationCv(req.apiKey!, String(req.params.id)) });
  })
);

export default router;
