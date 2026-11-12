import { showToast } from '@/components/ui/Toast';

/**
 * The pop-up for a notification that just arrived. Two things can report the
 * same one: the socket (`notification`) and, when the tab has focus, the
 * service worker (it hands a push to the page instead of showing a second,
 * system notification). Whichever comes second within a few seconds is
 * dropped.
 */

const SAME_WITHIN_MS = 15_000;
const shown = new Map<string, number>();

export function toastNotificationOnce(title: string, message: string): void {
  const now = Date.now();
  for (const [key, at] of shown) if (now - at > SAME_WITHIN_MS) shown.delete(key);
  const key = `${title}\n${message}`;
  if (shown.has(key)) return;
  shown.set(key, now);
  showToast.info(message ? `${title}: ${message}` : title);
}
