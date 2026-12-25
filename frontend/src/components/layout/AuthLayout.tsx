'use client';

import NewYearMoment from '@/components/launch/NewYearMoment';
import { PageSnow, SeasonLogo, WinterBackdrop } from '@/components/launch/Winter';

interface AuthLayoutProps {
  children: React.ReactNode;
}

export default function AuthLayout({ children }: AuthLayoutProps) {
  return (
    <div className="relative flex flex-1 flex-col bg-[var(--bg-secondary)]">
      <WinterBackdrop />
      <PageSnow behind />
      <NewYearMoment />
      {/* Centered content — logo sits directly above the auth card
          (instead of in a top-left header) so the eye lands on the
          brand first, then the form. Same alignment in every
          viewport because the wrapper is the same `w-full max-w-md`
          column that already constrains the auth card width. The
          `py-8 sm:py-12` keeps the column off the viewport edges on
          short screens while leaving more vertical breathing room on
          desktop. */}
      <main className="relative z-10 flex flex-1 items-center justify-center px-4 py-8 sm:py-12">
        <div className="w-full max-w-md">
          <div className="mb-6 flex justify-center sm:mb-8">
            <SeasonLogo robot="show" size="lg" />
          </div>
          {children}
        </div>
      </main>

      {/* Minimal footer */}
      <footer className="relative z-10 py-4 text-center text-sm text-[var(--text-muted)]">
        &copy; {new Date().getFullYear()} HireAdda. All rights reserved.
      </footer>
    </div>
  );
}
