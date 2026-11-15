import type { Request, Response, NextFunction } from 'express';
import {
  catalogFor,
  createEndpoint,
  deleteEndpoint,
  getDelivery,
  getEndpoint,
  listDeliveries,
  listEndpoints,
  resendDelivery,
  rotateSecret,
  scopeOf,
  sendTest,
  updateEndpoint,
  whatsappScope,
  type WebhookScope,
} from '../services/webhooks/endpoints';
import { createApiKey, listApiKeys, revokeApiKey } from '../services/webhooks/api-keys';
import { assertPermission } from '../middleware/require-permission';

/**
 * Settings → Webhooks & API (11 Nov 2026, services/webhooks): a company's
 * webhook URLs and API keys, for its owner and members with the
 * Integrations permission (routes/webhook.routes.ts); staff manage their own
 * platform URLs through the same routes, with `integrations.manage`.
 *
 * The same handlers serve WhatsApp → Webhooks (13 Nov 2026): Hire Adda's own
 * URLs for the WhatsApp events, shared by everyone who manages them
 * (routes/super-admin-whatsapp.routes.ts, `whatsapp.settings.webhooks`).
 */

type Handler = (req: Request, res: Response) => Promise<void>;
type ScopeOf = (req: Request) => Promise<WebhookScope>;

const wrap =
  (fn: Handler) =>
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await fn(req, res);
    } catch (error) {
      next(error);
    }
  };

/**
 * /webhooks: the caller's company, or an admin's own platform URLs. Those
 * receive every company's events, so an admin needs `integrations.manage` to
 * keep one; employers are checked by their team permission (the route). Not
 * `requirePermission` on the router: it refuses every employer.
 */
const selfScope: ScopeOf = async (req) => {
  const scope = await scopeOf(req.user as { id: string; role: string });
  if (scope.kind === 'staff') await assertPermission(req, 'integrations.manage');
  return scope;
};

/** WhatsApp → Webhooks: the route has checked `whatsapp.settings.webhooks`. */
const whatsappWebhookScope: ScopeOf = async (req) =>
  whatsappScope(req.user as { id: string; role: string });

/** The webhook URL handlers for one way of telling whose URLs a request is about. */
function webhookHandlers(scope: ScopeOf) {
  return {
    /** GET /webhooks */
    listWebhooks: wrap(async (req, res) => {
      const page = parseInt(req.query.page as string) || 1;
      const limit = parseInt(req.query.limit as string) || 50;
      res
        .status(200)
        .json({ status: 'success', data: await listEndpoints(await scope(req), page, limit) });
    }),

    /** GET /webhooks/catalog */
    getCatalog: wrap(async (req, res) => {
      res.status(200).json({ status: 'success', data: catalogFor(await scope(req)) });
    }),

    /** POST /webhooks */
    createWebhook: wrap(async (req, res) => {
      const created = await createEndpoint(await scope(req), req.body);
      res.locals.auditEntityId = created.id;
      res.status(201).json({
        status: 'success',
        message: 'Webhook created successfully',
        data: created,
      });
    }),

    /** GET /webhooks/:id */
    getWebhook: wrap(async (req, res) => {
      res.status(200).json({
        status: 'success',
        data: await getEndpoint(await scope(req), req.params.id as string),
      });
    }),

    /** PATCH /webhooks/:id */
    updateWebhook: wrap(async (req, res) => {
      const updated = await updateEndpoint(await scope(req), req.params.id as string, req.body);
      res
        .status(200)
        .json({ status: 'success', message: 'Webhook updated successfully', data: updated });
    }),

    /** DELETE /webhooks/:id */
    deleteWebhook: wrap(async (req, res) => {
      await deleteEndpoint(await scope(req), req.params.id as string);
      res.status(200).json({ status: 'success', message: 'Webhook deleted successfully' });
    }),

    /** POST /webhooks/:id/rotate-secret */
    rotateWebhookSecret: wrap(async (req, res) => {
      const rotated = await rotateSecret(
        await scope(req),
        req.params.id as string,
        req.body?.expireCurrentIn ?? '24h'
      );
      res.status(200).json({ status: 'success', message: 'Secret rotated', data: rotated });
    }),

    /** POST /webhooks/:id/test */
    testWebhook: wrap(async (req, res) => {
      const result = await sendTest(await scope(req), req.params.id as string, req.body?.event);
      res.status(200).json({ status: 'success', message: result.message, data: result });
    }),

    /** GET /webhooks/:id/deliveries */
    getDeliveries: wrap(async (req, res) => {
      const q = req.query as Record<string, string | undefined>;
      const data = await listDeliveries(await scope(req), req.params.id as string, {
        page: q.page ? Number(q.page) : undefined,
        limit: q.limit ? Math.min(Number(q.limit), 100) : undefined,
        status: q.status,
        event: q.event,
        sortBy: q.sortBy,
        sortOrder: q.sortOrder === 'asc' ? 'asc' : q.sortOrder === 'desc' ? 'desc' : undefined,
      });
      res.status(200).json({ status: 'success', data });
    }),

    /** GET /webhooks/:id/deliveries/:deliveryId */
    getDeliveryDetail: wrap(async (req, res) => {
      const data = await getDelivery(
        await scope(req),
        req.params.id as string,
        req.params.deliveryId as string
      );
      res.status(200).json({ status: 'success', data });
    }),

    /** POST /webhooks/:id/deliveries/:deliveryId/resend */
    resendWebhookDelivery: wrap(async (req, res) => {
      const data = await resendDelivery(
        await scope(req),
        req.params.id as string,
        req.params.deliveryId as string
      );
      res.status(200).json({ status: 'success', message: 'Queued to send again', data });
    }),
  };
}

export const {
  listWebhooks,
  getCatalog,
  createWebhook,
  getWebhook,
  updateWebhook,
  deleteWebhook,
  rotateWebhookSecret,
  testWebhook,
  getDeliveries,
  getDeliveryDetail,
  resendWebhookDelivery,
} = webhookHandlers(selfScope);

/** WhatsApp → Webhooks (/super-admin/whatsapp/webhooks): the same handlers, Hire Adda's shared URLs. */
export const whatsappWebhooks = webhookHandlers(whatsappWebhookScope);

// ── API keys (/api-keys) ───────────────────────────────────────────────

/** GET /api-keys */
export const listKeys = wrap(async (req, res) => {
  res.status(200).json({ status: 'success', data: await listApiKeys(await selfScope(req)) });
});

/** POST /api-keys */
export const createKey = wrap(async (req, res) => {
  const created = await createApiKey(await selfScope(req), req.body);
  res.locals.auditEntityId = created.key.id;
  res.status(201).json({ status: 'success', message: 'API key created', data: created });
});

/** DELETE /api-keys/:id */
export const revokeKey = wrap(async (req, res) => {
  const data = await revokeApiKey(await selfScope(req), req.params.id as string);
  res.status(200).json({ status: 'success', message: 'API key revoked', data });
});
