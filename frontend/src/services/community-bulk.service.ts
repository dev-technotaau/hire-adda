import api from '@/lib/api';
import type { PostContent } from '@/types/community-admin';
import type {
  Batch,
  BatchAction,
  BatchItemDetail,
  BatchItems,
  BatchList,
  BulkSetup,
  ChatQuery,
  ForAll,
  ItemStatus,
  SourcePreview,
} from '@/types/community-bulk';

/**
 * Bulk Post (backend routes/super-admin-community.routes.ts;
 * docs/community-feed/PLAN.md 6.7). Each change answers with the batch as
 * it is now.
 */

const BASE = '/super-admin/community/batches';
const data = <T>(p: Promise<{ data: { data: T } }>) => p.then((r) => r.data.data);

const chatParams = ({ likely, ...query }: ChatQuery) => ({
  ...query,
  ...(likely ? { likely: 'true' } : {}),
});

export const communityBulk = {
  list: (page: number, pageSize: number) =>
    data<BatchList>(api.get(BASE, { params: { page, pageSize } })),
  setup: () => data<BulkSetup>(api.get(`${BASE}/setup`)),
  /** A new batch, or your last one if it's still empty */
  start: () => data<{ id: string }>(api.post(BASE)),
  get: (id: string, signal?: AbortSignal) => data<Batch>(api.get(`${BASE}/${id}`, { signal })),
  rename: (id: string, name: string) => data<Batch>(api.patch(`${BASE}/${id}`, { name })),

  // ── Adding to it ──
  addFile: (
    id: string,
    file: File,
    opts: { onProgress?: (percent: number) => void; signal?: AbortSignal } = {},
  ) => {
    const form = new FormData();
    form.append('file', file, file.name);
    return data<Batch>(
      api.post(`${BASE}/${id}/files`, form, {
        headers: { 'Content-Type': 'multipart/form-data' },
        signal: opts.signal,
        // It's read straight away, and files can wait their turn on the server
        timeout: 180_000,
        onUploadProgress: (e) => {
          if (e.total) opts.onProgress?.(Math.round((e.loaded / e.total) * 100));
        },
      }),
    );
  },
  addText: (id: string, text: string) =>
    data<Batch>(api.post(`${BASE}/${id}/text`, { text }, { timeout: 60_000 })),
  /** Add pictures, or take some out */
  changePictures: (id: string, change: { add?: string[]; remove?: string[] }) =>
    data<Batch>(api.patch(`${BASE}/${id}/pictures`, change)),
  removeSource: (id: string, sourceId: string) =>
    data<Batch>(api.delete(`${BASE}/${id}/sources/${sourceId}`)),
  source: (id: string, sourceId: string, query: ChatQuery = { page: 1 }, signal?: AbortSignal) =>
    data<SourcePreview>(
      api.get(`${BASE}/${id}/sources/${sourceId}`, { params: chatParams(query), signal }),
    ),
  saveSetup: (id: string, sourceId: string, setup: object, query: ChatQuery = { page: 1 }) =>
    data<SourcePreview>(
      api.put(`${BASE}/${id}/sources/${sourceId}/setup`, { setup }, { params: chatParams(query) }),
    ),

  // ── Checking its posts ──
  read: (id: string) => data<Batch>(api.post(`${BASE}/${id}/read`)),
  back: (id: string) => data<Batch>(api.post(`${BASE}/${id}/back`)),
  items: (
    id: string,
    params: { status?: ItemStatus; page: number; pageSize: number },
    signal?: AbortSignal,
  ) => data<BatchItems>(api.get(`${BASE}/${id}/items`, { params, signal })),
  item: (id: string, itemId: string) =>
    data<BatchItemDetail>(api.get(`${BASE}/${id}/items/${itemId}`)),
  saveItem: (id: string, itemId: string, body: { content: PostContent; updatedAt: string }) =>
    data<BatchItemDetail>(api.put(`${BASE}/${id}/items/${itemId}`, body)),
  /** These, or every one with this status, or every one that can be ticked */
  select: (id: string, body: { selected: boolean; ids?: string[]; status?: ItemStatus }) =>
    data<{ changed: number }>(api.post(`${BASE}/${id}/items/select`, body)),

  // ── Posting them ──
  plan: (id: string, action: BatchAction) =>
    data<{ posts: number; first: string | null; last: string | null }>(
      api.post(`${BASE}/${id}/plan`, { action }),
    ),
  run: (id: string, body: { posts: number; forAll: ForAll; action: BatchAction }) =>
    data<Batch>(api.post(`${BASE}/${id}/run`, body, { timeout: 60_000 })),
  cancel: (id: string) => data<Batch>(api.post(`${BASE}/${id}/cancel`)),
  again: (id: string) => data<Batch>(api.post(`${BASE}/${id}/again`)),
  undo: (id: string) => data<Batch>(api.post(`${BASE}/${id}/undo`)),
  failedRows: (id: string) =>
    api
      .post<Blob>(`${BASE}/${id}/failed-rows`, {}, { responseType: 'blob', timeout: 60_000 })
      .then((r) => r.data),
};

/** A sample file of one type ("xlsx"), as a download */
export const sampleUrl = (type: string): string => `/api/proxy${BASE}/samples/${type}`;
