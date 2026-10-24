import { showToast } from '@/components/ui/Toast';

/**
 * Sharing a job: always its public page (`/jobs/{slug}`), which anyone can
 * open, never a dashboard URL behind a login; the device's share sheet when
 * there is one, else the link is copied.
 */

/** A job's public page, or null when it has none (a private or unlisted posting). */
export function publicJobUrl(job: {
  slug?: string | null;
  postingVisibility?: string | null;
}): string | null {
  if (!job.slug || (job.postingVisibility && job.postingVisibility !== 'PUBLIC')) return null;
  const origin =
    typeof window !== 'undefined'
      ? window.location.origin
      : process.env.NEXT_PUBLIC_APP_URL || 'https://hireadda.in';
  return `${origin}/jobs/${job.slug}`;
}

/** Share a link with the device's share sheet, or copy it. */
export async function shareLink(title: string, url: string): Promise<void> {
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, url });
      return;
    } catch (err) {
      // Closing the share sheet isn't a failure.
      if ((err as { name?: string })?.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    showToast.success('Link copied');
  } catch {
    showToast.error('Couldn’t copy the link', url);
  }
}
