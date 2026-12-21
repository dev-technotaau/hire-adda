import api from '@/lib/api';
import { API } from '@/constants/api';
import type { ApiResponse } from '@/types/api';

/** A finished candidate or CV export, as its page shows it */
export interface ExportFileInfo {
  fileName: string;
  /** A spreadsheet of candidates, or a ZIP of their CVs */
  kind: 'candidates' | 'resumes';
  size: number | null;
  createdAt: string | null;
  /** Until when it can be downloaded */
  availableUntil: string | null;
  expired: boolean;
}

/**
 * Exports asked for from the candidate lists (docs/r2-storage/PLAN.md, R-D6):
 * the email links the export's page, and the file is downloaded through the
 * API, for the person who asked for it only.
 */
export const exportFilesService = {
  async get(id: string): Promise<ApiResponse<ExportFileInfo>> {
    return (await api.get(API.EMPLOYERS.EXPORT(id))).data;
  },

  /**
   * The file as a same-origin address (through the website's proxy), for a
   * plain link: the browser downloads it itself, however long it takes (a
   * ZIP of CVs can be large; the API client gives up after 30 seconds).
   */
  fileUrl(id: string): string {
    return `/api/proxy${API.EMPLOYERS.EXPORT_FILE(id)}`;
  },
};
