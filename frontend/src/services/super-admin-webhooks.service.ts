import api from '@/lib/api';
import { API } from '@/constants/api';
import type { ApiResponse, PaginatedData } from '@/types/api';
import type {
  AdminApiKeyRow,
  AdminPage,
  AdminWebhookOverview,
  AdminWebhookRow,
  ApiKey,
  WebhookCatalog,
  WebhookDelivery,
  WebhookDeliveryDetail,
  WebhookSettings,
} from '@/types/webhook';

/**
 * Super Admin → Webhooks: every company's webhook URLs and API keys
 * (backend routes/super-admin-webhooks.routes.ts, 11 Nov 2026).
 */
export const superAdminWebhooksService = {
  async overview(): Promise<AdminWebhookOverview> {
    const res = await api.get<ApiResponse<AdminWebhookOverview>>(API.SUPER_ADMIN_WEBHOOKS.OVERVIEW);
    return res.data.data;
  },

  async catalog(): Promise<WebhookCatalog> {
    const res = await api.get<ApiResponse<WebhookCatalog>>(API.SUPER_ADMIN_WEBHOOKS.CATALOG);
    return res.data.data;
  },

  async endpoints(params: {
    page?: number;
    limit?: number;
    q?: string;
    state?: string;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
  }): Promise<AdminPage<AdminWebhookRow>> {
    const res = await api.get<ApiResponse<AdminPage<AdminWebhookRow>>>(
      API.SUPER_ADMIN_WEBHOOKS.ENDPOINTS,
      { params },
    );
    return res.data.data;
  },

  async endpoint(id: string): Promise<AdminWebhookRow> {
    const res = await api.get<ApiResponse<AdminWebhookRow>>(API.SUPER_ADMIN_WEBHOOKS.ENDPOINT(id));
    return res.data.data;
  },

  async deliveries(
    id: string,
    page: number,
    params: {
      limit: number;
      status?: string;
      event?: string;
      sortBy?: string;
      sortOrder?: 'asc' | 'desc';
    },
  ): Promise<PaginatedData<WebhookDelivery>> {
    const res = await api.get<ApiResponse<PaginatedData<WebhookDelivery>>>(
      API.SUPER_ADMIN_WEBHOOKS.DELIVERIES(id),
      { params: { page, ...params } },
    );
    return res.data.data;
  },

  async delivery(id: string, deliveryId: string): Promise<WebhookDeliveryDetail> {
    const res = await api.get<ApiResponse<WebhookDeliveryDetail>>(
      API.SUPER_ADMIN_WEBHOOKS.DELIVERY(id, deliveryId),
    );
    return res.data.data;
  },

  async resend(id: string, deliveryId: string): Promise<{ deliveryId: string }> {
    const res = await api.post<ApiResponse<{ deliveryId: string }>>(
      API.SUPER_ADMIN_WEBHOOKS.RESEND(id, deliveryId),
    );
    return res.data.data;
  },

  async disable(id: string, reason: string): Promise<AdminWebhookRow> {
    const res = await api.post<ApiResponse<AdminWebhookRow>>(API.SUPER_ADMIN_WEBHOOKS.DISABLE(id), {
      reason,
    });
    return res.data.data;
  },

  async enable(id: string): Promise<AdminWebhookRow> {
    const res = await api.post<ApiResponse<AdminWebhookRow>>(API.SUPER_ADMIN_WEBHOOKS.ENABLE(id));
    return res.data.data;
  },

  async apiKeys(params: {
    page?: number;
    limit?: number;
    q?: string;
    state?: string;
  }): Promise<AdminPage<AdminApiKeyRow>> {
    const res = await api.get<ApiResponse<AdminPage<AdminApiKeyRow>>>(
      API.SUPER_ADMIN_WEBHOOKS.API_KEYS,
      { params },
    );
    return res.data.data;
  },

  async revokeKey(id: string): Promise<ApiKey> {
    const res = await api.post<ApiResponse<ApiKey>>(API.SUPER_ADMIN_WEBHOOKS.REVOKE_KEY(id));
    return res.data.data;
  },

  async settings(): Promise<WebhookSettings> {
    const res = await api.get<ApiResponse<WebhookSettings>>(API.SUPER_ADMIN_WEBHOOKS.SETTINGS);
    return res.data.data;
  },

  async saveSettings(patch: Partial<WebhookSettings>): Promise<WebhookSettings> {
    const res = await api.put<ApiResponse<WebhookSettings>>(
      API.SUPER_ADMIN_WEBHOOKS.SETTINGS,
      patch,
    );
    return res.data.data;
  },
};
