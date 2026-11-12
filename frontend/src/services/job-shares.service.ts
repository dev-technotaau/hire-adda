import api from '@/lib/api';
import type {
  JobShareDetail,
  JobShareList,
  JobShareListQuery,
  JobShareSummaryForJob,
  JobSharesLists,
  JobSharesQuery,
  JobSharesSummary,
} from '@/types/job-shares';

/** Job shares (/api/v1/super-admin/job-shares): every shared job link and what followed. */

interface Envelope<T> {
  success?: boolean;
  data: T;
}

const BASE = '/super-admin/job-shares';

/** Query parameters without the empty ones (and without "ALL"). */
const params = (q: object) =>
  Object.fromEntries(
    Object.entries(q).filter(([, v]) => v !== undefined && v !== null && v !== '' && v !== 'ALL'),
  );

export const jobSharesService = {
  async summary(q: JobSharesQuery): Promise<JobSharesSummary> {
    const { data } = await api.get<Envelope<JobSharesSummary>>(`${BASE}/summary`, {
      params: params(q),
    });
    return data.data;
  },

  async lists(q: JobSharesQuery): Promise<JobSharesLists> {
    const { data } = await api.get<Envelope<JobSharesLists>>(`${BASE}/lists`, {
      params: params(q),
    });
    return data.data;
  },

  async shares(q: JobShareListQuery): Promise<JobShareList> {
    const { data } = await api.get<Envelope<JobShareList>>(`${BASE}/shares`, {
      params: params(q),
    });
    return data.data;
  },

  async share(id: string): Promise<JobShareDetail> {
    const { data } = await api.get<Envelope<JobShareDetail>>(
      `${BASE}/shares/${encodeURIComponent(id)}`,
    );
    return data.data;
  },

  async forJob(jobId: string): Promise<JobShareSummaryForJob> {
    const { data } = await api.get<Envelope<JobShareSummaryForJob>>(
      `${BASE}/jobs/${encodeURIComponent(jobId)}`,
    );
    return data.data;
  },
};
