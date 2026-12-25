import api from '@/lib/api';
import type {
  AlertAction,
  AttentionList,
  CampaignLinkInput,
  CampaignLinksReport,
  EntryPointsReport,
  GeoReport,
  HeatmapReport,
  JourneysReport,
  LandingDetail,
  LandingReport,
  PageDetail,
  PagesReport,
  PeriodReport,
  ProblemsReport,
  SessionList,
  SessionTimeline,
  TrafficReport,
  VisitsQuery,
} from '@/types/visits';

/**
 * The visitor analytics (/api/v1/super-admin/conversions/visits, 16 Nov 2026):
 * traffic, pages, landing pages, journeys, entry points, geography,
 * heatmaps, problems, single visits, what needs attention, campaign links.
 */

interface Envelope<T> {
  success?: boolean;
  data: T;
}

const BASE = '/super-admin/conversions/visits';

/** Query parameters without the empty ones */
const params = (q: object) =>
  Object.fromEntries(
    Object.entries(q).filter(([, v]) => v !== undefined && v !== null && v !== ''),
  );

async function read<T>(path: string, q: VisitsQuery = {}): Promise<T> {
  const { data } = await api.get<Envelope<T>>(`${BASE}${path}`, { params: params(q) });
  return data.data;
}

export const visitsService = {
  period: (q: VisitsQuery) => read<PeriodReport>('/period', q),
  traffic: (q: VisitsQuery) => read<TrafficReport>('/traffic', q),
  pages: (q: VisitsQuery) => read<PagesReport>('/pages', q),
  page: (q: VisitsQuery) => read<PageDetail>('/page', q),
  landing: (q: VisitsQuery) => read<LandingReport>('/landing', q),
  landingPage: (q: VisitsQuery) => read<LandingDetail>('/landing-page', q),
  journeys: (q: VisitsQuery) => read<JourneysReport>('/journeys', q),
  entryPoints: (q: VisitsQuery) => read<EntryPointsReport>('/entry-points', q),
  geo: (q: VisitsQuery) => read<GeoReport>('/geo', q),
  heatmap: (q: VisitsQuery) => read<HeatmapReport>('/heatmap', q),
  problems: (q: VisitsQuery) => read<ProblemsReport>('/problems', q),
  sessions: (q: VisitsQuery) => read<SessionList>('/sessions', q),
  session: (id: string) => read<SessionTimeline>(`/sessions/${encodeURIComponent(id)}`),
  attention: (status?: string) =>
    read<AttentionList>('/attention', status ? ({ status } as VisitsQuery) : {}),

  async checkNow(): Promise<AttentionList & { raised: number; resolved: number }> {
    const { data } = await api.post<Envelope<AttentionList & { raised: number; resolved: number }>>(
      `${BASE}/attention/check`,
    );
    return data.data;
  },

  async actOnAlert(id: string, action: AlertAction, days?: number): Promise<AttentionList> {
    const { data } = await api.post<Envelope<AttentionList>>(
      `${BASE}/attention/${encodeURIComponent(id)}`,
      { action, ...(days ? { days } : {}) },
    );
    return data.data;
  },

  campaignLinks: (q: VisitsQuery) => read<CampaignLinksReport>('/campaign-links', q),

  async createLink(input: CampaignLinkInput): Promise<{ id: string }> {
    const { data } = await api.post<Envelope<{ id: string }>>(`${BASE}/campaign-links`, input);
    return data.data;
  },

  async updateLink(
    id: string,
    input: Partial<CampaignLinkInput> & { archived?: boolean },
  ): Promise<{ id: string }> {
    const { data } = await api.patch<Envelope<{ id: string }>>(
      `${BASE}/campaign-links/${encodeURIComponent(id)}`,
      input,
    );
    return data.data;
  },

  async deleteLink(id: string): Promise<{ id: string }> {
    const { data } = await api.delete<Envelope<{ id: string }>>(
      `${BASE}/campaign-links/${encodeURIComponent(id)}`,
    );
    return data.data;
  },
};
