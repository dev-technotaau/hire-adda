import axios from 'axios';
import api from '@/lib/api';
import { blobFromResponse } from '@/lib/open-document';
import { API } from '@/constants/api';
import { toBffError } from '@/services/auth.service';
import type { User } from '@/types/auth';
import type { RegistryRecord } from '@/types/company-integrity';
import type {
  ClaimContext,
  ClaimDecision,
  ClaimDetail,
  ClaimInfoRequest,
  ClaimList,
  ClaimOnboardingContext,
  ClaimStatus,
  ClaimSubject,
  StartOnboardingResult,
  SubmitClaimResult,
} from '@/types/company-claim';

/**
 * Company claims: the claimant's calls (signed out) and the reviewers'
 * console. Forms carry their Turnstile token in the `cf-turnstile-response`
 * header (multipart bodies can't carry it as JSON). The last step of the
 * account set-up goes through the BFF (/api/auth/company-claim/verify), which
 * sets the session cookies.
 */

interface Envelope<T> {
  success: boolean;
  data: T;
  message?: string;
}

const turnstile = (token?: string) =>
  token ? { 'cf-turnstile-response': token } : ({} as Record<string, string>);

export const companyClaimService = {
  async context(slug: string): Promise<ClaimContext> {
    const { data } = await api.get<Envelope<ClaimContext>>(API.COMPANY_CLAIMS.CONTEXT(slug));
    return data.data;
  },

  async submit(form: FormData, turnstileToken?: string): Promise<SubmitClaimResult> {
    const { data } = await api.post<Envelope<SubmitClaimResult>>(API.COMPANY_CLAIMS.SUBMIT, form, {
      headers: { 'Content-Type': 'multipart/form-data', ...turnstile(turnstileToken) },
      // Documents can take a while on a slow connection.
      timeout: 120_000,
    });
    return data.data;
  },

  async infoRequest(token: string): Promise<ClaimInfoRequest> {
    const { data } = await api.get<Envelope<ClaimInfoRequest>>(API.COMPANY_CLAIMS.INFO(token));
    return data.data;
  },

  async submitInfo(
    token: string,
    form: FormData,
    turnstileToken?: string,
  ): Promise<{ reference: string }> {
    const { data } = await api.post<Envelope<{ reference: string }>>(
      API.COMPANY_CLAIMS.INFO(token),
      form,
      {
        headers: { 'Content-Type': 'multipart/form-data', ...turnstile(turnstileToken) },
        timeout: 120_000,
      },
    );
    return data.data;
  },

  async onboarding(token: string): Promise<ClaimOnboardingContext> {
    const { data } = await api.get<Envelope<ClaimOnboardingContext>>(
      API.COMPANY_CLAIMS.ONBOARDING(token),
    );
    return data.data;
  },

  async startOnboarding(
    token: string,
    body: {
      firstName: string;
      lastName: string;
      email: string;
      mobileNumber?: string;
      password: string;
      acceptTerms: boolean;
    },
    turnstileToken?: string,
  ): Promise<StartOnboardingResult> {
    const { data } = await api.post<Envelope<StartOnboardingResult>>(
      API.COMPANY_CLAIMS.ONBOARDING_START(token),
      body,
      { headers: turnstile(turnstileToken) },
    );
    return data.data;
  },

  async resendOtp(token: string): Promise<{ resendCooldown: number }> {
    const { data } = await api.post<Envelope<{ resendCooldown: number }>>(
      API.COMPANY_CLAIMS.ONBOARDING_RESEND(token),
    );
    return data.data;
  },

  /** The code: the company is handed over and the BFF signs the claimant in. */
  async verify(token: string, otp: string): Promise<{ user: User }> {
    try {
      const res = await axios.post<Envelope<{ user: User }>>(
        '/api/auth/company-claim/verify',
        { token, otp },
        { withCredentials: true },
      );
      return res.data.data;
    } catch (err) {
      toBffError(err);
    }
  },
};

export const superAdminCompanyClaimsService = {
  async list(params: {
    status?: ClaimStatus[];
    subject?: ClaimSubject;
    q?: string;
    sort?: 'oldest' | 'newest';
    /** A column sorted from the table header; wins over `sort` */
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
    page?: number;
    limit?: number;
  }): Promise<ClaimList> {
    const { data } = await api.get<Envelope<ClaimList>>(API.SUPER_ADMIN_COMPANY_CLAIMS.LIST, {
      params: {
        ...params,
        status: params.status?.length ? params.status.join(',') : undefined,
        q: params.q || undefined,
      },
    });
    return data.data;
  },

  async detail(id: string): Promise<ClaimDetail> {
    const { data } = await api.get<Envelope<ClaimDetail>>(
      API.SUPER_ADMIN_COMPANY_CLAIMS.DETAIL(id),
    );
    return data.data;
  },

  /**
   * One claim document, sent by the API itself. It used to be a 5-minute
   * signed storage link, which carries the file's key — and the bucket is
   * also served publicly, so that key was a permanent address.
   */
  async documentBlob(id: string, documentId: string): Promise<Blob> {
    const res = await api.get(API.SUPER_ADMIN_COMPANY_CLAIMS.DOCUMENT(id, documentId), {
      responseType: 'blob',
      validateStatus: () => true,
    });
    return blobFromResponse(res);
  },

  async decide(id: string, body: ClaimDecision): Promise<{ status: ClaimStatus }> {
    const { data } = await api.post<Envelope<{ status: ClaimStatus }>>(
      API.SUPER_ADMIN_COMPANY_CLAIMS.DECISION(id),
      body,
    );
    return data.data;
  },

  async note(id: string, note: string): Promise<{ ok: boolean }> {
    const { data } = await api.post<Envelope<{ ok: boolean }>>(
      API.SUPER_ADMIN_COMPANY_CLAIMS.NOTES(id),
      { note },
    );
    return data.data;
  },

  /** The GST registry's answer for the claim's GSTIN (`force`: ask again). */
  async registry(id: string, force = false): Promise<RegistryRecord> {
    const { data } = await api.post<Envelope<RegistryRecord>>(
      API.SUPER_ADMIN_COMPANY_CLAIMS.REGISTRY(id),
      { force },
    );
    return data.data;
  },

  async resendLink(id: string): Promise<{ link: 'info' | 'onboarding'; expiresAt: string }> {
    const { data } = await api.post<Envelope<{ link: 'info' | 'onboarding'; expiresAt: string }>>(
      API.SUPER_ADMIN_COMPANY_CLAIMS.RESEND_LINK(id),
    );
    return data.data;
  },
};
