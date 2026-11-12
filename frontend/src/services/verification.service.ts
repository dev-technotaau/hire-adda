import type { RegistryRecord } from '@/types/company-integrity';
import api from '@/lib/api';
import { API } from '@/constants/api';
import { buildQueryString } from '@/lib/utils';
import { blobFromResponse } from '@/lib/open-document';
import type { ApiResponse, PaginatedResponse } from '@/types/api';
import type {
  VerificationRequest,
  ReviewVerificationRequest,
  EscalateVerificationRequest,
  VerificationStats,
  VerificationFilters,
  VerificationDetail,
  VerificationSummary,
  VerificationDocumentKind,
  EligibleApprover,
  GstManualStatus,
  GstRecheck,
  GstRechecksResponse,
} from '@/types/verification';

/**
 * A company account's identity request: the company's papers, by the form
 * field the API reads each from.
 */
export interface CompanyDocumentFiles {
  companyPan?: File;
  registrationDocument?: File;
  authorisationLetter?: File;
}

function appendCompanyFiles(formData: FormData, files?: CompanyDocumentFiles): void {
  if (files?.companyPan) formData.append('companyPan', files.companyPan);
  if (files?.registrationDocument) {
    formData.append('registrationDocument', files.registrationDocument);
  }
  if (files?.authorisationLetter) formData.append('authorisationLetter', files.authorisationLetter);
}

export const verificationService = {
  async requestVerification(
    type: string,
    data?: Record<string, unknown>,
    document?: File,
    companyFiles?: CompanyDocumentFiles,
  ): Promise<ApiResponse<VerificationRequest>> {
    const formData = new FormData();
    formData.append('type', type);
    if (data) formData.append('data', JSON.stringify(data));
    if (document) formData.append('document', document);
    appendCompanyFiles(formData, companyFiles);
    const res = await api.post(API.VERIFICATIONS.REQUEST, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    const body = res.data;
    return { ...body, data: body.data?.request ?? body.data };
  },

  async getMyVerifications(): Promise<
    ApiResponse<VerificationRequest[]> & { summary?: VerificationSummary }
  > {
    const res = await api.get(API.VERIFICATIONS.MINE);
    const body = res.data;
    return {
      ...body,
      data: body.data?.verifications ?? body.data,
      summary: body.data?.summary,
    };
  },

  /** Answer "changes requested": new details and/or a new document. */
  async resubmitVerification(
    id: string,
    data?: Record<string, unknown>,
    document?: File,
    companyFiles?: CompanyDocumentFiles,
  ): Promise<ApiResponse<VerificationRequest>> {
    const formData = new FormData();
    if (data) formData.append('data', JSON.stringify(data));
    if (document) formData.append('document', document);
    appendCompanyFiles(formData, companyFiles);
    const res = await api.post(API.VERIFICATIONS.RESUBMIT(id), formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    const body = res.data;
    return { ...body, data: body.data?.request ?? body.data };
  },

  /** One request with its history, the account's other requests and the checks (admin). */
  async getVerificationDetail(id: string): Promise<ApiResponse<VerificationDetail>> {
    const res = await api.get(API.VERIFICATIONS.DETAIL(id));
    return res.data;
  },

  /** The attached document itself (the requester's own, or a reviewer's with access). */
  /** The request's own document, or (`kind`) one of a company's papers. */
  async getDocumentBlob(id: string, kind?: VerificationDocumentKind): Promise<Blob> {
    const res = await api.get(API.VERIFICATIONS.DOCUMENT(id), {
      responseType: 'blob',
      validateStatus: () => true,
      ...(kind ? { params: { kind } } : {}),
    });
    return blobFromResponse(res);
  },

  async revokeVerification(id: string, reason: string): Promise<ApiResponse<VerificationRequest>> {
    const res = await api.post(API.VERIFICATIONS.REVOKE(id), { reason });
    const body = res.data;
    return { ...body, data: body.data?.request ?? body.data };
  },

  /** Take a company's verified badge off, however it was granted (admin). */
  async revokeCompanyVerification(
    userId: string,
    reason: string,
  ): Promise<ApiResponse<{ revokedRequestIds: string[]; companyWasVerified: boolean }>> {
    const res = await api.post(API.VERIFICATIONS.REVOKE_COMPANY(userId), { reason });
    return res.data;
  },

  async getPendingVerifications(
    filters: VerificationFilters,
  ): Promise<PaginatedResponse<VerificationRequest>> {
    const qs = buildQueryString(filters as Record<string, string | undefined>);
    const res = await api.get(`${API.VERIFICATIONS.PENDING}${qs}`);
    return res.data;
  },

  async getAllVerifications(
    filters: VerificationFilters,
  ): Promise<PaginatedResponse<VerificationRequest>> {
    const qs = buildQueryString(filters as Record<string, string | undefined>);
    const res = await api.get(`${API.VERIFICATIONS.ALL}${qs}`);
    return res.data;
  },

  /** The GST registry's answer for a request's GSTIN (`force`: ask again). */
  async registryLookup(id: string, force = false): Promise<RegistryRecord> {
    const res = await api.post(API.VERIFICATIONS.REGISTRY(id), { force });
    return res.data.data;
  },

  /** Super admins: verified companies due a GSTIN re-check (stored data only, no lookup). */
  async getGstRechecks(): Promise<GstRechecksResponse> {
    const res = await api.get(API.VERIFICATIONS.GST_RECHECKS);
    return res.data.data;
  },

  /** Super admins: re-check a company's GSTIN with the registry, one paid lookup. */
  async gstRecheckWithRegistry(
    companyId: string,
  ): Promise<{ record: RegistryRecord; recheck: GstRecheck }> {
    const res = await api.post(API.VERIFICATIONS.GST_RECHECK_REGISTRY(companyId), {});
    return res.data.data;
  },

  /** Super admins: record what a check by hand on the GST portal found. */
  async gstRecheckManual(
    companyId: string,
    input: { status: GstManualStatus; note?: string },
  ): Promise<GstRecheck> {
    const res = await api.post(API.VERIFICATIONS.GST_RECHECK_MANUAL(companyId), input);
    return res.data.data.recheck;
  },

  async reviewVerification(
    id: string,
    data: ReviewVerificationRequest,
  ): Promise<ApiResponse<VerificationRequest>> {
    const res = await api.post(API.VERIFICATIONS.REVIEW(id), data);
    const body = res.data;
    return { ...body, data: body.data?.request ?? body.data };
  },

  async escalateVerification(
    id: string,
    data: EscalateVerificationRequest,
  ): Promise<ApiResponse<VerificationRequest>> {
    const res = await api.post(API.VERIFICATIONS.ESCALATE(id), data);
    const body = res.data;
    return { ...body, data: body.data?.request ?? body.data };
  },

  async getVerificationStats(): Promise<ApiResponse<VerificationStats>> {
    const res = await api.get(API.VERIFICATIONS.STATS);
    return res.data;
  },

  async sendEmploymentContact(
    id: string,
    data: {
      contactName: string;
      contactEmail: string;
      companyName: string;
      candidateName: string;
      employmentPeriod: string;
      role: string;
    },
  ): Promise<ApiResponse<{ message: string }>> {
    const res = await api.post(API.VERIFICATIONS.EMPLOYMENT_CONTACT(id), data);
    return res.data;
  },

  async submitEmploymentResponse(
    token: string,
    action: 'confirm' | 'deny',
    comments?: string,
  ): Promise<ApiResponse<{ action: string; status: string }>> {
    const res = await api.post(API.VERIFICATIONS.EMPLOYMENT_RESPONSE(token), { action, comments });
    return res.data;
  },

  async setSlaDeadline(id: string, deadline: string): Promise<ApiResponse<VerificationRequest>> {
    const res = await api.patch(API.VERIFICATIONS.SET_SLA(id), { deadline });
    const body = res.data;
    return { ...body, data: body.data?.request ?? body.data };
  },

  async setApprovalChain(
    id: string,
    chain: Array<{ level: number; approverId: string }>,
  ): Promise<ApiResponse<VerificationRequest>> {
    const res = await api.post(API.VERIFICATIONS.SET_APPROVAL_CHAIN(id), { chain });
    const body = res.data;
    return { ...body, data: body.data?.request ?? body.data };
  },

  /** Admins who can be put in this request's approval chain. */
  async getEligibleApprovers(id: string): Promise<ApiResponse<{ approvers: EligibleApprover[] }>> {
    const res = await api.get(API.VERIFICATIONS.APPROVERS(id));
    return res.data;
  },

  /** Remove the approval chain, so the request is decided directly again. */
  async clearApprovalChain(id: string): Promise<ApiResponse<VerificationRequest>> {
    const res = await api.delete(API.VERIFICATIONS.SET_APPROVAL_CHAIN(id));
    const body = res.data;
    return { ...body, data: body.data?.request ?? body.data };
  },

  async approveAtLevel(
    id: string,
    comments?: string,
    integrity: {
      integrityConfirmed?: boolean;
      mergeUnclaimedIds?: string[];
      registryOverride?: boolean;
      registryOverrideNote?: string;
    } = {},
  ): Promise<ApiResponse<VerificationRequest>> {
    const res = await api.post(API.VERIFICATIONS.APPROVE_LEVEL(id), { comments, ...integrity });
    const body = res.data;
    return { ...body, data: body.data?.request ?? body.data };
  },
};
