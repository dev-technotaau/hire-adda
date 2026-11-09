import api from '@/lib/api';
import type { ApiError } from '@/types/api';
import type {
  CandidateFilters,
  CandidateSort,
  CvBundleRequest,
  DeskOptions,
  DeskPage,
  ExportRequest,
} from '@/types/candidate-data';

/**
 * The candidate data desk (/api/v1/super-admin/candidate-data): search,
 * data files and CV bundles. Downloads are named here: the proxy doesn't pass
 * the backend's Content-Disposition on.
 */

interface Envelope<T> {
  success?: boolean;
  data: T;
}

const BASE = '/super-admin/candidate-data';
/** A big export or a bundle of CVs takes a while (the ingress allows a minute) */
const DOWNLOAD_TIMEOUT_MS = 90_000;

/** The filters as query parameters: lists comma-separated, nothing empty. */
export function filtersToParams(f: CandidateFilters): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(f)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) {
      if (value.length) out[key] = value.join(',');
    } else {
      out[key] = String(value);
    }
  }
  return out;
}

/** Without the filters left empty (so the audit entry lists only what was used). */
export function compactFilters(f: CandidateFilters): CandidateFilters {
  return Object.fromEntries(
    Object.entries(f).filter(
      ([, v]) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length),
    ),
  ) as CandidateFilters;
}

const today = () => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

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

/**
 * A download's error, in words. The error body of a file request arrives as
 * a blob the API client can't read, so the status says what went wrong.
 */
export function downloadError(err: unknown): string {
  const e = err as Partial<ApiError> | undefined;
  switch (e?.statusCode) {
    case 403:
      return 'You don’t have permission for this export (private details need their own permission).';
    case 409:
      return 'Your last CV bundle is still being made. Try again when it has downloaded.';
    case 429:
      return 'Too many exports in an hour. Please wait a little and try again.';
    case 400:
      return 'The export settings weren’t accepted. Check the fields and the number of candidates.';
    case 408:
    case 504:
      return 'The export took too long. Try fewer candidates or fewer CVs at a time.';
    default:
      return e?.message && e.message !== 'An unexpected error occurred'
        ? e.message
        : 'The export failed. Please try again.';
  }
}

export const candidateDataService = {
  async options(): Promise<DeskOptions> {
    const { data } = await api.get<Envelope<DeskOptions>>(`${BASE}/options`);
    return data.data;
  },

  async search(
    filters: CandidateFilters,
    sort: CandidateSort,
    page: number,
    limit: number,
  ): Promise<DeskPage> {
    const { data } = await api.get<Envelope<DeskPage>>(BASE, {
      params: { ...filtersToParams(filters), sort, page, limit },
    });
    return data.data;
  },

  async exportFile(req: ExportRequest): Promise<void> {
    const res = await api.post(
      `${BASE}/export`,
      { ...req, filters: compactFilters(req.filters) },
      { responseType: 'blob', timeout: DOWNLOAD_TIMEOUT_MS },
    );
    save(res.data as Blob, `hire-adda-candidates-${today()}.${req.format}`);
  },

  async cvBundle(req: CvBundleRequest): Promise<void> {
    const res = await api.post(
      `${BASE}/cvs`,
      { ...req, filters: compactFilters(req.filters) },
      { responseType: 'blob', timeout: DOWNLOAD_TIMEOUT_MS },
    );
    save(res.data as Blob, `hire-adda-cvs-${today()}.zip`);
  },
};

export default candidateDataService;
