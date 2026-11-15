'use client';

import axios from 'axios';
import { ROUTES } from '@/constants/routes';
import { broadcastLogout } from '@/lib/auth-channel';
import { signOutFirebase } from '@/lib/firebase';
import { getQueryClient } from '@/lib/query-client';
import { forgetOutbox } from '@/lib/offline-queue';
import { forgetDrafts } from '@/lib/wa-drafts';
import { useAuthStore } from '@/store/auth.store';

/**
 * Why the server ended this browser's session: sent with `auth:session-ended`
 * on the socket, or worked out from a refused request.
 */
export type SessionEndReason =
  | 'revoked'
  | 'idle'
  | 'account_suspended'
  | 'account_deactivated'
  | 'account_deleted'
  | 'role_changed'
  | 'account_claimed'
  | 'expired';

const NOTICE_KEY = 'ha_auth_notice';

const NOTICES: Record<SessionEndReason, string> = {
  revoked: 'You were signed out because this session was ended.',
  idle: 'You were signed out after a period of inactivity.',
  account_suspended: 'Your account has been suspended. Please contact support.',
  account_deactivated: 'Your account has been deactivated. Please contact support.',
  account_deleted: 'Your account has been deleted.',
  role_changed: 'Your account access has changed. Please sign in again.',
  account_claimed:
    "This company's account was handed to its verified representative. If you think this is wrong, contact support.",
  expired: 'Your session has ended. Please sign in again.',
};

/** What to tell the user about this sign-out. */
export function authNoticeFor(reason: SessionEndReason): string {
  return NOTICES[reason] ?? NOTICES.revoked;
}

/** Keep the reason to show once on the next page load (the sign-in page). */
export function setAuthNotice(reason: SessionEndReason): void {
  try {
    sessionStorage.setItem(NOTICE_KEY, authNoticeFor(reason));
  } catch {
    // Storage unavailable: the sign-out still happens, just without the note.
  }
}

/** The pending sign-out message, if any; cleared once read. */
export function takeAuthNotice(): string | null {
  try {
    const message = sessionStorage.getItem(NOTICE_KEY);
    if (message) sessionStorage.removeItem(NOTICE_KEY);
    return message;
  } catch {
    return null;
  }
}

/** The sign-in page for the part of the site at `pathname`. */
function signInPathFor(pathname: string): string {
  if (pathname.startsWith('/admin') || pathname.startsWith('/super-admin')) {
    return ROUTES.PORTAL.LOGIN;
  }
  if (pathname.startsWith('/employer')) return ROUTES.AUTH.LOGIN_EMPLOYER;
  if (pathname.startsWith('/candidate')) return ROUTES.AUTH.LOGIN_CANDIDATE;
  return ROUTES.AUTH.LOGIN;
}

let signingOut = false;

/**
 * Sign this browser out after the server ended its session (account
 * suspended, deactivated or deleted, session revoked…): clear the cookies,
 * this tab's and the other tabs' state, then open the sign-in page, which
 * says why.
 */
export async function forceLogout(reason: SessionEndReason): Promise<void> {
  if (typeof window === 'undefined' || signingOut) return;
  signingOut = true;
  setAuthNotice(reason);
  await axios.post('/api/auth/logout', {}, { withCredentials: true }).catch(() => {});
  // Before the page goes: this browser stops receiving the account's
  // notifications (loaded here: push.service imports lib/api, which imports this)
  await import('@/services/push.service')
    .then(({ pushService }) => pushService.forgetThisBrowser())
    .catch(() => {});
  signOutFirebase().catch(() => {});
  getQueryClient().clear();
  // What the service worker cached of the account (hooks/use-auth.ts logout)
  try {
    navigator.serviceWorker?.controller?.postMessage({ type: 'CLEAR_CACHES' });
  } catch {
    // No service worker: nothing was cached
  }
  // And the WhatsApp console's unsent replies and drafts (hooks/use-auth.ts logout)
  forgetOutbox();
  forgetDrafts();
  useAuthStore.getState().logout();
  broadcastLogout(reason);
  window.location.href = signInPathFor(window.location.pathname);
}
