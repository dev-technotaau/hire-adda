import api from '@/lib/api';
import type {
  BulkRequest,
  BulkResult,
  EntryListQuery,
  ImportResult,
  RebuildStatus,
  SuggestionEntryDetail,
  SuggestionEntryList,
  SuggestionEntryRow,
  SuggestionGroupDetail,
  SuggestionGroupFamily,
  SuggestionHistoryRow,
  SuggestionOwnerKind,
  SuggestionUseList,
  SuggestionsOverview,
} from '@/types/suggestions-admin';

/**
 * The suggestion lists' admin API (/api/v1/super-admin/suggestions): every
 * list behind a typed field, review, merges, edits, the contextual lists and
 * rebuilds. Backend: services/suggestions/admin.ts.
 */

interface Envelope<T> {
  data: T;
}

const BASE = '/super-admin/suggestions';
const entry = (id: string) => `${BASE}/entries/${encodeURIComponent(id)}`;

/** Query parameters without the empty ones. */
const params = (q: object) =>
  Object.fromEntries(
    Object.entries(q).filter(([, v]) => v !== undefined && v !== null && v !== ''),
  );

export const suggestionsAdminService = {
  async overview(): Promise<SuggestionsOverview> {
    const { data } = await api.get<Envelope<SuggestionsOverview>>(`${BASE}/overview`);
    return data.data;
  },

  async entries(q: EntryListQuery): Promise<SuggestionEntryList> {
    const { data } = await api.get<Envelope<SuggestionEntryList>>(`${BASE}/entries`, {
      params: params(q),
    });
    return data.data;
  },

  async entry(id: string): Promise<SuggestionEntryDetail> {
    const { data } = await api.get<Envelope<SuggestionEntryDetail>>(entry(id));
    return data.data;
  },

  async uses(
    id: string,
    q: { kind?: SuggestionOwnerKind; page: number; pageSize: number },
  ): Promise<SuggestionUseList> {
    const { data } = await api.get<Envelope<SuggestionUseList>>(`${entry(id)}/uses`, {
      params: params(q),
    });
    return data.data;
  },

  async history(id: string): Promise<SuggestionHistoryRow[]> {
    const { data } = await api.get<Envelope<SuggestionHistoryRow[]>>(`${entry(id)}/history`);
    return data.data;
  },

  async create(input: {
    list: string;
    text: string;
    region?: string | null;
    parent?: string | null;
    pinned?: boolean;
  }): Promise<SuggestionEntryRow> {
    const { data } = await api.post<Envelope<SuggestionEntryRow>>(`${BASE}/entries`, input);
    return data.data;
  },

  async importMany(input: { list: string; texts: string[] }): Promise<ImportResult> {
    const { data } = await api.post<Envelope<ImportResult>>(`${BASE}/entries/import`, input);
    return data.data;
  },

  async update(
    id: string,
    input: {
      text?: string;
      region?: string | null;
      parent?: string | null;
      pinned?: boolean;
      note?: string | null;
      updateRecords?: boolean;
    },
  ): Promise<{ entry: SuggestionEntryRow; rewrite: { queued: boolean } | null }> {
    const { data } = await api.patch<
      Envelope<{ entry: SuggestionEntryRow; rewrite: { queued: boolean } | null }>
    >(entry(id), input);
    return data.data;
  },

  async review(
    id: string,
    action: 'approve' | 'reject' | 'review',
    note?: string | null,
  ): Promise<SuggestionEntryRow> {
    const { data } = await api.post<Envelope<SuggestionEntryRow>>(
      `${entry(id)}/${action}`,
      note !== undefined ? { note } : {},
    );
    return data.data;
  },

  async merge(
    id: string,
    targetId: string,
    updateRecords?: boolean,
  ): Promise<{ merged: number; skipped: number; rewrite: { queued: boolean } | null }> {
    const { data } = await api.post<
      Envelope<{ merged: number; skipped: number; rewrite: { queued: boolean } | null }>
    >(`${entry(id)}/merge`, { targetId, updateRecords });
    return data.data;
  },

  async unmerge(id: string): Promise<SuggestionEntryRow> {
    const { data } = await api.post<Envelope<SuggestionEntryRow>>(`${entry(id)}/unmerge`, {});
    return data.data;
  },

  async pin(id: string, pinned: boolean): Promise<void> {
    await api.post(`${entry(id)}/${pinned ? 'pin' : 'unpin'}`, {});
  },

  async remove(id: string): Promise<void> {
    await api.delete(entry(id));
  },

  async bulk(input: BulkRequest): Promise<BulkResult> {
    const { data } = await api.post<Envelope<BulkResult>>(`${BASE}/entries/bulk`, {
      ...input,
      ...(input.filter ? { filter: params(input.filter) } : {}),
    });
    return data.data;
  },

  async groups(): Promise<SuggestionGroupFamily[]> {
    const { data } = await api.get<Envelope<SuggestionGroupFamily[]>>(`${BASE}/groups`);
    return data.data;
  },

  async group(key: string): Promise<SuggestionGroupDetail> {
    const { data } = await api.get<Envelope<SuggestionGroupDetail>>(
      `${BASE}/groups/${encodeURIComponent(key)}`,
    );
    return data.data;
  },

  async setGroup(
    key: string,
    items: Array<{ entryId: string } | { text: string }>,
  ): Promise<SuggestionGroupDetail> {
    const { data } = await api.put<Envelope<SuggestionGroupDetail>>(
      `${BASE}/groups/${encodeURIComponent(key)}`,
      { items },
    );
    return data.data;
  },

  async rebuildStatus(): Promise<RebuildStatus> {
    const { data } = await api.get<Envelope<RebuildStatus>>(`${BASE}/rebuild`);
    return data.data;
  },

  async rebuild(): Promise<{ queued: boolean }> {
    const { data } = await api.post<Envelope<{ queued: boolean }>>(`${BASE}/rebuild`, {});
    return data.data;
  },
};
