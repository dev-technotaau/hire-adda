import api from '@/lib/api';
import { API } from '@/constants/api';
import type {
  BlockType,
  CaseDetail,
  CaseGroup,
  CaseGroupPage,
  CaseKind,
  CaseRow,
  CaseSource,
  CaseStatus,
  EmployerIntegrityStatus,
  IdentityBlock,
  IdentityCheckResult,
  IncomingJoinRequest,
  IntegrityOverview,
  IntegritySettings,
  MyJoinRequest,
  OwnerAlert,
  Paged,
  RegistryRecord,
  ReportReason,
  Severity,
  SweepResult,
  TeamRoleName,
  UnclaimedMatchRow,
} from '@/types/company-integrity';

/**
 * Company integrity: the duplicate check registration runs, reports from a
 * company's page, an employer's identity status, requests to join a team,
 * "is this you?" alerts for verified companies, and the reviewers' console.
 */

interface Envelope<T> {
  success: boolean;
  data: T;
}

export const companyIdentityService = {
  /** Is this company already on Hire Adda? (registration, before the account exists) */
  async check(body: {
    companyName: string;
    email?: string;
    website?: string;
  }): Promise<IdentityCheckResult> {
    const { data } = await api.post<Envelope<IdentityCheckResult>>(
      API.COMPANY_IDENTITY.CHECK,
      body,
    );
    return data.data;
  },

  async report(
    body: {
      companyId: string;
      reason: ReportReason;
      message?: string;
      email?: string;
      name?: string;
    },
    turnstileToken?: string,
  ): Promise<{ reference: string }> {
    const { data } = await api.post<Envelope<{ reference: string }>>(
      API.COMPANY_IDENTITY.REPORTS,
      body,
      { headers: turnstileToken ? { 'cf-turnstile-response': turnstileToken } : {} },
    );
    return data.data;
  },

  async me(): Promise<EmployerIntegrityStatus> {
    const { data } = await api.get<Envelope<EmployerIntegrityStatus>>(API.COMPANY_IDENTITY.ME);
    return data.data;
  },

  async requestToJoin(companyId: string, message?: string, title?: string): Promise<MyJoinRequest> {
    const { data } = await api.post<Envelope<MyJoinRequest>>(API.COMPANY_IDENTITY.JOIN_REQUESTS, {
      companyId,
      message: message || undefined,
      title: title || undefined,
    });
    return data.data;
  },

  async myJoinRequests(): Promise<MyJoinRequest[]> {
    const { data } = await api.get<Envelope<MyJoinRequest[]>>(
      API.COMPANY_IDENTITY.JOIN_REQUESTS_MINE,
    );
    return data.data;
  },

  async cancelJoinRequest(id: string): Promise<void> {
    await api.post(API.COMPANY_IDENTITY.JOIN_REQUEST_CANCEL(id));
  },

  async incomingJoinRequests(): Promise<IncomingJoinRequest[]> {
    const { data } = await api.get<Envelope<IncomingJoinRequest[]>>(
      API.COMPANY_IDENTITY.JOIN_REQUESTS_INCOMING,
    );
    return data.data;
  },

  async decideJoinRequest(
    id: string,
    body: { decision: 'APPROVE' | 'DECLINE'; role?: Exclude<TeamRoleName, 'OWNER'>; note?: string },
  ): Promise<{ status: string }> {
    const { data } = await api.post<Envelope<{ status: string }>>(
      API.COMPANY_IDENTITY.JOIN_REQUEST_DECISION(id),
      body,
    );
    return data.data;
  },

  async confirmUnclaimedMatch(id: string): Promise<void> {
    await api.post(API.COMPANY_IDENTITY.UNCLAIMED_MATCH_CONFIRM(id));
  },

  async alerts(): Promise<OwnerAlert[]> {
    const { data } = await api.get<Envelope<OwnerAlert[]>>(API.COMPANY_IDENTITY.ALERTS);
    return data.data;
  },

  async respondToAlert(
    id: string,
    response: 'NOT_US' | 'KNOWN',
    message?: string,
  ): Promise<{ restricted: boolean }> {
    const { data } = await api.post<Envelope<{ restricted: boolean }>>(
      API.COMPANY_IDENTITY.ALERT_RESPOND(id),
      { response, message: message || undefined },
    );
    return data.data;
  },
};

const SA = API.SUPER_ADMIN_COMPANY_INTEGRITY;
const csv = (v?: string[]) => (v?.length ? v.join(',') : undefined);

/** A case on its own: what a server from before the groups sends, for the minutes a rollout takes */
const groupOfOne = (c: CaseRow): CaseGroup => ({
  id: c.id,
  main: c.matched ?? c.subject,
  companies: c.matched ? 2 : 1,
  total: 1,
  cases: [c],
});

export const superAdminIntegrityService = {
  async overview(): Promise<IntegrityOverview> {
    const { data } = await api.get<Envelope<IntegrityOverview>>(SA.OVERVIEW);
    return data.data;
  },

  /** The cases, one row a group of companies. */
  async caseGroups(params: {
    status?: CaseStatus[];
    severity?: Severity[];
    kind?: CaseKind[];
    source?: CaseSource[];
    q?: string;
    companyId?: string;
    sort?: 'newest' | 'oldest' | 'severity';
    /** A column sorted from the table header */
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
    page?: number;
    limit?: number;
  }): Promise<CaseGroupPage> {
    const { data } = await api.get<Envelope<CaseGroupPage | Paged<CaseRow>>>(SA.CASES, {
      params: {
        ...params,
        grouped: 1,
        status: csv(params.status),
        severity: csv(params.severity),
        kind: csv(params.kind),
        source: csv(params.source),
        q: params.q || undefined,
      },
    });
    const page = data.data;
    return {
      cases: page.total,
      partial: false,
      ...page,
      items: (page.items as Array<CaseGroup | CaseRow>).map((r) =>
        'cases' in r ? r : groupOfOne(r),
      ),
    };
  },

  async detail(id: string): Promise<CaseDetail> {
    const { data } = await api.get<Envelope<CaseDetail>>(SA.CASE(id));
    return data.data;
  },

  async createCase(body: {
    subjectCompanyId: string;
    matchedCompanyId?: string;
    kind: CaseKind;
    severity: Severity;
    note: string;
  }): Promise<{ id: string; created: boolean }> {
    const { data } = await api.post<Envelope<{ id: string; created: boolean }>>(SA.CASES, body);
    return data.data;
  },

  /** One case action: decision, notes, severity, hold, clear-hold, restrict, lift, suspend-owner, merge, block. */
  async act<R = unknown>(
    id: string,
    action: string,
    body: Record<string, unknown> = {},
  ): Promise<R> {
    const { data } = await api.post<Envelope<R>>(SA.CASE_ACTION(id, action), body);
    return data.data;
  },

  async blocklist(params: {
    type?: BlockType;
    q?: string;
    /** A column sorted from the table header */
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
    page?: number;
    limit?: number;
  }): Promise<Paged<IdentityBlock>> {
    const { data } = await api.get<Envelope<Paged<IdentityBlock>>>(SA.BLOCKLIST, {
      params: { ...params, q: params.q || undefined, type: params.type || undefined },
    });
    return data.data;
  },

  async addBlock(body: {
    type: BlockType;
    value: string;
    action: 'BLOCK' | 'REVIEW';
    reason: string;
    expiresAt?: string;
  }): Promise<IdentityBlock> {
    const { data } = await api.post<Envelope<IdentityBlock>>(SA.BLOCKLIST, body);
    return data.data;
  },

  async removeBlock(id: string): Promise<void> {
    await api.delete(SA.BLOCK(id));
  },

  async matches(params: {
    status?: Array<'OPEN' | 'MERGED' | 'DISMISSED'>;
    /** A column sorted from the table header */
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
    page?: number;
    limit?: number;
  }): Promise<Paged<UnclaimedMatchRow>> {
    const { data } = await api.get<Envelope<Paged<UnclaimedMatchRow>>>(SA.MATCHES, {
      params: { ...params, status: csv(params.status) },
    });
    return data.data;
  },

  async decideMatch(
    id: string,
    body: { decision: 'merge' | 'dismiss'; attachJobs: boolean; note?: string },
  ): Promise<unknown> {
    const { data } = await api.post<Envelope<unknown>>(SA.MATCH_DECISION(id), body);
    return data.data;
  },

  async settings(): Promise<IntegritySettings> {
    const { data } = await api.get<Envelope<IntegritySettings>>(SA.SETTINGS);
    return data.data;
  },

  async updateSettings(patch: Partial<IntegritySettings>): Promise<IntegritySettings> {
    const { data } = await api.put<Envelope<IntegritySettings>>(SA.SETTINGS, patch);
    return data.data;
  },

  async registry(gstin: string, force = false): Promise<RegistryRecord> {
    const { data } = await api.post<Envelope<RegistryRecord>>(SA.REGISTRY, { gstin, force });
    return data.data;
  },

  async runSweep(): Promise<SweepResult> {
    const { data } = await api.post<Envelope<SweepResult>>(SA.SWEEP);
    return data.data;
  },
};
