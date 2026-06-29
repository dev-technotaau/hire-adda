/**
 * Best-effort new-message notifications for the WhatsApp inbox: a short beep
 * (tiny embedded WAV) plus a browser Notification. Everything here is guarded
 * and swallows failures — sound/notifications are nice-to-have, never required.
 */

// A very short, quiet sine-ish blip encoded as a base64 WAV data URI. Kept
// tiny on purpose so it ships inline without a network/asset dependency.
const BEEP_DATA_URI =
  'data:audio/wav;base64,UklGRl9vT19XQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQ' +
  'AAAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIB/f3' +
  '9/f39/f39/f39/f39/f39/f39/f39/f39/f3+AgICAgICAgICAgICAgICAgICAgICAgIA=';

let cachedAudio: HTMLAudioElement | null = null;
let permissionRequested = false;

function getAudio(): HTMLAudioElement | null {
  if (typeof Audio === 'undefined') return null;
  if (!cachedAudio) {
    try {
      cachedAudio = new Audio(BEEP_DATA_URI);
      cachedAudio.volume = 0.4;
    } catch {
      return null;
    }
  }
  return cachedAudio;
}

/** Play the inbound-message beep (best effort; autoplay rejection is ignored). */
export function playBeep(): void {
  const audio = getAudio();
  if (!audio) return;
  try {
    audio.currentTime = 0;
    void audio.play().catch(() => {});
  } catch {
    /* ignore */
  }
}

/** Request Notification permission once per session (no-op if unsupported). */
export function ensureNotificationPermission(): void {
  if (permissionRequested) return;
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  permissionRequested = true;
  try {
    if (Notification.permission === 'default') {
      void Notification.requestPermission().catch(() => {});
    }
  } catch {
    /* ignore */
  }
}

/** Show a browser notification if permission is already granted. */
export function showBrowserNotification(title: string, body: string): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  try {
    if (Notification.permission !== 'granted') return;

    new Notification(title, { body, tag: 'wa-inbox' });
  } catch {
    /* ignore */
  }
}

/** Fire the full beep + notification combo for a new inbound message. */
export function notifyInbound(title: string, body: string): void {
  playBeep();
  showBrowserNotification(title, body);
}
