'use client';

import { useEffect } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import DashboardHeader from './DashboardHeader';
import MobileSidebar from './MobileSidebar';
import { NavParentProvider } from './nav-parent';
import Sidebar from './Sidebar';
import EmployerPlanGuard from '@/components/billing/EmployerPlanGuard';
import TeamRouteGuard from '@/components/team/TeamRouteGuard';
import { useAuth } from '@/hooks/use-auth';
import { useSessionTimeout } from '@/hooks/use-session-timeout';
import { usePermissions } from '@/hooks/use-permissions';
import Spinner from '@/components/ui/Spinner';
import AdminMfaRequired from '@/components/auth/AdminMfaRequired';
import SuperAdminMfaSetup from '@/components/auth/SuperAdminMfaSetup';
import PermissionDenied from '@/components/admin/PermissionDenied';
import { loginPathFor } from '@/lib/login-path';
import ApplyReturnPrompt from '@/components/candidate/ApplyReturnPrompt';
import { PRIVATE } from '@/lib/analytics/privacy';
import AccountAlertBanner from '@/components/super-admin/whatsapp/AccountAlertBanner';
import NewYearMoment from '@/components/launch/NewYearMoment';
import AccountDeletionBanner from '@/components/layout/AccountDeletionBanner';
import ContactVerificationBanner from '@/components/layout/ContactVerificationBanner';

interface DashboardLayoutProps {
  children: React.ReactNode;
  requiredRole?: string[];
  /**
   * Admin PBAC key required to open this page. Super-admins always pass;
   * an ADMIN without the permission gets an explanatory screen rather than
   * a silent redirect (a bounce to `/` reads as a broken link).
   *
   * Pair this with `requiredRole={['ADMIN', 'SUPER_ADMIN']}` on pages that
   * used to be super-admin-only — that combination is what lets a granted
   * admin open the very page a super-admin uses, instead of maintaining a
   * duplicate under `/admin`.
   *
   * Client-side only. The API re-checks every request, so this controls
   * what is RENDERED, never what is reachable.
   */
  requiredPermission?: string;
  /** Pass when any ONE of several permissions is sufficient. */
  requiredAnyPermission?: string[];
  /**
   * The page fills the screen below the header and scrolls inside itself (the
   * WhatsApp inbox): the content area is exactly that tall, padded the same
   * all round, and the page's root takes `flex-1` (and a `min-h-*` of its
   * own) to fill it. A page sized with `calc(100dvh - …)` instead missed the
   * header's border and the Back to top room, and the whole page scrolled.
   */
  fitScreen?: boolean;
}

export default function DashboardLayout({
  children,
  requiredRole,
  requiredPermission,
  requiredAnyPermission,
  fitScreen = false,
}: DashboardLayoutProps) {
  const { user, isAuthenticated, isLoading } = useAuth();
  const { can, canAny, isSuperAdmin, isLoading: permissionsLoading } = usePermissions();
  const router = useRouter();
  const pathname = usePathname();

  useSessionTimeout();

  // The one role a page admits, if just one (a string, so the effect below
  // doesn't re-run for each new `requiredRole` array a parent renders)
  const onlyRole = requiredRole?.length === 1 ? requiredRole[0] : undefined;

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      // The role's own sign-in page when the page says whose it is (its
      // section, the plan its URL names, or the one role it admits), the
      // portal for staff pages, else the chooser (lib/login-path.ts).
      // Replaced, not pushed (22 Nov 2026): the page they were turned away
      // from leaves the history, so Back from the sign-in page goes where they
      // came from. Pushed, Back reopened this page, which sent them straight
      // back to sign in. The query string comes back with them too.
      const loginUrl = loginPathFor(pathname, onlyRole);
      const back = `${window.location.pathname}${window.location.search}`;
      router.replace(`${loginUrl}?redirect=${encodeURIComponent(back)}`);
    }
  }, [isLoading, isAuthenticated, router, pathname, onlyRole]);

  useEffect(() => {
    if (!isLoading && isAuthenticated && requiredRole && user?.role) {
      if (!requiredRole.includes(user.role)) {
        // Replaced, as above: Back must not reopen a page that sends them away
        router.replace('/');
      }
    }
  }, [isLoading, isAuthenticated, requiredRole, user, router]);

  if (isLoading) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Spinner size="lg" />
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return null;
  }

  const isAdminRoute = requiredRole?.some((r) => r === 'ADMIN' || r === 'SUPER_ADMIN');
  if (isAdminRoute && user.mfaEnabled === false) {
    if (user.role === 'ADMIN') return <AdminMfaRequired />;
    if (user.role === 'SUPER_ADMIN') return <SuperAdminMfaSetup />;
  }

  // ── Permission gate ──
  // Evaluated after MFA (an admin without MFA should be told to set it up,
  // not told they lack permission) and only for non-super-admins.
  if ((requiredPermission || requiredAnyPermission?.length) && !isSuperAdmin) {
    if (permissionsLoading) {
      return (
        <div className="flex min-h-dvh items-center justify-center">
          <Spinner size="lg" />
        </div>
      );
    }
    const allowed =
      (!requiredPermission || can(requiredPermission)) &&
      (!requiredAnyPermission?.length || canAny(...requiredAnyPermission));
    if (!allowed) {
      return <PermissionDenied permissionKey={requiredPermission ?? requiredAnyPermission?.[0]} />;
    }
  }

  // Per payment.md: "employer shouldn't get access to dashboard or any
  // employer page until he purchase a plan". EmployerPlanGuard fires only
  // for EMPLOYER role pages and short-circuits to /pricing when the user
  // has no active entitlement. New employers are auto-granted EMP_FREE on
  // signup so this only triggers after expiry / revoke.
  const needsEmployerGuard = requiredRole?.length === 1 && requiredRole[0] === 'EMPLOYER';
  // A team member sees why a page their role doesn't include is closed,
  // instead of a page of refused requests (components/team/TeamRouteGuard)
  const page = user.role === 'EMPLOYER' ? <TeamRouteGuard>{children}</TeamRouteGuard> : children;

  return (
    // A page whose address has no sidebar item names the one it's under
    <NavParentProvider>
      <div className="flex min-h-dvh flex-1 flex-col bg-[var(--bg-secondary)]">
        <DashboardHeader />
        <MobileSidebar />
        <div className="flex flex-1">
          <Sidebar />
          {/* Extra bottom padding (pb-20 at every breakpoint, set after each p-* so
            the responsive shorthand can't override it) keeps the last row of
            content — pagination especially — clear of the fixed BackToTop button
            in the bottom-right corner. A fitScreen page never scrolls the window
            (BackToTop shows from 400px down), so it is padded evenly instead, and
            the area is the screen less the header (h-20 and its 1px border).
            Its scrolling panes are `relative` (4 Dec 2026): an absolutely placed
            element inside one (an sr-only input, dropzone's input) with no
            positioned box around it sits against the page instead, below the
            fold, and the window then scrolls and shows white under the layout. */}
          {/* Dashboards show personal data: recordings and heatmaps keep a
            placeholder for every text in here (lib/analytics/privacy.ts) */}
          <main
            className={
              fitScreen
                ? 'flex h-[calc(100dvh-5rem-1px)] flex-1 flex-col overflow-x-hidden p-4 sm:p-6 lg:p-8'
                : 'flex flex-1 flex-col overflow-x-hidden p-4 pb-20 sm:p-6 sm:pb-20 lg:p-8 lg:pb-20'
            }
            {...PRIVATE}
          >
            {/* Meta's warnings about the WhatsApp number, for anyone who works its
              inbox: no one page is guaranteed to be opened, and these decide whether
              the number keeps working. Nothing for everyone else. */}
            <AccountAlertBanner />
            {/* An account that is to be deleted: when, and "Keep my account" */}
            <AccountDeletionBanner />
            {/* Candidates and employers: a mobile number to add or verify, or
              WhatsApp to switch on, linking to Settings (hides itself otherwise) */}
            <ContactVerificationBanner />
            {needsEmployerGuard ? <EmployerPlanGuard>{page}</EmployerPlanGuard> : page}
          </main>
        </div>
        {/* Back from an employer's site: "Did you apply?" (candidates only) */}
        <ApplyReturnPrompt />
        {/* Fireworks as 1 January 2027 begins, and a greeting on the first visit after it */}
        {(user.role === 'CANDIDATE' || user.role === 'EMPLOYER') && <NewYearMoment />}
      </div>
    </NavParentProvider>
  );
}
