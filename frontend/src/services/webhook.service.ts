import api from '@/lib/api';
import { API } from '@/constants/api';
import type { ApiResponse, PaginatedData } from '@/types/api';
import type {
  ApiKey,
  ApiKeyList,
  WebhookEndpoint,
  WebhookDelivery,
  WebhookDeliveryDetail,
  CreateWebhookRequest,
  UpdateWebhookRequest,
  RotateWindow,
  WebhookCatalog,
  WebhookListResult,
} from '@/types/webhook';

/** The routes one set of webhook URLs is kept under (`API.WEBHOOKS`'s shape). */
export interface WebhookPaths {
  BASE: string;
  CATALOG: string;
  DETAIL: (id: string) => string;
  DELIVERIES: (id: string) => string;
  DELIVERY: (id: string, deliveryId: string) => string;
  RESEND: (id: string, deliveryId: string) => string;
  TEST: (id: string) => string;
  ROTATE_SECRET: (id: string) => string;
}

/** The webhook URL calls, against one set of routes. */
function webhookServiceFor(paths: WebhookPaths) {
  return {
    async create(data: CreateWebhookRequest): Promise<ApiResponse<WebhookEndpoint>> {
      const res = await api.post(paths.BASE, data);
      return res.data;
    },

    async list(): Promise<ApiResponse<WebhookListResult>> {
      const res = await api.get(paths.BASE);
      return res.data;
    },

    async catalog(): Promise<ApiResponse<WebhookCatalog>> {
      const res = await api.get(paths.CATALOG);
      return res.data;
    },

    async getById(id: string): Promise<ApiResponse<WebhookEndpoint>> {
      const res = await api.get(paths.DETAIL(id));
      return res.data;
    },

    async update(id: string, data: UpdateWebhookRequest): Promise<ApiResponse<WebhookEndpoint>> {
      const res = await api.patch(paths.DETAIL(id), data);
      return res.data;
    },

    async delete(id: string): Promise<ApiResponse<null>> {
      const res = await api.delete(paths.DETAIL(id));
      return res.data;
    },

    async getDeliveries(
      id: string,
      page: number = 1,
      params: {
        limit?: number;
        status?: string;
        event?: string;
        sortBy?: string;
        sortOrder?: 'asc' | 'desc';
      } = {},
    ): Promise<ApiResponse<PaginatedData<WebhookDelivery>>> {
      const res = await api.get(paths.DELIVERIES(id), {
        params: { page, limit: params.limit ?? 20, ...params },
      });
      return res.data;
    },

    async getDelivery(id: string, deliveryId: string): Promise<ApiResponse<WebhookDeliveryDetail>> {
      const res = await api.get(paths.DELIVERY(id, deliveryId));
      return res.data;
    },

    async resend(id: string, deliveryId: string): Promise<ApiResponse<{ deliveryId: string }>> {
      const res = await api.post(paths.RESEND(id, deliveryId));
      return res.data;
    },

    /** A test message: the chosen event's sample (or a plain test), marked test: true */
    async test(id: string, event?: string): Promise<ApiResponse<{ deliveryId: string }>> {
      const res = await api.post(paths.TEST(id), event ? { event } : {});
      return res.data;
    },

    async rotateSecret(
      id: string,
      expireCurrentIn: RotateWindow,
    ): Promise<ApiResponse<WebhookEndpoint>> {
      const res = await api.post(paths.ROTATE_SECRET(id), { expireCurrentIn });
      return res.data;
    },
  };
}

/**
 * Settings → Webhooks & API: a company's webhook URLs and API keys (backend
 * services/webhooks, 11 Nov 2026).
 */
export const webhookService = webhookServiceFor(API.WEBHOOKS);

/**
 * WhatsApp → Webhooks: Hire Adda's own URLs for the WhatsApp events, shared by
 * the admins who manage them (13 Nov 2026). The same calls, on the WhatsApp
 * console's routes.
 */
export const whatsappWebhookService = webhookServiceFor(API.SUPER_ADMIN.WA_OUTBOUND_WEBHOOKS);

export type WebhookService = typeof webhookService;

export const apiKeyService = {
  async list(): Promise<ApiResponse<ApiKeyList>> {
    const res = await api.get(API.API_KEYS.BASE);
    return res.data;
  },

  /** The key itself is in the answer this once (`apiKey`) */
  async create(data: {
    name: string;
    scopes: string[];
    expiresInDays?: number | null;
  }): Promise<ApiResponse<{ key: ApiKey; apiKey: string }>> {
    const res = await api.post(API.API_KEYS.BASE, data);
    return res.data;
  },

  async revoke(id: string): Promise<ApiResponse<ApiKey>> {
    const res = await api.delete(API.API_KEYS.DETAIL(id));
    return res.data;
  },
};
