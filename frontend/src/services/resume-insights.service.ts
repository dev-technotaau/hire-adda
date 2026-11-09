import api from '@/lib/api';
import type {
  CandidateQuery,
  CandidateResumeFile,
  CandidateResumes,
  EventQuery,
  ExportKind,
  InsightsRangeQuery,
  Paged,
  ParseQuery,
  ResumeCandidateRow,
  ResumeEventRow,
  ResumeInsightsSummary,
  ResumeParseRow,
} from '@/types/resume-insights';

/**
 * Resume insights (/api/v1/super-admin/resume-insights) and a candidate's
 * resume files (/api/v1/admin/users/:id/resumes). Files are named here: the
 * proxy doesn't pass the backend's Content-Disposition on.
 */

interface Envelope<T> {
  success?: boolean;
  data: T;
}

const BASE = '/super-admin/resume-insights';

/** Query parameters without the empty ones. */
const params = (q: object) =>
  Object.fromEntries(
    Object.entries(q).filter(([, v]) => v !== undefined && v !== null && v !== ''),
  );

function save(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const today = () => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export const resumeInsightsService = {
  async summary(range: InsightsRangeQuery): Promise<ResumeInsightsSummary> {
    const { data } = await api.get<Envelope<ResumeInsightsSummary>>(`${BASE}/summary`, {
      params: params(range),
    });
    return data.data;
  },

  async events(q: EventQuery): Promise<Paged<ResumeEventRow>> {
    const { data } = await api.get<Envelope<Paged<ResumeEventRow>>>(`${BASE}/events`, {
      params: params(q),
    });
    return data.data;
  },

  async candidates(q: CandidateQuery): Promise<Paged<ResumeCandidateRow>> {
    const { data } = await api.get<Envelope<Paged<ResumeCandidateRow>>>(`${BASE}/candidates`, {
      params: params(q),
    });
    return data.data;
  },

  async parses(q: ParseQuery): Promise<Paged<ResumeParseRow>> {
    const { data } = await api.get<Envelope<Paged<ResumeParseRow>>>(`${BASE}/parses`, {
      params: params(q),
    });
    return data.data;
  },

  async exportFile(
    kind: ExportKind,
    format: 'csv' | 'xlsx',
    q: EventQuery & ParseQuery,
  ): Promise<void> {
    const res = await api.get(`${BASE}/export`, {
      params: params({ ...q, kind, format, page: undefined, limit: undefined }),
      responseType: 'blob',
      timeout: 90_000,
    });
    save(res.data as Blob, `resume-${kind}-${today()}.${format}`);
  },

  // ── A candidate's resume files ──
  async candidateResumes(userId: string): Promise<CandidateResumes> {
    const { data } = await api.get<Envelope<CandidateResumes>>(
      `/admin/users/${encodeURIComponent(userId)}/resumes`,
    );
    return data.data;
  },

  /** Opens the file in a new tab (a Word file as a PDF), or saves it. */
  async openCandidateResume(
    userId: string,
    file: CandidateResumeFile,
    how: 'view' | 'download',
  ): Promise<void> {
    const asPdf = how === 'view' && file.mimeType !== 'application/pdf';
    // Opened before the request, so the browser doesn't treat it as a popup
    const tab = how === 'view' ? window.open('', '_blank') : null;
    try {
      const res = await api.get(
        `/admin/users/${encodeURIComponent(userId)}/resumes/${encodeURIComponent(file.id)}/download`,
        {
          params: { inline: how === 'view' ? 'true' : undefined, as: asPdf ? 'pdf' : undefined },
          responseType: 'blob',
          timeout: 90_000,
        },
      );
      const blob = res.data as Blob;
      if (how === 'view' && tab) {
        const typed = new Blob([blob], { type: 'application/pdf' });
        tab.location.href = URL.createObjectURL(typed);
        return;
      }
      save(blob, file.name);
    } catch (err) {
      tab?.close();
      throw err;
    }
  },

  /**
   * The resume sent with an application (kept as it was when they applied):
   * viewed in a new tab, a Word file converted to a PDF, or downloaded as
   * "{name}.{pdf|docx|doc}". An old .doc can't be shown in a browser, so a
   * view of one downloads it instead ('downloaded'). Logged on the server.
   */
  async openApplicationResume(
    applicationId: string,
    name: string,
    how: 'view' | 'download',
  ): Promise<'viewed' | 'downloaded'> {
    // Opened before the request, so the browser doesn't treat it as a popup
    const tab = how === 'view' ? window.open('', '_blank') : null;
    try {
      const res = await api.get(
        `/admin/applications/${encodeURIComponent(applicationId)}/resume/download`,
        {
          params: how === 'view' ? { inline: 'true', as: 'pdf' } : undefined,
          responseType: 'blob',
          timeout: 90_000,
        },
      );
      const blob = res.data as Blob;
      const type = String(res.headers?.['content-type'] || blob.type || '')
        .split(';')[0]
        .trim()
        .toLowerCase();
      if (how === 'view' && tab && type === 'application/pdf') {
        const typed = new Blob([blob], { type: 'application/pdf' });
        tab.location.href = URL.createObjectURL(typed);
        return 'viewed';
      }
      tab?.close();
      const ext = type.includes('wordprocessingml')
        ? 'docx'
        : type === 'application/msword'
          ? 'doc'
          : 'pdf';
      const safe = name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'resume';
      save(blob, `${safe}.${ext}`);
      return 'downloaded';
    } catch (err) {
      tab?.close();
      throw err;
    }
  },
};

export default resumeInsightsService;
