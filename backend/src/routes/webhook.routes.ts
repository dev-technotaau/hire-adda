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
  webhookDeliveryParamsSchema,
  webhookIdSchema,
} from '../schemas/webhook.schema';
import { rotateSecretSchema, testSchema } from '../services/webhooks/endpoints';
import { audit } from '../middleware/audit';

/**
 * /api/v1/webhooks — a company's webhook URLs (Settings → Webhooks & API),
 * v2 11 Nov 2026 (services/webhooks). Its owner and members with the
 * Integrations permission manage all of the company's URLs; staff manage
 * their own platform URLs. The service checks the plan, the limits and
 * every URL.
 */
const router = Router();

// All webhook routes require authentication
router.use(protect);

// Only EMPLOYER, ADMIN, and SUPER_ADMIN can manage webhooks
router.use(restrictTo(Role.EMPLOYER, Role.ADMIN, Role.SUPER_ADMIN));
// The company's URLs: integrations.manage
router.use(requireTeamPermission('integrations.manage'));

router.get('/', webhookController.listWebhooks);
router.get('/catalog', webhookController.getCatalog);

router.post(
  '/',
  validate(createWebhookSchema),
  audit('WEBHOOK_CREATE', 'Webhook'),
  webhookController.createWebhook
);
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
router.post(
  '/:id/rotate-secret',
  validate(rotateSecretSchema),
  audit('WEBHOOK_SECRET_ROTATE', 'Webhook'),
  webhookController.rotateWebhookSecret
);
router.post(
  '/:id/test',
  validate(testSchema),
  audit('WEBHOOK_TEST', 'Webhook'),
  webhookController.testWebhook
);
router.get('/:id/deliveries', validate(webhookIdSchema), webhookController.getDeliveries);
router.get(
  '/:id/deliveries/:deliveryId',
  validate(webhookDeliveryParamsSchema),
  webhookController.getDeliveryDetail
);
router.post(
  '/:id/deliveries/:deliveryId/resend',
  validate(webhookDeliveryParamsSchema),
  audit('WEBHOOK_RESEND', 'Webhook'),
  webhookController.resendWebhookDelivery
);

export default router;
