import express, { Router, type Request, type Response, type NextFunction } from 'express';
import type { JobSource } from '@prisma/client';
import { z } from 'zod';
import { AppError } from '../middleware/error';
import { partnerFailureLimiter } from '../middleware/rate-limit';
import { pushBatchSchema } from '../ingest/inbound-schema';
import {
  authenticatePartner,
  enforcePushRate,
  handlePush,
  ipAllowed,
  presentedKey,
  pushJobStates,
  pushRunStatus,
} from '../ingest/push';
import { audit } from '../middleware/audit';

/**
 * /api/v1/partner — the push API for partners (external-jobs-free-routes-scope.md §6.2).
 *
 * Mounted in app.ts before the global JSON parser (10 KB), the per-IP API
 * limiter and CSRF: partners send batches of up to 500 jobs and carry a key,
 * not a session. Every request is authenticated by the partner's key, then
 * its IP allow-list and its own rate limit. Documented at /employers/feeds.
 */

type PartnerRequest = Request & { partnerSource?: JobSource };

const router = Router();
router.use(partnerFailureLimiter);
router.use(express.json({ limit: '5mb' }));

router.use(async (req: PartnerRequest, _res: Response, next: NextFunction) => {
  try {
    const source = await authenticatePartner(presentedKey(req.headers));
    if (!ipAllowed(req.ip, source.pushIpAllowList)) {
      throw new AppError("This address is not on the feed's allow-list", 403, 'PUSH_IP_DENIED');
    }
    await enforcePushRate(source);
    req.partnerSource = source;
    next();
  } catch (err) {
    next(err);
  }
});

/** A key check that does nothing else. */
router.get('/ping', (req: PartnerRequest, res: Response) => {
  res.json({
    success: true,
    data: { source: req.partnerSource!.key, time: new Date().toISOString() },
  });
});

router.post(
  '/jobs',
  audit('PARTNER_JOBS_PUSH', 'JobSource', { anonymous: true }),
  async (req: PartnerRequest, res: Response, next: NextFunction) => {
    try {
      // The partner's source is the record (audit entry)
      res.locals.auditEntityId = req.partnerSource?.id;
      const parsed = pushBatchSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Validation failed',
            details: parsed.error.issues
              .slice(0, 100)
              .map((i) => ({ field: i.path.join('.'), message: i.message })),
          },
        });
        return;
      }
      const idem = req.get('Idempotency-Key');
      if (idem && idem.length > 200) {
        throw new AppError('Idempotency-Key is too long', 400, 'VALIDATION_ERROR');
      }
      const result = await handlePush(req.partnerSource!, parsed.data, idem ?? null);
      if (result.replayed) res.setHeader('Idempotent-Replayed', 'true');
      res.status(result.code).json(result.body);
    } catch (err) {
      next(err);
    }
  }
);

router.get('/jobs/runs/:runId', async (req: PartnerRequest, res: Response, next: NextFunction) => {
  try {
    const runId = z.string().uuid().parse(req.params.runId);
    res.json({ success: true, data: await pushRunStatus(req.partnerSource!, runId) });
  } catch (err) {
    next(err instanceof z.ZodError ? new AppError('Invalid run id', 400, 'VALIDATION_ERROR') : err);
  }
});

/** The state of up to 500 jobs on Hire Adda: ?ids=a,b,c */
router.get('/jobs', async (req: PartnerRequest, res: Response, next: NextFunction) => {
  try {
    const ids = String(req.query.ids ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (ids.length === 0) throw new AppError('Give job ids: ?ids=a,b,c', 400, 'VALIDATION_ERROR');
    res.json({ success: true, data: await pushJobStates(req.partnerSource!, ids) });
  } catch (err) {
    next(err);
  }
});

export default router;
