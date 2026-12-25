'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/use-auth';
import { ROUTES } from '@/constants/routes';
import { accountLinkTarget } from '@/lib/account-links';

/**
 * Opens a role-less account link (/settings/…, /profile/…) on the visitor's
 * own role page. proxy.ts already redirects when the access token is valid,
 * so this runs when it has expired — the usual case for a link opened from
 * an email hours later: useAuth refreshes the session, then the role is known.
 * Signed out: sign in first, then come back here.
 */
export default function AccountLinkRedirect() {
  const router = useRouter();
  const pathname = usePathname();
  const { user, isAuthenticated, isLoading } = useAuth();

  useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated) {
      const back = `${pathname}${window.location.search}`;
      router.replace(`${ROUTES.AUTH.LOGIN}?redirect=${encodeURIComponent(back)}`);
      return;
    }
    // No role to go on (the session check failed on the network): the
    // homepage sends a signed-in visitor to their dashboard.
    router.replace((user?.role && accountLinkTarget(pathname, user.role)) || '/');
  }, [isLoading, isAuthenticated, user?.role, pathname, router]);

  return (
    <div className="flex min-h-dvh items-center justify-center bg-[var(--bg-secondary)]">
      <div className="text-center" role="status" aria-live="polite">
        <div className="mx-auto mb-4 h-8 w-8 animate-spin rounded-full border-4 border-[var(--border)] border-t-[var(--color-primary)]" />
        <p className="text-sm text-[var(--text-muted)]">Opening your account…</p>
      </div>
    </div>
  );
}
