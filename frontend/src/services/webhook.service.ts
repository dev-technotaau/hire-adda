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

/**
 * Settings → Webhooks & API: a company's webhook URLs and API keys (backend
 * services/webhooks, 11 Nov 2026).
 */
export const webhookService = {
  async create(data: CreateWebhookRequest): Promise<ApiResponse<WebhookEndpoint>> {
    const res = await api.post(API.WEBHOOKS.BASE, data);
    return res.data;
  },

  async list(): Promise<ApiResponse<WebhookListResult>> {
    const res = await api.get(API.WEBHOOKS.BASE);
    return res.data;
  },

  async catalog(): Promise<ApiResponse<WebhookCatalog>> {
    const res = await api.get(API.WEBHOOKS.CATALOG);
    return res.data;
  },

  async getById(id: string): Promise<ApiResponse<WebhookEndpoint>> {
    const res = await api.get(API.WEBHOOKS.DETAIL(id));
    return res.data;
  },

  async update(id: string, data: UpdateWebhookRequest): Promise<ApiResponse<WebhookEndpoint>> {
    const res = await api.patch(API.WEBHOOKS.DETAIL(id), data);
    return res.data;
  },

  async delete(id: string): Promise<ApiResponse<null>> {
    const res = await api.delete(API.WEBHOOKS.DETAIL(id));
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
    const res = await api.get(API.WEBHOOKS.DELIVERIES(id), {
      params: { page, limit: params.limit ?? 20, ...params },
    });
    return res.data;
  },

  async getDelivery(id: string, deliveryId: string): Promise<ApiResponse<WebhookDeliveryDetail>> {
    const res = await api.get(API.WEBHOOKS.DELIVERY(id, deliveryId));
    return res.data;
  },

  async resend(id: string, deliveryId: string): Promise<ApiResponse<{ deliveryId: string }>> {
    const res = await api.post(API.WEBHOOKS.RESEND(id, deliveryId));
    return res.data;
  },

  /** A test message: the chosen event's sample (or a plain test), marked test: true */
  async test(id: string, event?: string): Promise<ApiResponse<{ deliveryId: string }>> {
    const res = await api.post(API.WEBHOOKS.TEST(id), event ? { event } : {});
    return res.data;
  },

  async rotateSecret(
    id: string,
    expireCurrentIn: RotateWindow,
  ): Promise<ApiResponse<WebhookEndpoint>> {
    const res = await api.post(API.WEBHOOKS.ROTATE_SECRET(id), { expireCurrentIn });
    return res.data;
  },
};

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
