'use client';

import { useEffect, useState } from 'react';
import api from '@/lib/api';
import { blobFromResponse } from '@/lib/open-document';

/**
 * A private PDF fetched through the API, as a `blob:` address for an
 * <iframe> preview. The file has no public address (docs/r2-storage/PLAN.md),
 * and an <iframe> can't show the API's answer itself: the site refuses to be
 * framed. `path` is the API path (null: nothing to show); a new `version`
 * (the stored file changed) loads it again, without being sent anywhere.
 * The address is let go when either changes or the component goes.
 */
export function useFilePreview(
  path: string | null,
  version = '',
): { url: string | null; failed: boolean } {
  const [state, setState] = useState<{
    at: string;
    url: string | null;
    failed: boolean;
  } | null>(null);
  const at = path ? `${path}\n${version}` : null;

  useEffect(() => {
    if (!path || !at) return;
    let cancelled = false;
    let url: string | null = null;
    api
      .get(path, { responseType: 'blob', validateStatus: () => true, timeout: 5 * 60 * 1000 })
      .then((res) => blobFromResponse(res))
      .then((blob) => {
        if (cancelled) return;
        // Only ever shown as a PDF: whatever came back can't act as a page
        url = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
        setState({ at, url, failed: false });
      })
      .catch(() => {
        if (!cancelled) setState({ at, url: null, failed: true });
      });
    return () => {
      cancelled = true;
      if (url) {
        URL.revokeObjectURL(url);
        // Never hand this address out again: reopening the same file would
        // otherwise show the released one until the new fetch lands
        const released = url;
        setState((s) => (s?.url === released ? null : s));
      }
    };
  }, [path, at]);

  return state && state.at === at
    ? { url: state.url, failed: state.failed }
    : { url: null, failed: false };
}
