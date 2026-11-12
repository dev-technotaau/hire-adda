import { prisma } from '../config/prisma';
import { AppError } from '../middleware/error';
import {
  createEndpoint,
  deleteEndpoint,
  getEndpoint,
  listDeliveries,
  listEndpoints,
  scopeOf,
  sendTest,
  updateEndpoint,
} from './webhooks/endpoints';
import { emitWebhookEvent } from './webhooks/emit';
import { legacySignature } from './webhooks/signing';

/**
 * v1's webhook service, kept for anything that still calls it (11 Nov 2026).
 * Webhooks v2 lives in services/webhooks: endpoints belong to companies,
 * deliveries are retried for about a day, secrets are encrypted. Each method
 * here does what its name said, through v2.
 */

async function scopeForUser(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true },
  });
  if (!user) throw new AppError('User not found', 404);
  return scopeOf(user);
}

export const webhookService = {
  async register(userId: string, url: string, events: string[], description?: string) {
    return createEndpoint(await scopeForUser(userId), { url, events, description });
  },

  async update(
    userId: string,
    webhookId: string,
    data: { url?: string; events?: string[]; description?: string; isActive?: boolean }
  ) {
    return updateEndpoint(await scopeForUser(userId), webhookId, data);
  },

  async delete(userId: string, webhookId: string) {
    await deleteEndpoint(await scopeForUser(userId), webhookId);
  },

  async list(userId: string, page = 1, limit = 20) {
    return listEndpoints(await scopeForUser(userId), page, limit);
  },

  async getById(userId: string, webhookId: string) {
    return getEndpoint(await scopeForUser(userId), webhookId);
  },

  async getDeliveries(webhookId: string, userId: string, page: number = 1, limit: number = 20) {
    return listDeliveries(await scopeForUser(userId), webhookId, { page, limit });
  },

  /** An event with ready-made data, for a company (payload.companyId) or the platform. */
  async dispatch(event: string, payload: Record<string, unknown>) {
    await emitWebhookEvent(event, {
      companyId: typeof payload.companyId === 'string' ? payload.companyId : null,
      build: async () => payload,
    });
  },

  async testWebhook(userId: string, webhookId: string) {
    return sendTest(await scopeForUser(userId), webhookId);
  },

  /** v1's signature: HMAC-SHA256 of the body (v2 adds a timestamped header). */
  generateSignature(secret: string, payload: string): string {
    return legacySignature(payload, secret);
  },
};
