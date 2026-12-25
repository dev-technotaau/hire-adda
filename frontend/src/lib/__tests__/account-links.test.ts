/**
 * Role-less account links in system emails (lib/account-links.ts): each one
 * opens the signed-in role's own page, so none of them is a dead end.
 */
import { accountLinkTarget, isAccountLink } from '../account-links';

describe('isAccountLink', () => {
  it.each([
    '/settings',
    '/settings/security',
    '/settings/notifications',
    '/settings/account',
    '/settings/data',
    '/profile',
    '/profile/documents',
  ])('matches %s', (path) => {
    expect(isAccountLink(path)).toBe(true);
  });

  it.each(['/profiles', '/settings-help', '/candidate/settings', '/companies/acme/profile', '/'])(
    'leaves %s alone',
    (path) => {
      expect(isAccountLink(path)).toBe(false);
    },
  );
});

describe('accountLinkTarget', () => {
  it.each([
    ['/settings', 'CANDIDATE', '/candidate/settings'],
    ['/settings/security', 'CANDIDATE', '/candidate/settings?tab=security'],
    ['/settings/notifications', 'CANDIDATE', '/candidate/settings?tab=notifications'],
    ['/settings/security', 'EMPLOYER', '/employer/settings?tab=security'],
    ['/settings/notifications', 'EMPLOYER', '/employer/settings?tab=notifications'],
    ['/settings/security', 'ADMIN', '/admin/settings'],
    ['/settings/notifications', 'ADMIN', '/admin/settings'],
    ['/settings/security', 'SUPER_ADMIN', '/super-admin/settings?tab=security'],
    ['/settings/notifications', 'SUPER_ADMIN', '/super-admin/settings'],
    // The emails about deleting the account and downloading its data
    ['/settings/account', 'CANDIDATE', '/candidate/settings?tab=account#delete-account'],
    ['/settings/account', 'EMPLOYER', '/employer/settings?tab=account#delete-account'],
    ['/settings/account', 'ADMIN', '/admin/settings'],
    ['/settings/data', 'CANDIDATE', '/candidate/settings?tab=privacy#download-my-data'],
    ['/settings/data', 'EMPLOYER', '/employer/settings?tab=privacy#download-my-data'],
    ['/settings/data', 'SUPER_ADMIN', '/super-admin/settings'],
    ['/settings/unknown', 'EMPLOYER', '/employer/settings'],
    ['/profile', 'CANDIDATE', '/candidate/profile'],
    ['/profile/documents', 'CANDIDATE', '/candidate/verification'],
    ['/profile', 'EMPLOYER', '/employer/profile'],
    ['/profile/documents', 'EMPLOYER', '/employer/verification'],
    ['/profile', 'ADMIN', '/admin/settings'],
    ['/profile/documents', 'SUPER_ADMIN', '/super-admin/settings'],
  ])('%s for %s opens %s', (path, role, expected) => {
    expect(accountLinkTarget(path, role)).toBe(expected);
  });

  it('has no page for an unknown role', () => {
    expect(accountLinkTarget('/settings', 'VENDOR')).toBeNull();
  });
});
