import type { Metadata } from 'next';
import AccountLinkRedirect from '@/components/auth/AccountLinkRedirect';

/**
 * /profile, /profile/documents: role-less links in system emails. proxy.ts
 * sends a signed-in visitor straight to their role's profile or verification
 * page; this page covers an expired session (lib/account-links).
 */
export const metadata: Metadata = {
  title: 'Your profile',
  robots: { index: false, follow: false },
};

export default function ProfileLinkPage() {
  return <AccountLinkRedirect />;
}
