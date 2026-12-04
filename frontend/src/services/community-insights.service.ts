import api from '@/lib/api';
import type {
  Insights,
  InsightsMetric,
  InsightsPosts,
  InsightsSplit,
  Period,
  SplitRow,
} from '@/types/community-insights';

/** The community feed's Insights (docs/community-feed/PLAN.md 6.9). */

const BASE = '/super-admin/community/insights';
const data = <T>(p: Promise<{ data: { data: T } }>) => p.then((r) => r.data.data);

export const communityInsights = {
  overview: (period: Period) => data<Insights>(api.get(BASE, { params: period })),
  posts: (period: Period, params: { sort: InsightsMetric; page: number; pageSize: number }) =>
    data<InsightsPosts>(api.get(`${BASE}/posts`, { params: { ...period, ...params } })),
  split: (period: Period, by: InsightsSplit) =>
    data<{ rows: SplitRow[] }>(api.get(`${BASE}/split`, { params: { ...period, by } })),
  exportCsv: (period: Period, what: 'days' | 'posts' | InsightsSplit) =>
    api
      .post<Blob>(`${BASE}/export`, { ...period, what }, { responseType: 'blob', timeout: 120_000 })
      .then((r) => r.data),
};
