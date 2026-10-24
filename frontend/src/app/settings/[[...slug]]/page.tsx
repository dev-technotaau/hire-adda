import type { Metadata } from 'next';
import AccountLinkRedirect from '@/components/auth/AccountLinkRedirect';

/**
 * /settings, /settings/security, /settings/notifications: role-less links
 * in system emails. proxy.ts sends a signed-in visitor straight to their
 * role's settings; this page covers an expired session (lib/account-links).
 */
export const metadata: Metadata = {
  title: 'Account settings',
  robots: { index: false, follow: false },
};

export default function SettingsLinkPage() {
  return <AccountLinkRedirect />;
}
