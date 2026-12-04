import api from '@/lib/api';

/**
 * Insight cards on the super-admin dashboard and analytics page
 * (GET /super-admin/insights/*). The Revenue snapshot card reads the billing
 * financial dashboard instead (superAdminBillingService.dashboard).
 */

export type NeedsAttentionKey =
  | 'supportTickets'
  | 'refundRequests'
  | 'quoteRequests'
  | 'assistedHiring'
  | 'reviews'
  | 'reviewReports'
  | 'communityReports'
  | 'communitySchedule'
  | 'disputes'
  | 'fraudFlags'
  | 'failedWebhooks';

export interface NeedsAttentionItem {
  key: NeedsAttentionKey;
  label: string;
  count: number;
}

export interface UnmatchedSearch {
  query: string;
  location: string | null;
  /** Different people who searched it. */
  people: number;
}

export interface ResumeParseUsageSummary {
  monthStart: string;
  resetsAt: string;
  succeeded: number;
  failed: number;
  running: number;
  candidates: number;
  atLimit: { free: number; premium: number };
}

interface Envelope<T> {
  status: string;
  data: T;
}

export const superAdminInsightsService = {
  /** The queues waiting on an admin; only those the caller can open. */
  async needsAttention(): Promise<NeedsAttentionItem[]> {
    const { data } = await api.get<Envelope<{ items: NeedsAttentionItem[] }>>(
      '/super-admin/insights/needs-attention',
    );
    return data.data.items;
  },

  /** Keyword job searches from the last 7 days that matched no open jobs. */
  async unmatchedSearches(): Promise<{ days: number; items: UnmatchedSearch[] }> {
    const { data } = await api.get<Envelope<{ days: number; items: UnmatchedSearch[] }>>(
      '/super-admin/insights/unmatched-searches',
    );
    return data.data;
  },

  /** This month's AI resume-parse usage. */
  async resumeParseUsage(): Promise<ResumeParseUsageSummary> {
    const { data } = await api.get<Envelope<ResumeParseUsageSummary>>(
      '/super-admin/insights/resume-parse-usage',
    );
    return data.data;
  },
};
