'use client';

/**
 * Public marketing layout — also acts as the "in-app pricing" chrome
 * adapter so the sidebar's Plans tab on candidate/employer/vendor
 * dashboards lands logged-in users inside dashboard chrome instead of
 * the public marketing layout.
 *
 * Why it lives here (and not via a /candidate/pricing duplicate page):
 *   The pricing pages (`/pricing`, `/pricing/candidate`, `/pricing/employer`)
 *   already render `<PublicLayout>` from their own JSX. Adding a
 *   role-scoped `/candidate/pricing` route would either duplicate every
 *   pricing page or intercept it via Next.js parallel routes — both of
 *   which add maintenance surface. Switching the chrome *inside*
 *   PublicLayout based on (path, role) keeps a single source of truth.
 *
 * Why we don't render `<DashboardLayout>` directly:
 *   DashboardLayout owns its own auth gate, requiredRole check,
 *   useSessionTimeout, and EmployerPlanGuard. The pricing pages aren't
 *   role-scoped routes — they're public URLs that *also* render inside
 *   the app for logged-in users. Inlining the chrome (DashboardHeader
 *   + Sidebar + MobileSidebar) gives the same visual shell without
 *   re-running auth redirects that already fired upstream.
 *
 * Why client component:
 *   We need `usePathname()` + the zustand auth store. Both are client-
 *   only. PublicLayout was previously a server component, but its only
 *   responsibilities (rendering Header/Footer) don't need server-side
 *   work; downstream pages still keep their own `metadata` /
 *   `revalidate` / async data fetches since those are page-level
 *   features, not layout-level.
 *
 * Hydration:
 *   The auth store initialises with `user: null` on both server and
 *   client first paint, so SSR output matches the first client render
 *   (public chrome). After the store hydrates from the cookie/cache,
 *   the role becomes available and the chrome swaps in a normal React
 *   re-render — no hydration mismatch error.
 */

import { usePathname } from 'next/navigation';
import Header from './Header';
import Footer from './Footer';
import DashboardHeader from './DashboardHeader';
import Sidebar from './Sidebar';
import MobileSidebar from './MobileSidebar';
import { useAuthStore } from '@/store/auth.store';

interface PublicLayoutProps {
  children: React.ReactNode;
}

function PublicChrome({
  children,
  hideFooterMegaSection,
}: {
  children: React.ReactNode;
  hideFooterMegaSection?: boolean;
}) {
  return (
    <div className="flex flex-1 flex-col">
      <Header />
      <main className="flex-1">{children}</main>
      <Footer hideMegaSection={hideFooterMegaSection} />
    </div>
  );
}

function InAppChrome({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-1 flex-col bg-[var(--bg-secondary)]">
      <DashboardHeader />
      <MobileSidebar />
      <div className="flex flex-1">
        <Sidebar />
        <main className="flex flex-1 flex-col overflow-x-hidden p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}

export default function PublicLayout({ children }: PublicLayoutProps) {
  const pathname = usePathname();
  const user = useAuthStore((s) => s.user);

  // Only swap chrome on pricing routes — every other public surface
  // (homepage, about, jobs, companies, etc.) keeps the marketing layout
  // even when the visitor is logged in.
  const isPricingRoute = pathname?.startsWith('/pricing') ?? false;
  // ADMIN / SUPER_ADMIN have their own portals — they shouldn't see the
  // candidate/employer/vendor sidebar chrome on /pricing.
  const isInAppRole =
    user?.role === 'CANDIDATE' || user?.role === 'EMPLOYER' || user?.role === 'VENDOR';

  if (isPricingRoute && isInAppRole) {
    return <InAppChrome>{children}</InAppChrome>;
  }

  // Suppress the footer mega-section on `/pricing/employer` only. The
  // employer pricing page is a focused conversion surface — the
  // mega-section's "Find Jobs / Popular Jobs / Jobs by Department"
  // grid is candidate-side content that doesn't serve the employer
  // intent on this page and competes with the primary CTA. Other
  // pricing pages and every other public page keep the mega-section.
  const hideFooterMegaSection = pathname === '/pricing/employer';

  return <PublicChrome hideFooterMegaSection={hideFooterMegaSection}>{children}</PublicChrome>;
}
