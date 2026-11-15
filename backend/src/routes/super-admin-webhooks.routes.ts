import { Router, type NextFunction, type Request, type Response } from 'express';
import { Role } from '@prisma/client';
import { z } from 'zod';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { requireMfaEnabled } from '../middleware/require-mfa';
import { requirePermission } from '../middleware/require-permission';
import { trackAdminActivity } from '../middleware/admin-activity';
import { audit } from '../middleware/audit';
import { AppError } from '../middleware/error';
import { validate } from '../validators/validate';
import {
  adminDisable,
  adminEnable,
  adminEndpointsQuery,
  adminGetDelivery,
  adminGetEndpoint,
  adminKeysQuery,
  adminListApiKeys,
  adminListDeliveries,
  adminListEndpoints,
  adminOverview,
  adminResend,
  adminRevokeApiKey,
  disableSchema,
} from '../services/webhooks/admin';
import { isWhatsappEvent } from '../services/webhooks/catalog';
import { getWebhookSettings, updateWebhookSettings } from '../services/webhooks/settings';
import { publicCatalog } from '../services/webhooks/catalog';
import { permissionService } from '../services/permission.service';

/**
 * /api/v1/super-admin/webhooks: every company's webhook URLs and API keys
 * (services/webhooks/admin.ts, 11 Nov 2026).
 *
 * Admins and super admins with MFA:
 *  - `integrations.view`      the URLs, their deliveries' outcomes, the keys, the limits;
 *  - `integrations.payloads`  what a delivery sent (it can hold candidates' contact details);
 *  - `integrations.manage`    switch a URL off or on, resend, revoke a key;
 *  - `integrations.settings`  the limits.
 */
const router = Router();
router.use(protect);
router.use(restrictTo(Role.ADMIN, Role.SUPER_ADMIN));
router.use(requireMfaEnabled);
router.use(trackAdminActivity);

const view = requirePermission('integrations.view');
const manage = requirePermission('integrations.manage');
const settings = requirePermission('integrations.settings');

const idParams = z.object({ id: z.string().min(1) });
const deliveryParams = z.object({ id: z.string().min(1), deliveryId: z.string().min(1) });

const deliveriesQuery = z.object({
  page: z.coerce.number().int().min(1).max(10_000).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  status: z.enum(['PENDING', 'RETRYING', 'SUCCEEDED', 'FAILED', 'CANCELLED']).optional(),
  event: z.string().max(80).optional(),
  sortBy: z.string().max(40).optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
});

const wrap =
  (fn: (req: Request, res: Response) => Promise<void>) =>
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await fn(req, res);
    } catch (error) {
      next(error);
    }
  };

const actorId = (req: Request) => (req.user as { id: string }).id;

router.get(
  '/overview',
  view,
  wrap(async (_req, res) => {
    res.json({ status: 'success', data: await adminOverview() });
  })
);

router.get(
  '/catalog',
  view,
  wrap(async (_req, res) => {
    res.json({ status: 'success', data: publicCatalog({ includeStaffOnly: true }) });
  })
);

router.get(
  '/endpoints',
  view,
  validate({ query: adminEndpointsQuery }),
  wrap(async (req, res) => {
    res.json({
      status: 'success',
      data: await adminListEndpoints(req.query as z.infer<typeof adminEndpointsQuery>),
    });
  })
);

router.get(
  '/endpoints/:id',
  view,
  validate({ params: idParams }),
  wrap(async (req, res) => {
    res.json({ status: 'success', data: await adminGetEndpoint(String(req.params.id)) });
  })
);

router.get(
  '/endpoints/:id/deliveries',
  view,
  validate({ params: idParams, query: deliveriesQuery }),
  wrap(async (req, res) => {
    res.json({
      status: 'success',
      data: await adminListDeliveries(
        String(req.params.id),
        req.query as z.infer<typeof deliveriesQuery>
      ),
    });
  })
);

router.get(
  '/endpoints/:id/deliveries/:deliveryId',
  view,
  validate({ params: deliveryParams }),
  wrap(async (req, res) => {
    const user = req.user as { id: string; role: string };
    // What was sent is shown only with its own grant; a WhatsApp event's (a
    // customer's number and message) needs the WhatsApp webhooks one too
    const [payloads, whatsapp] = await Promise.all([
      permissionService.can(user.id, user.role, 'integrations.payloads').catch(() => false),
      permissionService.can(user.id, user.role, 'whatsapp.settings.webhooks').catch(() => false),
    ]);
    const detail = await adminGetDelivery(
      String(req.params.id),
      String(req.params.deliveryId),
      (event) => payloads && (whatsapp || !isWhatsappEvent(event))
    );
    res.json({
      status: 'success',
      data: {
        ...detail,
        ...(detail.payloadHidden && payloads && isWhatsappEvent(detail.event)
          ? {
              payloadHiddenReason:
                'What a WhatsApp delivery sent (a customer’s number and message) is shown only to admins who manage WhatsApp webhooks.',
            }
          : {}),
      },
    });
  })
);

router.post(
  '/endpoints/:id/disable',
  manage,
  validate(disableSchema),
  audit('WEBHOOK_STAFF_DISABLE', 'Webhook'),
  wrap(async (req, res) => {
    res.locals.auditEntityId = req.params.id;
    res.json({
      status: 'success',
      message: 'Switched off',
      data: await adminDisable(String(req.params.id), req.body.reason, actorId(req)),
    });
  })
);

router.post(
  '/endpoints/:id/enable',
  manage,
  validate({ params: idParams }),
  audit('WEBHOOK_STAFF_ENABLE', 'Webhook'),
  wrap(async (req, res) => {
    res.locals.auditEntityId = req.params.id;
    res.json({
      status: 'success',
      message: 'Switched back on',
      data: await adminEnable(String(req.params.id)),
    });
  })
);

router.post(
  '/endpoints/:id/deliveries/:deliveryId/resend',
  manage,
  validate({ params: deliveryParams }),
  audit('WEBHOOK_RESEND', 'Webhook'),
  wrap(async (req, res) => {
    res.locals.auditEntityId = req.params.id;
    res.json({
      status: 'success',
      message: 'Queued to send again',
      data: await adminResend(String(req.params.id), String(req.params.deliveryId), actorId(req)),
    });
  })
);

router.get(
  '/api-keys',
  view,
  validate({ query: adminKeysQuery }),
  wrap(async (req, res) => {
    res.json({
      status: 'success',
      data: await adminListApiKeys(req.query as z.infer<typeof adminKeysQuery>),
    });
  })
);

router.post(
  '/api-keys/:id/revoke',
  manage,
  validate({ params: idParams }),
  audit('API_KEY_STAFF_REVOKE', 'ApiKey'),
  wrap(async (req, res) => {
    res.locals.auditEntityId = req.params.id;
    res.json({
      status: 'success',
      message: 'API key revoked',
      data: await adminRevokeApiKey(String(req.params.id), actorId(req)),
    });
  })
);

router.get(
  '/settings',
  view,
  wrap(async (_req, res) => {
    res.json({ status: 'success', data: await getWebhookSettings({ fresh: true }) });
  })
);

router.put(
  '/settings',
  settings,
  audit('WEBHOOK_SETTINGS_UPDATE', 'SystemConfig'),
  wrap(async (req, res) => {
    try {
      const next = await updateWebhookSettings(req.body ?? {}, actorId(req));
      res.json({ status: 'success', message: 'Limits saved', data: next });
    } catch (err) {
      if (err instanceof z.ZodError) {
        const problem = new AppError('Validation failed', 400, 'VALIDATION_ERROR') as AppError & {
          details?: unknown;
        };
        problem.details = err.issues.map((i) => ({
          field: i.path.join('.'),
          message: i.message,
          code: i.code,
        }));
        throw problem;
      }
      throw err;
    }
  })
);

export default router;
