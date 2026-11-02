'use client';

import { useEffect } from 'react';
import AdminMfaRequired from '@/components/auth/AdminMfaRequired';
import SuperAdminMfaSetup from '@/components/auth/SuperAdminMfaSetup';
import Spinner from '@/components/ui/Spinner';
import { useAuthStore } from '@/store/auth.store';

/**
 * Holds back every /admin and /super-admin page until the signed-in admin has
 * MFA. DashboardLayout's own check only swaps what renders inside it, while
 * the page around it has already mounted and started its queries, so an admin
 * on the setup screen used to be polling the dashboard (and failing with
 * MFA_REQUIRED) every few seconds. Here the page doesn't mount at all.
 *
 * The decision uses the cached user; both MFA screens call `useAuth`, which
 * re-reads the user from the server, so a stale cache corrects itself. Only a
 * definite false counts: a user cached without the field is not MFA turned off
 * (the API checks MFA itself on every request either way).
 */
export default function AdminMfaGate({ children }: { children: React.ReactNode }) {
  const user = useAuthStore((s) => s.user);
  const isHydrated = useAuthStore((s) => s.isHydrated);
  const hydrate = useAuthStore((s) => s.hydrate);

  useEffect(() => {
    if (!isHydrated) hydrate();
  }, [isHydrated, hydrate]);

  if (!isHydrated) {
    return (
      <div className="flex h-screen items-center justify-center">
        <Spinner size="lg" />
      </div>
    );
  }

  if (user && user.mfaEnabled === false) {
    if (user.role === 'SUPER_ADMIN') return <SuperAdminMfaSetup />;
    if (user.role === 'ADMIN') return <AdminMfaRequired />;
  }

  return <>{children}</>;
}
