/**
 * Account links without a role in them: `/settings`, `/settings/security`,
 * `/settings/notifications`, `/settings/account` (deleting the account),
 * `/settings/data` (downloading its data), `/profile` and
 * `/profile/documents`. System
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

/** The two Settings cards that emails and notices open (components/settings). */
export const SETTINGS_CARD_IDS = {
  deleteAccount: 'delete-account',
  downloadData: 'download-my-data',
} as const;

/** A card on the reader's own settings page: a role-less link is redirected and loses its `#card`. */
export function settingsCardHref(role: string | undefined, card: keyof typeof SETTINGS_CARD_IDS) {
  const settings = role === 'EMPLOYER' ? SETTINGS.EMPLOYER : SETTINGS.CANDIDATE;
  const tab = card === 'deleteAccount' ? 'account' : 'privacy';
  return `${settings}?tab=${tab}#${SETTINGS_CARD_IDS[card]}`;
}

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
  // Candidates and employers have both cards; staff settings have neither
  if (sub === 'account' && PROFILE_PREFIX[role]) {
    return `${settings}?tab=account#${SETTINGS_CARD_IDS.deleteAccount}`;
  }
  if (sub === 'data' && PROFILE_PREFIX[role]) {
    return `${settings}?tab=privacy#${SETTINGS_CARD_IDS.downloadData}`;
  }
  return settings;
}
