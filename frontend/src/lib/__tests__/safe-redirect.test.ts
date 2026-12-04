/**
 * Post-login redirects (lib/safe-redirect.ts): only a page on this site, so
 * `?redirect=` can't bounce a freshly signed-in user to another site.
 */
import { safeRedirectPath, withRedirect } from '../safe-redirect';

describe('safeRedirectPath', () => {
  it.each([
    ['/candidate/jobs', '/candidate/jobs'],
    [
      '/go/job/9b2f1a3c-1d2e-4f5a-8b9c-0d1e2f3a4b5c?surface=detail',
      '/go/job/9b2f1a3c-1d2e-4f5a-8b9c-0d1e2f3a4b5c?surface=detail',
    ],
    ['/jobs/react-developer-a1b2c3d4#apply', '/jobs/react-developer-a1b2c3d4#apply'],
    ['  /employer  ', '/employer'],
  ])('keeps %s', (raw, expected) => {
    expect(safeRedirectPath(raw)).toBe(expected);
  });

  it.each([
    'https://evil.example/login',
    '//evil.example',
    '/\\evil.example',
    '/\t/evil.example',
    'javascript:alert(1)',
    'candidate/jobs',
    '',
    null,
    undefined,
  ])('refuses %p', (raw) => {
    expect(safeRedirectPath(raw)).toBeNull();
  });
});

describe('withRedirect', () => {
  it('adds the page to open afterwards', () => {
    expect(withRedirect('/auth/login/candidate', '/candidate/settings?tab=privacy')).toBe(
      '/auth/login/candidate?redirect=%2Fcandidate%2Fsettings%3Ftab%3Dprivacy',
    );
  });

  it.each(['https://evil.example', '//evil.example', '', null])('leaves out %p', (page) => {
    expect(withRedirect('/auth/register/employer', page)).toBe('/auth/register/employer');
  });
});
