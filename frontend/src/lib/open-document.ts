import type { ApiError } from '@/types/api';

/**
 * Private files (resumes, invoices, verification evidence, claim documents,
 * email attachments) are sent by the API itself, never as a storage link:
 * they are kept in a private bucket (docs/r2-storage/PLAN.md), and a link
 * would reach whoever held it. These helpers fetch such a file, then show
 * it in a new tab or save it.
 */

/**
 * The file from a `responseType: 'blob'` request made with
 * `validateStatus: () => true`. An error arrives as a Blob too, so its
 * message is read here rather than by the client's JSON error handling.
 */
export async function blobFromResponse(
  res: { status: number; data: unknown; headers?: unknown },
  fallbackMessage = "The document couldn't be opened",
): Promise<Blob> {
  if (res.status >= 200 && res.status < 300) {
    // The name the API gave it (Content-Disposition), kept with the file
    const blob = res.data as Blob;
    const headers = res.headers as Record<string, unknown> | undefined;
    const disposition = headers?.['content-disposition'];
    const name = typeof disposition === 'string' ? fileNameOf(disposition) : null;
    return name ? new File([blob], name, { type: blob.type }) : blob;
  }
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

/** The file name in a Content-Disposition header: filename* (UTF-8) first. */
export function fileNameOf(disposition: string): string | null {
  const star = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(disposition);
  if (star) {
    try {
      const name = decodeURIComponent(star[1].trim());
      if (name) return name;
    } catch {
      /* malformed: the plain name below */
    }
  }
  const plain = /filename\s*=\s*(?:"([^"]*)"|([^;]+))/i.exec(disposition);
  const name = (plain?.[1] ?? plain?.[2] ?? '').trim();
  return name || null;
}

/**
 * Types a browser may show in place (a support ticket's screen recording
 * plays). A file opened from a `blob:` address runs with this site's origin,
 * so anything else (HTML, SVG, an Office file)
 * is saved instead, never shown: an uploaded or emailed file must not be
 * able to run script here (the API sends files by the same rule,
 * backend/src/utils/send-document.ts).
 */
const SHOWN_IN_PLACE =
  /^(application\/pdf|image\/(png|jpeg|gif|webp|avif)|text\/plain|video\/(mp4|webm))\s*(;|$)/i;

export function canShowInPlace(blob: Blob): boolean {
  return SHOWN_IN_PLACE.test(blob.type);
}

/** Save a fetched file under its own name. */
export function saveFile(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(
    canShowInPlace(blob) ? blob : new Blob([blob], { type: 'application/octet-stream' }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // After the browser has taken the file
  setTimeout(() => URL.revokeObjectURL(url), 60 * 1000);
}

/**
 * Open a fetched file in a new tab. The tab is opened first, because a
 * popup opened after an await is blocked, and pointed at the file once it
 * has arrived. A file that can't be shown in place (see SHOWN_IN_PLACE) is
 * saved instead, under `fileName` or the name the API sent.
 */
export async function openDocumentInNewTab(
  load: () => Promise<Blob>,
  fileName?: string,
): Promise<void> {
  const tab = window.open('about:blank', '_blank');
  try {
    const blob = await load();
    if (!canShowInPlace(blob)) {
      tab?.close();
      saveFile(blob, fileName || (blob instanceof File && blob.name) || 'document');
      return;
    }
    const url = URL.createObjectURL(blob);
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
