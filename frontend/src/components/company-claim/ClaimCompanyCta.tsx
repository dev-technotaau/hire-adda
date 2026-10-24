'use client';

import Link from 'next/link';
import { BadgeCheck } from 'lucide-react';
import { ROUTES } from '@/constants/routes';
import { useAuthStore } from '@/store/auth.store';

/**
 * "Claim this company" on a company page that can be claimed (an unclaimed
 * profile, or a registered company that isn't verified). Shown to visitors
 * who are signed out only: someone signed in already has an account.
 */
export default function ClaimCompanyCta({
  slug,
  variant = 'button',
}: {
  slug: string;
  variant?: 'button' | 'link';
}) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const isHydrated = useAuthStore((s) => s.isHydrated);
  if (!isHydrated || isAuthenticated) return null;
  const href = ROUTES.PUBLIC.COMPANY_CLAIM(slug);

  if (variant === 'link') {
    return (
      <>
        <Link href={href} className="text-primary font-medium hover:underline" rel="nofollow">
          Claim it
        </Link>
        <span aria-hidden="true"> · </span>
      </>
    );
  }
  return (
    <Link
      href={href}
      rel="nofollow"
      className="hover:border-primary hover:text-primary mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-white px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors sm:w-auto"
    >
      <BadgeCheck className="h-3.5 w-3.5" />
      Claim this company
    </Link>
  );
}
