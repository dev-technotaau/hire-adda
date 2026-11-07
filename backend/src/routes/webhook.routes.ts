import { Router } from 'express';
import * as webhookController from '../controllers/webhook.controller';
import { validate } from '../validators/validate';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { requireTeamPermission } from '../middleware/team-permission';
import { Role } from '@prisma/client';
import {
  createWebhookSchema,
  updateWebhookSchema,
  webhookIdSchema,
} from '../schemas/webhook.schema';
import { audit } from '../middleware/audit';

const router = Router();

// All webhook routes require authentication
router.use(protect);

// Only EMPLOYER, ADMIN, and SUPER_ADMIN can manage webhooks
router.use(restrictTo(Role.EMPLOYER, Role.ADMIN, Role.SUPER_ADMIN));
// A team member's own endpoints receive the company's events: integrations.manage
router.use(requireTeamPermission('integrations.manage'));

router.post(
  '/',
  validate(createWebhookSchema),
  audit('WEBHOOK_CREATE', 'Webhook'),
  webhookController.createWebhook
);
router.get('/', webhookController.listWebhooks);
router.get('/:id', validate(webhookIdSchema), webhookController.getWebhook);
router.patch(
  '/:id',
  validate(updateWebhookSchema),
  audit('WEBHOOK_UPDATE', 'Webhook'),
  webhookController.updateWebhook
);
router.delete(
  '/:id',
  validate(webhookIdSchema),
  audit('WEBHOOK_DELETE', 'Webhook'),
  webhookController.deleteWebhook
);
router.get('/:id/deliveries', validate(webhookIdSchema), webhookController.getDeliveries);
router.post(
  '/:id/test',
  validate(webhookIdSchema),
  audit('WEBHOOK_TEST', 'Webhook'),
  webhookController.testWebhook
);

export default router;
