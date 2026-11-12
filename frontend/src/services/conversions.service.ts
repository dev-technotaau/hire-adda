import api from '@/lib/api';
import type {
  ActivationReport,
  AttributionReport,
  ConversionsOverview,
  ConversionsQuery,
  EventsReport,
  FormReport,
  FunnelReport,
  FunnelSummary,
  TagHealthReport,
  TrackingPlan,
  TrackingSettings,
  TrackingSettingsView,
} from '@/types/conversions';

/** Conversions & tracking (/api/v1/super-admin/conversions): aggregates and tag settings. */

interface Envelope<T> {
  success?: boolean;
  data: T;
}

const BASE = '/super-admin/conversions';

/** Query parameters without the empty ones. */
const params = (q: object) =>
  Object.fromEntries(
    Object.entries(q).filter(([, v]) => v !== undefined && v !== null && v !== ''),
  );

async function read<T>(path: string, q: ConversionsQuery = {}): Promise<T> {
  const { data } = await api.get<Envelope<T>>(`${BASE}${path}`, { params: params(q) });
  return data.data;
}

export const conversionsService = {
  overview: (q: ConversionsQuery) => read<ConversionsOverview>('/overview', q),
  funnels: (q: ConversionsQuery) => read<FunnelSummary[]>('/funnels', q),
  funnel: (id: string, q: ConversionsQuery) =>
    read<FunnelReport>(`/funnels/${encodeURIComponent(id)}`, q),
  forms: (q: ConversionsQuery) => read<FormReport[]>('/forms', q),
  events: (q: ConversionsQuery) => read<EventsReport>('/events', q),
  attribution: (q: ConversionsQuery) => read<AttributionReport>('/attribution', q),
  tagHealth: (q: ConversionsQuery) => read<TagHealthReport>('/tag-health', q),
  activation: (q: ConversionsQuery) => read<ActivationReport>('/activation', q),
  plan: () => read<TrackingPlan>('/plan'),
  settings: () => read<TrackingSettingsView>('/settings'),

  async saveSettings(
    settings: TrackingSettings,
    metaAccessToken?: string,
  ): Promise<TrackingSettingsView> {
    const { data } = await api.put<Envelope<TrackingSettingsView>>(`${BASE}/settings`, {
      settings,
      ...(metaAccessToken !== undefined ? { metaAccessToken } : {}),
    });
    return data.data;
  },
};
