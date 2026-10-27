import type { ApiError } from '@/types/api';

/**
 * Private documents (verification evidence, company claim documents) are
 * sent by the API itself, never as a storage link: the storage bucket is
 * also served publicly, and a signed link carries the file's key. These
 * helpers fetch such a file and show it in a new tab.
 */

/**
 * The file from a `responseType: 'blob'` request made with
 * `validateStatus: () => true`. An error arrives as a Blob too, so its
 * message is read here rather than by the client's JSON error handling.
 */
export async function blobFromResponse(
  res: { status: number; data: unknown },
  fallbackMessage = "The document couldn't be opened",
): Promise<Blob> {
  if (res.status >= 200 && res.status < 300) return res.data as Blob;
  let message = fallbackMessage;
  try {
    const body = JSON.parse(await (res.data as Blob).text());
    message = body?.error?.message || body?.message || message;
  } catch {
    /* not JSON */
  }
  const error: ApiError = { status: 'error', message, statusCode: res.status };
  throw error;
}

/**
 * Open a fetched file in a new tab. The tab is opened first, because a
 * popup opened after an await is blocked, and pointed at the file once it
 * has arrived.
 */
export async function openDocumentInNewTab(load: () => Promise<Blob>): Promise<void> {
  const tab = window.open('about:blank', '_blank');
  try {
    const url = URL.createObjectURL(await load());
    if (tab) {
      tab.opener = null;
      tab.location.href = url;
    } else {
      window.location.assign(url);
    }
    // Long enough for the viewer to load (and its download button to work)
    setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
  } catch (e) {
    tab?.close();
    throw e;
  }
}
