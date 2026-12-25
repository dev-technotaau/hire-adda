import api from '@/lib/api';
import { blobFromResponse } from '@/lib/open-document';
import { API } from '@/constants/api';
import type { AnalyticsAsk, AnalyticsAudience, AnalyticsTab } from '@/types/analytics-page';

/** The Analytics pages: one tab at a time, and the page as a file. */
const BASE: Record<AnalyticsAudience, { page: string; file: string }> = {
  candidate: { page: API.CANDIDATES.ANALYTICS, file: API.CANDIDATES.ANALYTICS_EXPORT },
  employer: { page: API.EMPLOYERS.ANALYTICS, file: API.EMPLOYERS.ANALYTICS_EXPORT },
  staff: { page: API.ADMIN.ANALYTICS, file: API.ADMIN.ANALYTICS_EXPORT },
};

const asked = (ask: AnalyticsAsk) =>
  Object.fromEntries(Object.entries(ask).filter(([, v]) => v !== undefined && v !== ''));

/** The name the server gave the file, else a plain one */
function nameFrom(header: unknown, format: 'csv' | 'xlsx'): string {
  const match = typeof header === 'string' ? /filename="([^"]+)"/.exec(header) : null;
  return match?.[1] ?? `hire-adda-analytics.${format}`;
}

export const analyticsPageService = {
  async tab(audience: AnalyticsAudience, ask: AnalyticsAsk): Promise<AnalyticsTab> {
    const res = await api.get<{ data: AnalyticsTab }>(BASE[audience].page, { params: asked(ask) });
    const answer = res.data.data;
    // While a release is on its way the server may still be the one before, with another answer
    if (!Array.isArray(answer?.tabs)) throw new Error('This page is being updated.');
    return answer;
  },

  /** The open tab as CSV, or every tab as an Excel file */
  async file(
    audience: AnalyticsAudience,
    ask: AnalyticsAsk,
    format: 'csv' | 'xlsx',
  ): Promise<{ blob: Blob; name: string }> {
    const res = await api.get(BASE[audience].file, {
      params: { ...asked(ask), format },
      responseType: 'blob',
      // A refusal comes as a file too: blobFromResponse reads its words
      validateStatus: () => true,
      // Every tab is worked out one after the other: more than the usual 30 seconds
      timeout: 3 * 60 * 1000,
    });
    return {
      blob: await blobFromResponse(res, 'The file couldn’t be made. Try again in a moment.'),
      name: nameFrom(res.headers?.['content-disposition'], format),
    };
  },
};
