/**
 * Account links without a role in them: `/settings`, `/settings/security`,
 * `/settings/notifications`, `/profile` and `/profile/documents`. System
 * emails link to these (and emails already sent keep doing so), but each
 * role keeps its pages under its own prefix. This maps a role-less link to
 * the signed-in role's page; an unknown sub-path opens the section's root.
 *
 * Used by proxy.ts (a valid session: redirect at once) and by the pages at
 * app/settings and app/profile (an expired session: resolve once it's
 * refreshed). The `?tab=` values must match the tab keys of each role's
 * settings page.
 */

const SETTINGS: Record<string, string> = {
  CANDIDATE: '/candidate/settings',
  EMPLOYER: '/employer/settings',
  ADMIN: '/admin/settings',
  SUPER_ADMIN: '/super-admin/settings',
};

/** Roles with a profile and a verification (documents) page of their own. */
const PROFILE_PREFIX: Record<string, string> = {
  CANDIDATE: '/candidate',
  EMPLOYER: '/employer',
};

export function isAccountLink(pathname: string): boolean {
  return /^\/(settings|profile)(\/|$)/.test(pathname);
}

/** The role's own page for a role-less account link; null for an unknown role. */
export function accountLinkTarget(pathname: string, role: string): string | null {
  const settings = SETTINGS[role];
  if (!settings) return null;
  const [section, sub] = pathname.split('/').filter(Boolean);

  if (section === 'profile') {
    const prefix = PROFILE_PREFIX[role];
    // Admins have no profile page: their settings is the nearest thing
    if (!prefix) return settings;
    return sub === 'documents' ? `${prefix}/verification` : `${prefix}/profile`;
  }

  if (sub === 'security' || sub === 'notifications') {
    // Admin settings is one page; super-admin settings has no notifications tab
    if (role === 'ADMIN' || (role === 'SUPER_ADMIN' && sub === 'notifications')) return settings;
    return `${settings}?tab=${sub}`;
  }
  return settings;
}
