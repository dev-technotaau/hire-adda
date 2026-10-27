import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { Role } from '@prisma/client';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { validate } from '../validators/validate';
import { audit } from '../middleware/audit';
import { requireTeamPermission } from '../middleware/team-permission';
import {
  connect,
  connectOptions,
  connectSchema,
  disconnect,
  listConnections,
} from '../ingest/employer-connect';

/**
 * /api/v1/employer/ats-connections — "Connect your ATS" for registered
 * employers (external-jobs-free-routes-scope.md §5.3). The company owner
 * connects a board, feed or key; jobs synced from it appear on the
 * company's page, read-only. Keys are redacted from the audit trail.
 */

const router = Router();
router.use(protect);
router.use(restrictTo(Role.EMPLOYER));
router.use(requireTeamPermission('integrations.manage'));

const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown>) =>
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await fn(req, res);
    } catch (e) {
      next(e);
    }
  };

router.get(
  '/options',
  wrap(async (_req, res) => res.json({ success: true, data: connectOptions() }))
);

router.get(
  '/',
  wrap(async (req, res) => res.json({ success: true, data: await listConnections(req.user!.id) }))
);

router.post(
  '/',
  validate({ body: connectSchema }),
  audit('EMPLOYER_ATS_CONNECT', 'JobSourceBoard'),
  wrap(async (req, res) =>
    res.status(201).json({ success: true, data: await connect(req.user!.id, req.body) })
  )
);

router.delete(
  '/:id',
  validate({ params: z.object({ id: z.string().uuid() }) }),
  audit('EMPLOYER_ATS_DISCONNECT', 'JobSourceBoard'),
  wrap(async (req, res) =>
    res.json({ success: true, data: await disconnect(req.user!.id, String(req.params.id)) })
  )
);

export default router;
