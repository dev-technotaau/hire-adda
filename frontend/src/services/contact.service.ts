import api from '@/lib/api';
import { API } from '@/constants/api';
import { buildQueryString } from '@/lib/utils';
import type { ApiResponse } from '@/types/api';
import type { TicketStatus } from '@/types/ticket';

export interface ContactMessage {
  id: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  isRead: boolean;
  repliedAt: string | null;
  ticketId: string | null;
  ticket: { id: string; ticketNumber: string; status: TicketStatus } | null;
  createdAt: string;
}

export const contactService = {
  /**
   * POST /contact (the site's own forms use the help desk form instead). It
   * opens a guest ticket, so it needs a Turnstile token in production.
   */
  async submitMessage(
    data: {
      name: string;
      email: string;
      subject: string;
      message: string;
    },
    turnstileToken?: string,
  ): Promise<ApiResponse<{ id: string | null; ticketNumber: string | null }>> {
    const res = await api.post(API.CONTACT.SUBMIT, {
      ...data,
      ...(turnstileToken ? { 'cf-turnstile-response': turnstileToken } : {}),
    });
    return res.data;
  },

  /** Submissions to POST /contact (support.contact.view). */
  async listMessages(filters: {
    page?: number;
    limit?: number;
    isRead?: 'true' | 'false';
    search?: string;
  }): Promise<
    ApiResponse<{
      items: ContactMessage[];
      total: number;
      page: number;
      limit: number;
      totalPages: number;
      hasMore: boolean;
    }>
  > {
    const qs = buildQueryString(filters as Record<string, string | undefined>);
    const res = await api.get(`${API.CONTACT.LIST}${qs}`);
    return res.data;
  },

  async markRead(id: string): Promise<ApiResponse<ContactMessage>> {
    const res = await api.patch(API.CONTACT.READ(id));
    return res.data;
  },

  async deleteMessage(id: string): Promise<ApiResponse<null>> {
    const res = await api.delete(API.CONTACT.DELETE(id));
    return res.data;
  },
};
