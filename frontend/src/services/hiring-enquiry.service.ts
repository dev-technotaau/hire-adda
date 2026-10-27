import api from '@/lib/api';
import { API } from '@/constants/api';
import { buildQueryString } from '@/lib/utils';
import { payloadForm } from '@/services/ticket.service';
import type { ApiResponse, PaginatedResponse } from '@/types/api';
import type {
  CreateHiringEnquiryRequest,
  HiringEnquiry,
  HiringEnquiryDetail,
  HiringEnquiryFilters,
  HiringEnquiryStats,
  HiringEnquiryStatus,
  MyHiringEnquiry,
} from '@/types/hiring-enquiry';

/** Employers asking Hire Adda to help them hire (kept apart from support tickets). */
export const hiringEnquiryService = {
  async create(
    data: CreateHiringEnquiryRequest,
  ): Promise<ApiResponse<{ id: string | null; enquiryNumber: string | null }>> {
    const res = await api.post(API.HIRING_ENQUIRIES.CREATE, data);
    return res.data;
  },

  /** A signed-in employer's own enquiries. */
  async mine(): Promise<ApiResponse<MyHiringEnquiry[]>> {
    const res = await api.get(API.HIRING_ENQUIRIES.MINE);
    return res.data;
  },

  async list(filters: HiringEnquiryFilters): Promise<PaginatedResponse<HiringEnquiry>> {
    const qs = buildQueryString(filters as Record<string, string | undefined>);
    const res = await api.get(`${API.HIRING_ENQUIRIES.LIST}${qs}`);
    return res.data;
  },

  async stats(): Promise<ApiResponse<HiringEnquiryStats>> {
    const res = await api.get(API.HIRING_ENQUIRIES.STATS);
    return res.data;
  },

  /** Admins who can own an enquiry. */
  async team(): Promise<
    ApiResponse<
      Array<{ id: string; firstName: string | null; lastName: string | null; email: string }>
    >
  > {
    const res = await api.get(API.HIRING_ENQUIRIES.TEAM);
    return res.data;
  },

  async get(id: string): Promise<ApiResponse<HiringEnquiryDetail>> {
    const res = await api.get(API.HIRING_ENQUIRIES.DETAIL(id));
    return res.data;
  },

  async setStatus(
    id: string,
    status: HiringEnquiryStatus,
    lostReason?: string,
  ): Promise<ApiResponse<HiringEnquiryDetail>> {
    const res = await api.patch(API.HIRING_ENQUIRIES.STATUS(id), { status, lostReason });
    return res.data;
  },

  async assign(id: string, assignedToId: string | null): Promise<ApiResponse<HiringEnquiryDetail>> {
    const res = await api.patch(API.HIRING_ENQUIRIES.ASSIGN(id), { assignedToId });
    return res.data;
  },

  async setFollowUp(
    id: string,
    followUpAt: string | null,
    note?: string,
  ): Promise<ApiResponse<HiringEnquiryDetail>> {
    const res = await api.patch(API.HIRING_ENQUIRIES.FOLLOW_UP(id), { followUpAt, note });
    return res.data;
  },

  async addNote(
    id: string,
    kind: 'NOTE' | 'CALL',
    body: string,
  ): Promise<ApiResponse<HiringEnquiryDetail>> {
    const res = await api.post(API.HIRING_ENQUIRIES.NOTES(id), { kind, body });
    return res.data;
  },

  /** The email is rich text, so it travels as one JSON field in a multipart form. */
  async sendEmail(
    id: string,
    subject: string,
    body: string,
  ): Promise<ApiResponse<HiringEnquiryDetail>> {
    const res = await api.post(API.HIRING_ENQUIRIES.EMAIL(id), payloadForm({ subject, body }), {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return res.data;
  },

  async updateDetails(
    id: string,
    patch: Partial<
      Pick<
        HiringEnquiry,
        | 'companyName'
        | 'companyWebsite'
        | 'companySize'
        | 'industry'
        | 'hiringFor'
        | 'positions'
        | 'timeline'
        | 'budgetRange'
        | 'designation'
        | 'estimatedValue'
      >
    >,
  ): Promise<ApiResponse<HiringEnquiryDetail>> {
    const res = await api.patch(API.HIRING_ENQUIRIES.DETAILS(id), patch);
    return res.data;
  },

  async linkAccount(id: string, userId: string | null): Promise<ApiResponse<HiringEnquiryDetail>> {
    const res = await api.patch(API.HIRING_ENQUIRIES.LINK(id), { userId });
    return res.data;
  },
};
