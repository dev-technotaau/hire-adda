import api from '@/lib/api';
import { buildQueryString } from '@/lib/utils';
import type {
  AuditArchive,
  AuditDashboardData,
  AuditEntryDetail,
  AuditExport,
  AuditHistory,
  AuditIntegrity,
  AuditLegalHold,
  AuditMeta,
  AuditPage,
  AuditPersonActivity,
  AuditQuery,
  AuditSavedView,
  AuditSettings,
  AuditSettingsResponse,
} from '@/types/audit';

/**
 * The audit page's API (backend /api/v1/admin/audit, routes/audit.routes.ts).
 * Each read of the trail is itself audited on the server.
 */

// The backend's audit routes (backend/src/routes/audit.routes.ts)
const BASE = '/admin/audit';

type Params = Record<string, string | number | boolean | string[] | undefined | null>;

const unwrap = <T>(res: { data: { data: T } }): T => res.data.data;

export interface AuditListParams extends AuditQuery {
  page?: number;
  limit?: number;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

export const auditService = {
  meta: async (): Promise<AuditMeta> => unwrap(await api.get(`${BASE}/meta`)),

  entries: async (params: AuditListParams): Promise<AuditPage> =>
    unwrap(await api.get(`${BASE}/entries${buildQueryString(params as Params)}`)),

  entry: async (id: string): Promise<AuditEntryDetail> =>
    unwrap(await api.get(`${BASE}/entries/${encodeURIComponent(id)}`)),

  history: async (
    entityId: string,
    params: AuditListParams & { entity?: string } = {},
  ): Promise<AuditHistory> =>
    unwrap(
      await api.get(
        `${BASE}/history/${encodeURIComponent(entityId)}${buildQueryString(params as Params)}`,
      ),
    ),

  person: async (userId: string, params: AuditListParams = {}): Promise<AuditPersonActivity> =>
    unwrap(
      await api.get(
        `${BASE}/people/${encodeURIComponent(userId)}${buildQueryString(params as Params)}`,
      ),
    ),

  dashboard: async (days: number): Promise<AuditDashboardData> =>
    unwrap(await api.get(`${BASE}/dashboard?days=${days}`)),

  live: async (
    after: { at: string; id: string } | null,
    params: AuditQuery,
  ): Promise<{ items: AuditPage['items']; cursor: { at: string; id: string } | null }> =>
    unwrap(
      await api.get(
        `${BASE}/live${buildQueryString({
          ...(params as Params),
          afterAt: after?.at,
          afterId: after?.id,
        })}`,
      ),
    ),

  verify: async (body: {
    ids?: string[];
    filters?: AuditQuery;
  }): Promise<{ checked: number; counts: Record<string, number>; changed: string[] }> =>
    unwrap(await api.post(`${BASE}/verify`, body)),

  views: async (): Promise<AuditSavedView[]> => unwrap(await api.get(`${BASE}/views`)),
  createView: async (body: { name: string; filters: AuditQuery; shared?: boolean }) =>
    unwrap<AuditSavedView>(await api.post(`${BASE}/views`, body)),
  updateView: async (
    id: string,
    body: Partial<{ name: string; filters: AuditQuery; shared: boolean }>,
  ) => unwrap<AuditSavedView>(await api.patch(`${BASE}/views/${id}`, body)),
  deleteView: async (id: string) => unwrap(await api.delete(`${BASE}/views/${id}`)),

  exports: async (): Promise<AuditExport[]> => unwrap(await api.get(`${BASE}/exports`)),
  createExport: async (body: { format: 'csv' | 'json'; filters: AuditQuery }) =>
    unwrap<AuditExport>(await api.post(`${BASE}/exports`, body)),
  /** A finished export: a short-lived link to the file, or the file itself. */
  downloadExport: async (id: string): Promise<void> => {
    const res = await api.get(`${BASE}/exports/${id}/download`, { responseType: 'blob' });
    const blob = res.data as Blob;
    if (blob.type.includes('application/json') && blob.size < 4096) {
      const text = await blob.text();
      try {
        const parsed = JSON.parse(text) as { data?: { url?: string } };
        if (parsed.data?.url) {
          window.location.href = parsed.data.url;
          return;
        }
      } catch {
        // A small JSON export itself: saved below
      }
    }
    const disposition = String(res.headers['content-disposition'] ?? '');
    const name = /filename="([^"]+)"/.exec(disposition)?.[1] ?? `hire-adda-audit-${id}.csv`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  },

  retention: async () =>
    unwrap<{ retentionMonths: AuditSettings['retentionMonths']; hotMonths: number }>(
      await api.get(`${BASE}/retention`),
    ),
  updateRetention: async (body: {
    retentionMonths: AuditSettings['retentionMonths'];
    hotMonths: number;
  }) => unwrap(await api.put(`${BASE}/retention`, body)),
  holds: async (): Promise<AuditLegalHold[]> => unwrap(await api.get(`${BASE}/holds`)),
  createHold: async (body: {
    name: string;
    reason: string;
    entity?: string | null;
    entityId?: string | null;
    actorId?: string | null;
    from?: string | null;
    to?: string | null;
  }) => unwrap<AuditLegalHold>(await api.post(`${BASE}/holds`, body)),
  releaseHold: async (id: string) => unwrap(await api.post(`${BASE}/holds/${id}/release`)),
  archives: async (): Promise<{ configured: boolean; items: AuditArchive[] }> =>
    unwrap(await api.get(`${BASE}/archives`)),
  restoreArchive: async (id: string): Promise<{ restored: number; alreadyThere: number }> =>
    unwrap(await api.post(`${BASE}/archives/${id}/restore`)),

  integrity: async (): Promise<AuditIntegrity> => unwrap(await api.get(`${BASE}/integrity`)),
  runIntegrity: async () => unwrap(await api.post(`${BASE}/integrity/run`)),

  settings: async (): Promise<AuditSettingsResponse> => unwrap(await api.get(`${BASE}/settings`)),
  updateSettings: async (body: AuditSettings) => unwrap(await api.put(`${BASE}/settings`, body)),
  test: async (target: 'alert' | 'stream') =>
    unwrap<Record<string, unknown>>(await api.post(`${BASE}/settings/test`, { target })),
};

/**
 * A staff table downloaded as a file in the browser (DataTable's export):
 * the rows never pass the server, so the page says so, for the audit trail
 * (DATA_EXPORTED). Only on the staff consoles; never blocks the download.
 */
export function reportTableExport(args: { table: string; rows: number; columns: string[] }): void {
  if (typeof window === 'undefined') return;
  const path = window.location.pathname;
  if (!path.startsWith('/admin') && !path.startsWith('/super-admin')) return;
  void api
    .post(`${BASE}/client-export`, {
      table: args.table.slice(0, 100),
      rows: args.rows,
      columns: args.columns.slice(0, 100).map((c) => String(c).slice(0, 100)),
      filters: Object.fromEntries(new URLSearchParams(window.location.search)),
      format: 'csv',
    })
    .catch(() => undefined);
}
