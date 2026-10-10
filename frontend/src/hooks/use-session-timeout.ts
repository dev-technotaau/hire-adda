'use client';

import { useEffect, useRef, useCallback } from 'react';
import { useAuthStore } from '@/store/auth.store';
import { useAccountSecurity } from '@/hooks/use-security-config';
import { showToast } from '@/components/ui/Toast';
import { forceLogout } from '@/lib/force-logout';

const ACTIVITY_EVENTS = ['mousedown', 'keydown', 'scroll', 'touchstart'] as const;
const CHECK_INTERVAL_MS = 60_000; // Check every 60 seconds
const WARNING_BEFORE_MS = 5 * 60 * 1000; // Warn 5 minutes before timeout
/** The latest activity in any tab, so an idle tab doesn't sign out one in use. */
const SHARED_ACTIVITY_KEY = 'ha_last_activity';
const SHARE_EVERY_MS = 10_000;

function sharedActivity(): number {
  try {
    return Number(localStorage.getItem(SHARED_ACTIVITY_KEY)) || 0;
  } catch {
    return 0;
  }
}

/**
 * Signs the user out after a period with no activity (mouse, keys, scroll,
 * touch) in any of their tabs, warning 5 minutes before. Admin accounts have
 * their own, shorter limit. The sign-out ends the session on the server too:
 * the server enforces the same limits, but only sees requests, which an open
 * tab keeps making.
 */
export function useSessionTimeout() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const role = useAuthStore((s) => s.user?.role);
  const { SESSION_TIMEOUT_HOURS, ADMIN_SESSION_TIMEOUT_MINUTES } = useAccountSecurity();
  const isAdmin = role === 'ADMIN' || role === 'SUPER_ADMIN';

  const lastActivityRef = useRef(0);
  const lastSharedRef = useRef(0);
  // The activity time the warning was last shown for (shown again after more activity).
  const warnedForRef = useRef(0);

  const updateActivity = useCallback(() => {
    const now = Date.now();
    lastActivityRef.current = now;
    if (now - lastSharedRef.current >= SHARE_EVERY_MS) {
      lastSharedRef.current = now;
      try {
        localStorage.setItem(SHARED_ACTIVITY_KEY, String(now));
      } catch {
        // Storage unavailable: this tab's own activity still counts.
      }
    }
  }, []);

  useEffect(() => {
    if (!isAuthenticated) return;

    // Reset on mount
    updateActivity();
    warnedForRef.current = 0;

    // Track user activity
    for (const event of ACTIVITY_EVENTS) {
      window.addEventListener(event, updateActivity, { passive: true });
    }

    const timeoutMs = isAdmin
      ? ADMIN_SESSION_TIMEOUT_MINUTES * 60 * 1000
      : SESSION_TIMEOUT_HOURS * 60 * 60 * 1000;

    const intervalId = setInterval(() => {
      const lastActivity = Math.max(lastActivityRef.current, sharedActivity());
      const remaining = timeoutMs - (Date.now() - lastActivity);

      if (remaining <= 0) {
        clearInterval(intervalId);
        void forceLogout('idle');
        return;
      }

      if (remaining <= WARNING_BEFORE_MS && warnedForRef.current !== lastActivity) {
        warnedForRef.current = lastActivity;
        const minutesLeft = Math.max(1, Math.round(remaining / 60_000));
        showToast.warning(
          `Your session will expire in ${minutesLeft} minute${minutesLeft === 1 ? '' : 's'} due to inactivity.`,
          { duration: 10_000 },
        );
      }
    }, CHECK_INTERVAL_MS);

    return () => {
      clearInterval(intervalId);
      for (const event of ACTIVITY_EVENTS) {
        window.removeEventListener(event, updateActivity);
      }
    };
  }, [
    isAuthenticated,
    isAdmin,
    SESSION_TIMEOUT_HOURS,
    ADMIN_SESSION_TIMEOUT_MINUTES,
    updateActivity,
  ]);
}
