import api from '@/lib/api';
import type { CommunityPost } from '@/lib/community/types';
import type {
  BlockedDetail,
  BulkAction,
  BulkResult,
  CommunitySettings,
  EditorSetup,
  LinkPreview,
  ListFilters,
  ListOptions,
  MediaView,
  PlannedTime,
  PostChecks,
  PostContent,
  PostEvent,
  PostStatus,
  PostVersion,
  PublisherContent,
  Removable,
  Removal,
  RemovalRequest,
  ReportFilters,
  ReportOutcome,
  SavedPublisher,
  SavedState,
  ScheduledPost,
  SchedulePlan,
  SettingsPage,
  ShareKit,
  StaffList,
  StaffPost,
  StaffReports,
  StaffRow,
  StorageSummary,
} from '@/types/community-admin';

/**
 * The community feed in the panel (backend
 * routes/super-admin-community.routes.ts; docs/community-feed/PLAN.md 6).
 */

const BASE = '/super-admin/community';
const data = <T>(p: Promise<{ data: { data: T } }>) => p.then((r) => r.data.data);

/** How many posts one bulk request changes (backend bulk.ts) */
export const BULK_CHUNK = 25;

interface Save {
  content: PostContent;
  version: number;
  pendingAt?: string | null;
}

interface Send {
  content?: PostContent;
  version?: number;
  overrideReason?: string;
}

interface Sent {
  post: StaffRow | null;
  state: SavedState;
}

const act = (id: string, action: string, body: object = {}) =>
  data<{ post: StaffRow | null }>(api.post(`${BASE}/posts/${id}/${action}`, body));

export const communityAdmin = {
  // ── Lists ──
  list: (params: ListFilters & { page: number; pageSize: number }, signal?: AbortSignal) =>
    data<StaffList>(api.get(`${BASE}/posts`, { params, signal })),
  ids: (params: ListFilters) =>
    data<{ ids: string[]; total: number; max: number }>(api.get(`${BASE}/posts/ids`, { params })),
  options: (status: PostStatus) =>
    data<ListOptions>(api.get(`${BASE}/posts/options`, { params: { status } })),
  exportCsv: (body: { filters: ListFilters; ids: string[] | null; contacts: boolean }) =>
    api
      .post<Blob>(`${BASE}/posts/export`, body, { responseType: 'blob', timeout: 120_000 })
      .then((r) => r.data),
  calendar: (from: string, to: string) =>
    data<{ posts: ScheduledPost[]; more: boolean }>(
      api.get(`${BASE}/schedule`, { params: { from, to } }),
    ),
  plan: (ids: string[], plan: SchedulePlan) =>
    data<{ times: PlannedTime[] }>(api.post(`${BASE}/schedule/plan`, { ids, plan })),
  bulk: (body: { action: BulkAction } & Record<string, unknown>) =>
    data<{ results: BulkResult[] }>(api.post(`${BASE}/posts/bulk`, body, { timeout: 120_000 })),

  // ── Writing ──
  editor: () =>
    data<{ setup: EditorSetup; publishers: SavedPublisher[] }>(api.get(`${BASE}/editor`)),
  create: (id: string, content: PostContent) =>
    data<SavedState>(api.post(`${BASE}/posts`, { id, content })),
  post: (id: string) => data<StaffPost>(api.get(`${BASE}/posts/${id}`)),
  autosave: (id: string, body: Save) =>
    data<SavedState>(api.put(`${BASE}/posts/${id}/autosave`, body)),
  saveDraft: (id: string, body: Save) =>
    data<SavedState>(api.put(`${BASE}/posts/${id}/draft`, body)),
  update: (id: string, body: Save & { overrideReason?: string }) =>
    data<SavedState>(api.put(`${BASE}/posts/${id}`, body)),
  discardEdits: (id: string) => data<StaffPost>(api.delete(`${BASE}/posts/${id}/edits`)),
  copy: (id: string, newId: string) =>
    data<SavedState>(api.post(`${BASE}/posts/${id}/copy`, { newId }, { timeout: 120_000 })),
  preview: (content: PostContent, postId: string | null, signal?: AbortSignal) =>
    data<CommunityPost>(api.post(`${BASE}/posts/preview`, { content, postId }, { signal })),
  check: (content: PostContent, postId: string | null, at?: string | null, signal?: AbortSignal) =>
    data<PostChecks>(
      api.post(`${BASE}/posts/check`, { content, postId, at: at ?? null }, { signal }),
    ),

  // ── Publishing and scheduling ──
  publish: (id: string, body: Send = {}) =>
    data<Sent & { pinFull: boolean }>(api.post(`${BASE}/posts/${id}/publish`, body)),
  schedule: (id: string, body: Send & { at: string }) =>
    data<Sent>(api.post(`${BASE}/posts/${id}/schedule`, body)),
  reschedule: (id: string, at: string) => act(id, 'reschedule', { at }),
  unschedule: (id: string) => act(id, 'unschedule'),

  // ── Everything else a post's buttons do ──
  archive: (id: string) => act(id, 'archive'),
  unarchive: (id: string) => act(id, 'unarchive'),
  close: (id: string) => act(id, 'close'),
  reopen: (id: string, endsOn: string | null) => act(id, 'reopen', { endsOn }),
  pin: (id: string) => act(id, 'pin'),
  unpin: (id: string) => act(id, 'unpin'),
  moveToTop: (id: string) => act(id, 'top'),
  trash: (id: string) => act(id, 'trash'),
  restore: (id: string) => act(id, 'restore'),
  setPublisher: (id: string, publisher: PublisherContent | null) =>
    act(id, 'publisher', { publisher }),
  setLabels: (id: string, add: string[], remove: string[]) => act(id, 'labels', { add, remove }),
  endPoll: (id: string, ended: boolean) => act(id, 'poll', { ended }),
  /** Its pictures are drawn the first time, which takes a few seconds */
  shareKit: (id: string) =>
    data<ShareKit>(api.get(`${BASE}/posts/${id}/share-kit`, { timeout: 60_000 })),
  remove: (id: string) => data<{ deleted: true }>(api.delete(`${BASE}/posts/${id}`)),

  // ── History ──
  history: (id: string) =>
    data<{ events: PostEvent[]; versions: PostVersion[] }>(api.get(`${BASE}/posts/${id}/history`)),
  version: (id: string, number: number) =>
    data<{ version: PostVersion; post: CommunityPost; different: string[] }>(
      api.get(`${BASE}/posts/${id}/versions/${number}`),
    ),
  restoreVersion: (id: string, number: number, version: number) =>
    data<StaffPost>(api.post(`${BASE}/posts/${id}/versions/${number}/restore`, { version })),

  // ── Reports and removing details ──
  reports: (params: ReportFilters & { page: number; pageSize: number }, signal?: AbortSignal) =>
    data<StaffReports>(api.get(`${BASE}/reports`, { params, signal })),
  handleReport: (id: string, body: { outcome: ReportOutcome; note: string; all: boolean }) =>
    data<{ handled: number }>(api.post(`${BASE}/reports/${id}/handle`, body)),
  removable: (postId: string) => data<Removable>(api.get(`${BASE}/posts/${postId}/removal`)),
  removeDetails: (postId: string, body: RemovalRequest) =>
    data<Removal>(api.post(`${BASE}/posts/${postId}/removal`, body, { timeout: 60_000 })),
  blocked: (page: number, pageSize: number) =>
    data<{ rows: BlockedDetail[]; total: number; page: number; pageSize: number }>(
      api.get(`${BASE}/blocked`, { params: { page, pageSize } }),
    ),
  unblock: (id: string, reason: string) =>
    data<{ unblocked: true }>(api.post(`${BASE}/blocked/${id}/unblock`, { reason })),

  // ── Publishers, settings and storage ──
  publishers: () => data<{ publishers: SavedPublisher[] }>(api.get(`${BASE}/publishers`)),
  savePublisher: (body: PublisherContent, id?: string) =>
    data<SavedPublisher>(
      id ? api.put(`${BASE}/publishers/${id}`, body) : api.post(`${BASE}/publishers`, body),
    ),
  deletePublisher: (id: string) => data<{ deleted: true }>(api.delete(`${BASE}/publishers/${id}`)),
  settings: () => data<SettingsPage>(api.get(`${BASE}/settings`)),
  saveSettings: (settings: CommunitySettings, lastSeen: string | null) =>
    data<SettingsPage>(api.put(`${BASE}/settings`, { settings, lastSeen })),
  storage: () => data<StorageSummary>(api.get(`${BASE}/storage`)),

  // ── Uploads ──
  media: (ids: string[]) =>
    data<{ media: MediaView[] }>(api.get(`${BASE}/media`, { params: { ids: ids.join(',') } })),
  /** A pasted message as a filled requirement. What it doesn't say is empty. */
  smartFill: (text: string) =>
    data<{ content: PostContent }>(api.post(`${BASE}/smart-fill`, { text })),
  linkPreview: (url: string) =>
    // Slow sites can take most of a minute (community/link-preview.ts)
    data<LinkPreview>(api.post(`${BASE}/link-preview`, { url }, { timeout: 60_000 })),
};

/** A photo, to crop or turn: from this site, which browsers need before a page can draw it */
export const photoFileUrl = (id: string): string => `/api/proxy${BASE}/media/${id}/file`;

/** One of a post's share pictures, as a download */
export const sharePictureUrl = (id: string, shape: 'wide' | 'square'): string =>
  `/api/proxy${BASE}/posts/${id}/share-pictures/${shape}`;

interface Progress {
  /** 0 to 100 */
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}

/** Upload a photo or GIF (or, as `PICTURE`, a cover, logo or link picture). */
export async function uploadPhoto(
  file: Blob,
  name: string,
  opts: Progress & { as?: 'IMAGE' | 'PICTURE' } = {},
): Promise<MediaView> {
  const form = new FormData();
  form.append('as', opts.as ?? 'IMAGE');
  form.append('photo', file, name);
  return data<MediaView>(
    api.post(`${BASE}/media/photo`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      signal: opts.signal,
      // Photos can wait their turn on the server
      timeout: 120_000,
      onUploadProgress: (e) => {
        if (e.total) opts.onProgress?.(Math.round((e.loaded / e.total) * 100));
      },
    }),
  );
}

export interface Measured {
  width?: number | null;
  height?: number | null;
  durationMs?: number | null;
}

/**
 * Upload a video, audio clip or file straight to storage, then have it
 * checked. The answer is still "processing": `waitForMedia` says when it's
 * ready.
 */
export async function uploadDirect(
  file: Blob,
  name: string,
  kind: 'VIDEO' | 'AUDIO' | 'FILE',
  opts: Progress & { measured?: Measured } = {},
): Promise<MediaView> {
  const { id, url, contentType } = await data<{ id: string; url: string; contentType: string }>(
    api.post(
      `${BASE}/media/uploads`,
      { kind, fileName: name, size: file.size },
      { signal: opts.signal },
    ),
  );
  await putToStorage(file, url, contentType, opts);
  return data<MediaView>(
    api.post(`${BASE}/media/${id}/complete`, opts.measured ?? {}, { signal: opts.signal }),
  );
}

/** Only XHR can show how much of an upload has been sent. */
function putToStorage(
  file: Blob,
  url: string,
  contentType: string,
  { onProgress, signal }: Progress,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Cancelled', 'AbortError'));
    const failed = () =>
      reject(new Error('The upload stopped. Check your connection, then try again.'));
    const xhr = new XMLHttpRequest();
    const cancel = () => xhr.abort();
    xhr.open('PUT', url);
    // The address is signed for exactly this type
    xhr.setRequestHeader('Content-Type', contentType);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : failed());
    xhr.onerror = failed;
    xhr.ontimeout = failed;
    xhr.onabort = () => reject(new DOMException('Cancelled', 'AbortError'));
    xhr.onloadend = () => signal?.removeEventListener('abort', cancel);
    // A minute, and another for every 4 MB: enough for a slow phone connection
    xhr.timeout = 60_000 + Math.ceil(file.size / (4 * 1024 * 1024)) * 60_000;
    signal?.addEventListener('abort', cancel, { once: true });
    xhr.send(file);
    return undefined;
  });
}

/** Wait until an upload has been checked (or refused). */
export async function waitForMedia(id: string, signal?: AbortSignal): Promise<MediaView> {
  const started = Date.now();
  for (let wait = 1_000; ; wait = Math.min(5_000, wait + 500)) {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(resolve, wait);
      signal?.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          reject(new DOMException('Cancelled', 'AbortError'));
        },
        { once: true },
      );
    });
    try {
      const [media] = (await communityAdmin.media([id])).media;
      if (!media) throw new Error('This upload isn’t there any more. Add the file again.');
      if (media.status !== 'PROCESSING') return media;
    } catch (err) {
      // A connection that drops for a moment: the check carries on without it
      const status = (err as { statusCode?: number }).statusCode;
      if (status !== 0 && status !== 408 && !(status && status >= 500)) throw err;
    }
    if (Date.now() - started > 10 * 60_000) {
      throw new Error('This is taking longer than usual. It will be ready when you come back.');
    }
  }
}
