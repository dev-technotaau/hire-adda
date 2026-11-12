import api from '@/lib/api';
import { API } from '@/constants/api';

/**
 * Browser notifications (Web Push). This browser subscribes with our VAPID
 * key, the backend sends to the subscription (notification.service
 * dispatchWebPush) and public/sw.js shows it.
 *
 * - Never asks on page load: Firefox and Safari ignore a permission prompt
 *   that a click didn't start, and a "Block" in Chrome is for good. `enable()`
 *   runs from a click (the bell's "Turn on", settings); `sync()` subscribes
 *   quietly where permission was already given.
 * - Signing out unsubscribes this browser (`forgetThisBrowser`); the backend
 *   also deletes a session's subscriptions when the session ends.
 * - FCM is for a native app only (since 11 Nov 2026). The browser's FCM
 *   fallback never worked; `removeLegacyFcm` unregisters what it left behind.
 */

/** Where this browser stands: can it show notifications, did the person allow them */
export type BrowserPushState = 'unsupported' | 'default' | 'granted' | 'denied';

/** Per tab: "<userId> <endpoint>" once the backend has this subscription */
const REGISTERED_KEY = 'ha_push_registered';

function supported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

/** The VAPID public key (base64url) as the bytes every browser accepts */
function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = base64url + '='.repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob(padded.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** A promise, or null after `ms` (`serviceWorker.ready` never settles without a worker) */
function within<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([
    promise,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
  ]);
}

function readRegistered(): string | null {
  try {
    return sessionStorage.getItem(REGISTERED_KEY);
  } catch {
    return null;
  }
}

function writeRegistered(value: string | null): void {
  try {
    if (value) sessionStorage.setItem(REGISTERED_KEY, value);
    else sessionStorage.removeItem(REGISTERED_KEY);
  } catch {
    // Storage unavailable: the next page load just registers again
  }
}

export const pushService = {
  state(): BrowserPushState {
    if (!supported()) return 'unsupported';
    return Notification.permission as BrowserPushState;
  },

  /**
   * Subscribe this browser for the signed-in account and tell the backend
   * (once per tab; signing out clears it). Only when permission is already
   * given: never prompts. Returns whether it's subscribed.
   */
  async sync(userId: string): Promise<boolean> {
    if (this.state() !== 'granted') return false;
    const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    if (!vapidKey) return false;
    try {
      const registration = await within(navigator.serviceWorker.ready, 5000);
      if (!registration) return false;
      const subscription =
        (await registration.pushManager.getSubscription()) ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: keyBytes(vapidKey),
        }));
      const marker = `${userId} ${subscription.endpoint}`;
      if (readRegistered() === marker) return true;
      await api.post(API.DEVICES.PUSH_SUBSCRIPTIONS, subscription.toJSON());
      writeRegistered(marker);
      return true;
    } catch (error) {
      console.warn('[Push] This browser could not subscribe:', error);
      return false;
    }
  },

  /** From a click: ask the browser for permission, then subscribe. Returns where it stands. */
  async enable(userId: string): Promise<BrowserPushState> {
    if (!supported()) return 'unsupported';
    let permission: NotificationPermission = Notification.permission;
    if (permission === 'default') {
      try {
        permission = await Notification.requestPermission();
      } catch {
        return this.state();
      }
    }
    if (permission === 'granted') await this.sync(userId);
    return permission as BrowserPushState;
  },

  /**
   * Signing out: this browser stops receiving the account's notifications.
   * Unsubscribing ends the subscription at the push service as well, so
   * nothing more arrives even before the backend deletes it. Never throws.
   */
  async forgetThisBrowser(): Promise<void> {
    writeRegistered(null);
    if (!supported()) return;
    try {
      const registration = await within(navigator.serviceWorker.getRegistration('/'), 2000);
      const subscription = await registration?.pushManager.getSubscription();
      await subscription?.unsubscribe();
    } catch {
      // Best effort: the backend deletes the session's subscriptions anyway
    }
  },

  /** Unregister the FCM fallback's service worker, left by browsers before 11 Nov 2026. */
  async removeLegacyFcm(): Promise<void> {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(
        registrations
          .filter((r) => r.scope.includes('firebase-cloud-messaging-push-scope'))
          .map((r) => r.unregister()),
      );
    } catch {
      // Nothing to do: it can only show a stray notice, and only until it's gone
    }
  },
};
