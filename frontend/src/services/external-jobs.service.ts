import api from '@/lib/api';
import { API } from '@/constants/api';

/**
 * The public side of the external jobs engine (/api/v1/external-jobs/*):
 * "Report this job", the /bot opt-out form and its confirmation, the
 * employer's notice page, a candidate's "applied elsewhere" list, and an
 * employer's ATS connections (external-jobs-free-routes-scope.md §3.3, §3.7,
 * §3.9, §3.11).
 */

interface Envelope<T> {
  success?: boolean;
  data: T;
}

export type JobReportReason =
  | 'CLOSED'
  | 'BROKEN_LINK'
  | 'SCAM'
  | 'FEE_REQUESTED'
  | 'DUPLICATE'
  | 'WRONG_DETAILS'
  | 'RIGHTS_HOLDER'
  | 'OTHER';

export interface NoticeSummary {
  company: string;
  source: string;
  careersUrl: string | null;
  indiaJobs: number;
  liveJobs: number;
  listingStarts: string | null;
  status: 'opted_out' | 'consented' | 'notice_period' | 'listed';
}

export type ExternalApplyStatus = 'CLICKED' | 'APPLIED' | 'NOT_APPLIED';

export interface ExternalApplication {
  id: string;
  jobPostId: string;
  status: ExternalApplyStatus;
  firstClickAt: string;
  markedAt: string | null;
  jobPost: {
    id: string;
    slug: string | null;
    title: string;
    status: string;
    location: string;
    closedAt: string | null;
    company: { companyName: string; logo: string | null; slug: string | null } | null;
    source: { displayName: string } | null;
  };
}

export interface PendingApplyPrompt {
  id: string;
  jobPostId: string;
  firstClickAt: string;
  jobPost: {
    id: string;
    slug: string | null;
    title: string;
    company: { companyName: string } | null;
  };
}

export interface AtsConnectOption {
  ats: string;
  label: string;
  /** A board name, a feed URL, or a board name plus the employer's API key */
  /** feed+oauth: a feed read with OAuth client credentials (iCIMS) */
  input: 'board' | 'feed' | 'board+key' | 'feed+oauth';
  hint: string;
  keyLabel: string | null;
}

export interface AtsConnection {
  id: string;
  /**
   * A connected board or feed, or a request that waits: the board isn't shown
   * to be the company's yet (checking its website, or our team reviews it)
   */
  type: 'board' | 'feed' | 'request';
  ats: string;
  value: string;
  /** syncing | disconnected | awaiting review | checking | declined | … */
  status: string;
  /** A request: why it waits, or why it was declined */
  note?: string | null;
  connectedAt: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
  liveJobs: number;
}

/** What connecting did: synced at once, or waiting (the website check or a review). */
export interface AtsConnectResult {
  id: string;
  type: 'board' | 'feed' | 'request';
  status: 'syncing' | 'checking' | 'awaiting review';
}

export const externalJobsService = {
  /** Report a job (guests prove they're human with a Turnstile token). */
  async report(
    jobId: string,
    body: { reason: JobReportReason; note?: string; reporterEmail?: string },
    turnstileToken?: string,
  ): Promise<{ id: string; hidden: boolean }> {
    const { data } = await api.post<Envelope<{ id: string; hidden: boolean }>>(
      API.EXTERNAL_JOBS.REPORT(jobId),
      body,
      {
        headers: turnstileToken ? { 'cf-turnstile-response': turnstileToken } : undefined,
      },
    );
    return data.data;
  },

  /** The /bot form: an employer asks us to stop listing its jobs (confirmed by email). */
  async botOptOut(
    body: {
      requesterName?: string;
      requesterEmail: string;
      companyName: string;
      website?: string;
      message?: string;
      kind?: 'OPT_OUT' | 'TAKEDOWN';
    },
    turnstileToken?: string,
  ): Promise<{ message: string }> {
    const { data } = await api.post<Envelope<{ message: string }>>(
      API.EXTERNAL_JOBS.BOT_OPT_OUT,
      body,
      {
        headers: turnstileToken ? { 'cf-turnstile-response': turnstileToken } : undefined,
      },
    );
    return data.data;
  },

  async confirmOptOut(token: string): Promise<{ status: string; boards: number }> {
    const { data } = await api.post<Envelope<{ status: string; boards: number }>>(
      API.EXTERNAL_JOBS.BOT_OPT_OUT_CONFIRM,
      { token },
    );
    return data.data;
  },

  async notice(token: string): Promise<NoticeSummary> {
    const { data } = await api.get<Envelope<NoticeSummary>>(API.EXTERNAL_JOBS.NOTICE(token));
    return data.data;
  },

  async noticeChoice(
    token: string,
    body: { choice: 'opt-out' | 'consent'; name?: string; reason?: string },
  ): Promise<{ status: 'opted_out' | 'consented' }> {
    const { data } = await api.post<Envelope<{ status: 'opted_out' | 'consented' }>>(
      API.EXTERNAL_JOBS.NOTICE(token),
      body,
    );
    return data.data;
  },

  async applications(
    params: { status?: ExternalApplyStatus; limit?: number; cursor?: string } = {},
  ): Promise<{ items: ExternalApplication[]; nextCursor: string | null }> {
    const { data } = await api.get<
      Envelope<{ items: ExternalApplication[]; nextCursor: string | null }>
    >(API.EXTERNAL_JOBS.APPLICATIONS, { params });
    return data.data;
  },

  async pendingPrompts(): Promise<PendingApplyPrompt[]> {
    const { data } = await api.get<Envelope<PendingApplyPrompt[]>>(
      API.EXTERNAL_JOBS.APPLICATIONS_PENDING,
    );
    return data.data ?? [];
  },

  /** The candidate's answer to "Did you apply on the employer's site?" */
  async markApplication(jobId: string, status: 'APPLIED' | 'NOT_APPLIED'): Promise<void> {
    await api.post(API.EXTERNAL_JOBS.APPLICATION(jobId), { status });
  },

  // ── An employer's ATS connections (§3.3 "Connect your ATS") ──
  async atsOptions(): Promise<AtsConnectOption[]> {
    const { data } = await api.get<Envelope<AtsConnectOption[]>>(
      API.EXTERNAL_JOBS.ATS_CONNECTION_OPTIONS,
    );
    return data.data ?? [];
  },
  async atsConnections(): Promise<AtsConnection[]> {
    const { data } = await api.get<Envelope<AtsConnection[]>>(API.EXTERNAL_JOBS.ATS_CONNECTIONS);
    return data.data ?? [];
  },
  async connectAts(body: {
    ats: string;
    value: string;
    apiKey?: string;
    /** OAuth 2.0 client credentials for a feed+oauth option (iCIMS) */
    tokenUrl?: string;
    clientId?: string;
    clientSecret?: string;
    confirm: true;
  }): Promise<AtsConnectResult> {
    const { data } = await api.post<Envelope<AtsConnectResult>>(
      API.EXTERNAL_JOBS.ATS_CONNECTIONS,
      body,
    );
    return data.data;
  },
  /** Disconnect a board or feed, or withdraw a request (`withdrawn`). */
  async disconnectAts(
    id: string,
  ): Promise<{ disconnected: boolean; closed: number; withdrawn?: boolean }> {
    const { data } = await api.delete<
      Envelope<{ disconnected: boolean; closed: number; withdrawn?: boolean }>
    >(API.EXTERNAL_JOBS.ATS_CONNECTION(id));
    return data.data;
  },
};
