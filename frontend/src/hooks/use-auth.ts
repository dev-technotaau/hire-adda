'use client';

import { useCallback, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@/store/auth.store';
import { authService } from '@/services/auth.service';
import { ROUTES, ROLE_DASHBOARDS } from '@/constants/routes';
import { broadcastLogout, broadcastLogin } from '@/lib/auth-channel';
import { signOutFirebase } from '@/lib/firebase';
import { forceLogout } from '@/lib/force-logout';
import { loginPathForRole } from '@/lib/login-path';
import { forgetOutbox } from '@/lib/offline-queue';
import { forgetDrafts } from '@/lib/wa-drafts';
import { pushService } from '@/services/push.service';
import type { LoginRequest, Role, User } from '@/types/auth';

const ADMIN_ROLES: Role[] = ['ADMIN', 'SUPER_ADMIN'];

/**
 * The session check (GET /api/auth/me) is one for the whole page (12 Nov
 * 2026). Every component that uses this hook used to run its own on mount,
 * about 50 at once on a super-admin page. A quick second click then went past
 * the in-cluster nginx's rate limit, and the dashboard's data calls got 429s
 * and sat loading for minutes. Now:
 * - the check runs once a page load, and the components that mount while it
 *   runs share it;
 * - a page change within a minute of the last check doesn't check again;
 * - a check that fails for any reason but a dead session (a network blip, a
 *   429) is tried again after 15 seconds, not on every mount.
 */
const SESSION_RECHECK_MS = 60_000;
const SESSION_RETRY_MS = 15_000;
let sessionCheck: Promise<void> | null = null;
let nextSessionCheckAt = 0;

/** Forget the last check, so the next session is checked afresh (signing out). */
function resetSessionCheck(): void {
  sessionCheck = null;
  nextSessionCheckAt = 0;
}

export function useAuth() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const {
    user,
    isAuthenticated,
    isLoading,
    isHydrated,
    lastLoginAt,
    login: storeLogin,
    logout: storeLogout,
    setUser,
    setLoading,
    hydrate,
  } = useAuthStore();

  useEffect(() => {
    if (!isHydrated) {
      hydrate();
    }
  }, [isHydrated, hydrate]);

  // Verify the token by fetching the current user from the BFF: once for the
  // page, shared by every component (see SESSION_RECHECK_MS above).
  // Skip if login just happened (within 60s) — token is guaranteed fresh.
  useEffect(() => {
    if (isHydrated && isAuthenticated) {
      const freshLogin = lastLoginAt > 0 && Date.now() - lastLoginAt < 60_000;
      if (freshLogin) {
        setLoading(false);
        return;
      }
      // Checked a moment ago, by another component or the last page
      if (Date.now() < nextSessionCheckAt) {
        setLoading(false);
        return;
      }
      // Running now: this component shares it (its finally clears the loading state)
      if (sessionCheck) return;
      let retryAfter = SESSION_RECHECK_MS;
      sessionCheck = authService
        .getMe()
        .then((res) => {
          const payload = res.data as unknown as Record<string, unknown>;
          const userData = (payload?.user ?? res.data) as User;
          setUser(userData);
        })
        .catch((err) => {
          // Suspended or deactivated while signed in: sign out properly, with the reason.
          if (err?.code === 'ACCOUNT_SUSPENDED' || err?.code === 'ACCOUNT_DEACTIVATED') {
            void forceLogout(
              err.code === 'ACCOUNT_SUSPENDED' ? 'account_suspended' : 'account_deactivated',
            );
            return;
          }
          // Only logout on 401 (invalid/expired token), not on network errors
          if (err?.statusCode === 401 || err?.response?.status === 401) {
            storeLogout();
          } else {
            // A blip or a 429: check again soon, not on every mount
            retryAfter = SESSION_RETRY_MS;
            setLoading(false);
          }
        })
        .finally(() => {
          nextSessionCheckAt = Date.now() + retryAfter;
          sessionCheck = null;
          setLoading(false);
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHydrated]);

  const login = useCallback(
    async (data: LoginRequest, turnstileToken?: string) => {
      const res = await authService.login(data, turnstileToken);
      // Handle MFA requirement — backend returns requireMfa flag with no tokens
      if (res.data.requireMfa) {
        return res;
      }
      // Clear stale query cache from previous session before storing new user
      queryClient.clear();
      // Tokens are set as httpOnly cookies by the BFF — just store user
      storeLogin(res.data.user);
      broadcastLogin(res.data.user);
      return res;
    },
    [storeLogin, queryClient],
  );

  const register = useCallback(
    async (data: Parameters<typeof authService.register>[0], turnstileToken?: string) => {
      const res = await authService.register(data, turnstileToken);
      return res;
    },
    [],
  );

  const logout = useCallback(async () => {
    const isAdmin = user?.role && ADMIN_ROLES.includes(user.role as Role);
    try {
      await authService.logout();
    } catch {
      // Continue with local logout even if API fails
    }
    // This browser stops receiving the account's notifications
    await pushService.forgetThisBrowser();
    // Sign out of Firebase Auth (presence cleanup)
    signOutFirebase().catch(() => {});
    // Clear all cached query data to prevent stale data on next login
    queryClient.clear();
    // And what the service worker kept for offline use: it caches signed-in
    // API reads (WhatsApp messages and customer media among them), which stayed
    // readable in this browser after signing out. (From the WhatsApp Cloud
    // Module, which purges them when its console locks.)
    try {
      navigator.serviceWorker?.controller?.postMessage({ type: 'CLEAR_CACHES' });
    } catch {
      // No service worker, or an unsupported one: nothing was cached
    }
    // The WhatsApp console's unsent replies and composer drafts, kept in this
    // browser, are customer conversation text too
    forgetOutbox();
    forgetDrafts();
    // The next session is checked afresh, not skipped for the last one's minute
    resetSessionCheck();
    storeLogout();
    broadcastLogout();
    // The sign-in of the role that signed out (5 Dec 2026; it was the chooser)
    router.push(isAdmin ? ROUTES.PORTAL.LOGIN : loginPathForRole(user?.role));
  }, [storeLogout, router, user, queryClient]);

  const redirectToDashboard = useCallback(() => {
    if (user?.role) {
      const dashboard = ROLE_DASHBOARDS[user.role as Role];
      router.push(dashboard);
    }
  }, [user, router]);

  return {
    user,
    isAuthenticated,
    isLoading: isLoading || !isHydrated,
    login,
    register,
    logout,
    redirectToDashboard,
  };
}
