import { Router } from 'express';
import { Role } from '@prisma/client';
import { z } from 'zod';
import * as webhookController from '../controllers/webhook.controller';
import { validate } from '../validators/validate';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { requireTeamPermission } from '../middleware/team-permission';
import { audit } from '../middleware/audit';
import { createApiKeySchema } from '../services/webhooks/api-keys';

/**
 * /api/v1/api-keys — a company's keys for the read-only integrations API
 * (Settings → Webhooks & API), 11 Nov 2026. The owner and members with the
 * Integrations permission; a plan that includes Webhooks & API to make one
 * (services/webhooks/plan.ts).
 */
const router = Router();

router.use(protect);
router.use(restrictTo(Role.EMPLOYER));
router.use(requireTeamPermission('integrations.manage'));

const keyIdSchema = z.object({ params: z.object({ id: z.string().min(1) }) });

router.get('/', webhookController.listKeys);
router.post(
  '/',
  validate(createApiKeySchema),
  audit('API_KEY_CREATE', 'ApiKey'),
  webhookController.createKey
);
router.delete(
  '/:id',
  validate(keyIdSchema),
  audit('API_KEY_REVOKE', 'ApiKey'),
  webhookController.revokeKey
);

export default router;
