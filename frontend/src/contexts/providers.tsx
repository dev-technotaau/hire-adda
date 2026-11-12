'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { QueryClientProvider } from '@tanstack/react-query';
import { getQueryClient } from '@/lib/query-client';
import { Toaster } from '@/components/ui/Toast';
import { DialogHost } from '@/components/ui/dialog-service';
import ErrorBoundary from '@/components/ui/ErrorBoundary';
import { useAuthStore } from '@/store/auth.store';
import { useMaintenanceStore } from '@/store/maintenance.store';
import { useSocket } from '@/hooks/use-socket';
import { onAuthMessage } from '@/lib/auth-channel';
import { authNoticeFor, takeAuthNotice } from '@/lib/force-logout';
import { ROLE_DASHBOARDS } from '@/constants/routes';
import type { Role } from '@/types/auth';
import { analytics } from '@/lib/analytics/track';
import { sha256Hex } from '@/lib/analytics/catalog';
import { loadTrackingConfig } from '@/lib/analytics/tracking-config';
import AutoTracker from '@/components/analytics/AutoTracker';
import { pushService } from '@/services/push.service';
import { useFeatureFlags } from '@/hooks/use-feature-flags';
import { usePresenceTracker } from '@/hooks/use-presence-tracker';
import { QUERY_KEYS } from '@/constants/config';
import { signOutFirebase } from '@/lib/firebase';
import { showToast } from '@/components/ui/Toast';
import { toastNotificationOnce } from '@/lib/notification-toast';
import MaintenancePage from '@/components/common/MaintenancePage';
import RouteHistoryTracker from '@/components/support/RouteHistoryTracker';

function FeatureFlagPrefetcher({ children }: { children: ReactNode }) {
  // Pre-fetch feature flags on app init (cached for 5 min by React Query)
  useFeatureFlags();
  return <>{children}</>;
}

function AuthHydrator({ children }: { children: ReactNode }) {
  const hydrate = useAuthStore((s) => s.hydrate);
  const isHydrated = useAuthStore((s) => s.isHydrated);

  useEffect(() => {
    if (!isHydrated) {
      hydrate();
    }
  }, [hydrate, isHydrated]);

  return <>{children}</>;
}

const BYPASS_STORAGE_KEY = 'ha_maintenance_bypass';

function MaintenanceGate({ children }: { children: ReactNode }) {
  const queryClient = getQueryClient();
  const { data: flags, isPending, dataUpdatedAt } = useFeatureFlags();
  const maintenanceFlag = flags?.maintenanceMode === true;
  const apiTriggered = useMaintenanceStore((s) => s.isMaintenanceMode);
  const clearMaintenance = useMaintenanceStore((s) => s.clearMaintenanceMode);
  const user = useAuthStore((s) => s.user);

  // One-shot state: once feature flags resolve, never show the spinner again
  // (setState during render — React's getDerivedStateFromProps pattern)
  const [resolved, setResolved] = useState(false);
  if (!isPending && !resolved) {
    setResolved(true);
  }

  // Track when the 503 trigger happened so we only trust flags fetched AFTER it
  const triggerTimestamp = useRef<number>(0);

  // When a 503 triggers maintenance, invalidate feature flags to force a fresh fetch
  useEffect(() => {
    if (apiTriggered) {
      triggerTimestamp.current = Date.now();
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.FEATURE_FLAGS.CLIENT });
    }
  }, [apiTriggered, queryClient]);

  // Only clear apiTriggered if flags were fetched AFTER the 503 trigger and confirm maintenance is OFF
  useEffect(() => {
    if (
      !isPending &&
      !maintenanceFlag &&
      apiTriggered &&
      dataUpdatedAt > triggerTimestamp.current
    ) {
      clearMaintenance();
    }
  }, [isPending, maintenanceFlag, apiTriggered, clearMaintenance, dataUpdatedAt]);

  // Admin bypass: ADMIN/SUPER_ADMIN users skip maintenance
  const isAdminRole = user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN';

  // URL param bypass: ?bypass_maintenance=<key> persisted in sessionStorage
  const [hasBypassKey, setHasBypassKey] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const key = params.get('bypass_maintenance');
    const bypassSecret = process.env.NEXT_PUBLIC_MAINTENANCE_BYPASS_KEY;
    if (key && bypassSecret && key === bypassSecret) {
      sessionStorage.setItem(BYPASS_STORAGE_KEY, '1');
      queueMicrotask(() => setHasBypassKey(true));
    } else if (sessionStorage.getItem(BYPASS_STORAGE_KEY) === '1') {
      queueMicrotask(() => setHasBypassKey(true));
    }
  }, []);

  const isBypassed = isAdminRole || hasBypassKey;

  // If API triggered maintenance AND flags haven't resolved yet, show immediately
  // Once flags resolve, they become the source of truth (useEffect above clears stale state)
  if (apiTriggered && !resolved && !isBypassed) {
    return (
      <MaintenancePage
        message={flags?.maintenanceMessage as string}
        estimatedReturnTime={flags?.maintenanceReturnTime as string}
      />
    );
  }

  // NOTE: this gate must NEVER block the initial render.
  //
  // It used to return a full-screen spinner while `!resolved`. Because
  // `useFeatureFlags()` is a plain client-side `useQuery` with no SSR
  // prefetch, `isPending` is ALWAYS true during server rendering — so
  // `resolved` was always false on the server and this component returned a
  // spinner **instead of the entire application, on every page**.
  //
  // What that produced on the wire (measured against production):
  //   · 243 KB of HTML, of which 90% was the RSC payload inside <script>
  //   · 234 characters of visible text, zero <h1>, zero <h2>
  //   · the only rendered element was this spinner
  //
  // Googlebot and YandexBot execute JavaScript, so they waited for the flags
  // request and indexed the hydrated page — which is why this stayed hidden.
  // Bingbot renders JS far more selectively and would not spend that budget,
  // so it saw an empty spinner page and reported every URL as
  // "Discovered but not crawled".
  //
  // The trade-off, made deliberately: while maintenance mode is ON, a visitor
  // may now see the real page for the few hundred ms before flags resolve,
  // instead of a spinner. Maintenance is a rare, short-lived state and the API
  // independently returns 503; serving an empty shell to every crawler on
  // every page, permanently, is far worse. Server and client-first-render both
  // produce `children` here, so there is no hydration mismatch.

  // Feature-flag path OR api-triggered (when flags also confirm maintenance)
  if ((maintenanceFlag || apiTriggered) && !isBypassed) {
    return (
      <MaintenancePage
        message={flags?.maintenanceMessage as string}
        estimatedReturnTime={flags?.maintenanceReturnTime as string}
      />
    );
  }

  return <>{children}</>;
}

function AuthSyncListener({ children }: { children: ReactNode }) {
  const storeLogin = useAuthStore((s) => s.login);
  const storeLogout = useAuthStore((s) => s.logout);

  // Why the server signed this browser out (see `forceLogout`), shown once
  // on the page it lands on. No cleanup: it must survive a double mount.
  useEffect(() => {
    const notice = takeAuthNotice();
    if (notice) setTimeout(() => showToast.error(notice), 300);
  }, []);

  useEffect(() => {
    return onAuthMessage((msg) => {
      if (msg.type === 'logout' || msg.type === 'session_expired') {
        if (msg.type === 'logout' && msg.reason) showToast.error(authNoticeFor(msg.reason));
        signOutFirebase().catch(() => {});
        getQueryClient().clear();
        storeLogout();
      } else if (msg.type === 'login') {
        // Another tab signed in to a different account. The browser now holds
        // that account's session, so this tab (showing the other account) opens
        // that account's dashboard instead of quietly carrying on.
        const current = useAuthStore.getState().user;
        if (current && current.id !== msg.user.id) {
          window.location.href = ROLE_DASHBOARDS[msg.user.role as Role] ?? '/';
          return;
        }
        getQueryClient().clear();
        storeLogin(msg.user);
      }
    });
  }, [storeLogin, storeLogout]);

  return <>{children}</>;
}

function SocketInitializer({ children }: { children: ReactNode }) {
  useSocket();
  return <>{children}</>;
}

function PresenceTracker({ children }: { children: ReactNode }) {
  usePresenceTracker();
  return <>{children}</>;
}

function AnalyticsTracker({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const userId = useAuthStore((s) => s.user?.id);
  const role = useAuthStore((s) => s.user?.role);
  const email = useAuthStore((s) => s.user?.email);
  const mobile = useAuthStore((s) => s.user?.mobileNumber);
  const firstName = useAuthStore((s) => s.user?.firstName);
  const identified = useRef<string | null>(null);

  // The tag settings (Google Ads labels, switched-off tags), once per page load
  useEffect(() => {
    void loadTrackingConfig();
  }, []);

  // Signed in: the tools that follow a person across devices learn who
  // (GA4 user_id, Clarity, PostHog; hashed email and phone for the ad
  // platforms' matching, with marketing consent). Signed out: forgotten.
  useEffect(() => {
    // Staff accounts are never profiled in the analytics or ad tools
    const staff = role === 'ADMIN' || role === 'SUPER_ADMIN';
    if (userId && !staff && identified.current !== userId) {
      identified.current = userId;
      void (async () => {
        const [emailSha256, phoneSha256, externalIdSha256] = await Promise.all([
          email ? sha256Hex(email.trim().toLowerCase()) : Promise.resolve(null),
          mobile
            ? sha256Hex(mobile.replace(/\D/g, '').replace(/^(\d{10})$/, '91$1'))
            : Promise.resolve(null),
          sha256Hex(userId),
        ]);
        analytics.identify({
          userId,
          role: role as 'CANDIDATE' | 'EMPLOYER' | 'ADMIN' | 'SUPER_ADMIN' | undefined,
          ...(emailSha256 ? { emailSha256 } : {}),
          ...(phoneSha256 ? { phoneSha256 } : {}),
          ...(externalIdSha256 ? { externalIdSha256 } : {}),
          ...(firstName ? { firstName } : {}),
        });
      })();
    } else if (!userId && identified.current) {
      identified.current = null;
      analytics.reset();
    }
  }, [userId, role, email, mobile, firstName]);

  useEffect(() => {
    // Single call fans out to every consent-enabled provider —
    // GA, GTM, Clarity, Hotjar, PostHog, Adobe, FB, LinkedIn,
    // Pinterest, Reddit, X, TikTok, Quora, Bing UET, Snap.
    // The facade swallows per-provider exceptions so a third-party
    // SDK throwing inside `pageview` can't crash the app.
    analytics.pageView(pathname, typeof document !== 'undefined' ? document.title : undefined);
  }, [pathname]);

  return <>{children}</>;
}

/**
 * Browser notifications for the signed-in account (services/push.service).
 * Signed in, with permission already given: subscribe quietly (it never
 * prompts on load; the bell and settings have the "Turn on" button). Signed
 * out: this browser unsubscribes, so the next person on it doesn't get this
 * account's notifications. A push that arrives while a tab has focus is
 * shown by the page (public/sw.js hands it over) instead of the system.
 */
function PushNotificationRegistrar({ children }: { children: ReactNode }) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const userId = useAuthStore((s) => s.user?.id);
  const wasSignedIn = useRef(false);

  useEffect(() => {
    if (isAuthenticated && userId) {
      wasSignedIn.current = true;
      void pushService.removeLegacyFcm();
      void pushService.sync(userId);
    } else if (!isAuthenticated && wasSignedIn.current) {
      // Every sign-out path ends here (each also calls it before leaving the page)
      wasSignedIn.current = false;
      void pushService.forgetThisBrowser();
    }
  }, [isAuthenticated, userId]);

  useEffect(() => {
    if (!isAuthenticated || typeof window === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; title?: string; body?: string } | null;
      if (data?.type !== 'PUSH_RECEIVED' || !data.title) return;
      toastNotificationOnce(data.title, data.body ?? '');
      const queryClient = getQueryClient();
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.NOTIFICATIONS.UNREAD_COUNT });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.NOTIFICATIONS.LIST });
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [isAuthenticated]);

  return <>{children}</>;
}

function ServiceWorkerRegistrar({ children }: { children: ReactNode }) {
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }, []);
  return <>{children}</>;
}

export default function Providers({ children }: { children: ReactNode }) {
  const queryClient = getQueryClient();

  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ServiceWorkerRegistrar>
          <FeatureFlagPrefetcher>
            <AuthHydrator>
              <AuthSyncListener>
                <MaintenanceGate>
                  <AnalyticsTracker>
                    <AutoTracker />
                    <SocketInitializer>
                      <PresenceTracker>
                        <PushNotificationRegistrar>{children}</PushNotificationRegistrar>
                      </PresenceTracker>
                    </SocketInitializer>
                  </AnalyticsTracker>
                </MaintenanceGate>
              </AuthSyncListener>
            </AuthHydrator>
          </FeatureFlagPrefetcher>
        </ServiceWorkerRegistrar>
        <Toaster />
        <DialogHost />
        <RouteHistoryTracker />
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
