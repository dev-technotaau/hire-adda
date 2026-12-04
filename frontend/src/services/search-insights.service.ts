import api from '@/lib/api';
import type {
  EngineInsights,
  PlaceInsights,
  SearchInsightsLists,
  SearchInsightsQuery,
  SearchInsightsSummary,
  SearchPatterns,
  SearchRelevanceInsights,
} from '@/types/search-insights';

/** Search insights (/api/v1/super-admin/search-insights): aggregates only. */

interface Envelope<T> {
  success?: boolean;
  data: T;
}

const BASE = '/super-admin/search-insights';

/** Query parameters without the empty ones. */
const params = (q: object) =>
  Object.fromEntries(
    Object.entries(q).filter(([, v]) => v !== undefined && v !== null && v !== ''),
  );

export const searchInsightsService = {
  async summary(q: SearchInsightsQuery): Promise<SearchInsightsSummary> {
    const { data } = await api.get<Envelope<SearchInsightsSummary>>(`${BASE}/summary`, {
      params: params(q),
    });
    return data.data;
  },

  async lists(q: SearchInsightsQuery): Promise<SearchInsightsLists> {
    const { data } = await api.get<Envelope<SearchInsightsLists>>(`${BASE}/lists`, {
      params: params(q),
    });
    return data.data;
  },

  /** When, how and with what people search, against the period before */
  async patterns(q: SearchInsightsQuery): Promise<SearchPatterns> {
    const { data } = await api.get<Envelope<SearchPatterns>>(`${BASE}/patterns`, {
      params: params(q),
    });
    return data.data;
  },

  /** How well the place search reads places: precision, unplaced addresses, box entries */
  async places(q: SearchInsightsQuery): Promise<PlaceInsights> {
    const { data } = await api.get<Envelope<PlaceInsights>>(`${BASE}/places`, {
      params: params(q),
    });
    return data.data;
  },

  async engine(): Promise<EngineInsights> {
    const { data } = await api.get<Envelope<EngineInsights>>(`${BASE}/engine`);
    return data.data;
  },

  /** The answers to "How relevant do you find these jobs?" */
  async relevance(q: SearchInsightsQuery): Promise<SearchRelevanceInsights> {
    const { data } = await api.get<Envelope<SearchRelevanceInsights>>(`${BASE}/relevance`, {
      params: params(q),
    });
    return data.data;
  },
};
