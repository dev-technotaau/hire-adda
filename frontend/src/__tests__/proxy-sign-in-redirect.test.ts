/** @jest-environment node */
import { NextRequest } from 'next/server';

jest.mock('@/lib/page-cache', () => ({
  answerFromPageCache: async () => null,
  isPageCacheFill: () => false,
  PLACEHOLDER_NONCE: 'aGEtcGFnZS1jYWNoZS0wMDAwLW5vbmNlLXBsYWNlaG9sZGVy',
}));

import { proxy } from '@/proxy';

/**
 * Signing in comes back to the whole address (22 Dec 2026): the proxy kept
 * the path only, so `?action=apply` and a search's filters were dropped.
 */
const token = (role: string) =>
  `x.${Buffer.from(JSON.stringify({ role, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.y`;
const visit = async (path: string, role?: string) => {
  const res = await proxy(
    new NextRequest(`https://hireadda.in${path}`, {
      headers: role ? { cookie: `ha_access_token=${token(role)}` } : {},
    }),
  );
  const to = res.headers.get('location');
  return to ? new URL(to) : null;
};

describe('signed out', () => {
  it('signs in at the section’s own page, then opens the whole address', async () => {
    const to = await visit('/candidate/jobs/j1?action=apply');
    expect(to?.pathname).toBe('/auth/login/candidate');
    expect(to?.searchParams.get('redirect')).toBe('/candidate/jobs/j1?action=apply');
  });

  it('keeps a search’s filters', async () => {
    const to = await visit('/candidate/jobs?keyword=sales&location=Pune&action=save_search');
    expect(to?.searchParams.get('redirect')).toBe(
      '/candidate/jobs?keyword=sales&location=Pune&action=save_search',
    );
  });

  it('does the same for the notifications page and the account links in emails', async () => {
    for (const path of ['/notifications?tab=jobs', '/settings?section=security']) {
      expect((await visit(path))?.searchParams.get('redirect')).toBe(path);
    }
  });
});

describe('already signed in, on a sign-in page', () => {
  it('opens the page the sign-in was for', async () => {
    const to = await visit(
      `/auth/login/candidate?redirect=${encodeURIComponent('/candidate/jobs/j1?action=save')}`,
      'CANDIDATE',
    );
    expect(`${to?.pathname}${to?.search}`).toBe('/candidate/jobs/j1?action=save');
  });

  it('opens the dashboard when there is none, or it isn’t a page of this site', async () => {
    expect((await visit('/auth/login/candidate', 'CANDIDATE'))?.pathname).toBe('/candidate');
    for (const elsewhere of ['https://evil.example/x', '//evil.example/x']) {
      const to = await visit(
        `/auth/login/candidate?redirect=${encodeURIComponent(elsewhere)}`,
        'CANDIDATE',
      );
      expect(to?.href).toBe('https://hireadda.in/candidate');
    }
  });

  it('never goes round to another sign-in page', async () => {
    const to = await visit('/auth/login?redirect=%2Fauth%2Fregister%2Fcandidate', 'EMPLOYER');
    expect(to?.pathname).toBe('/employer');
  });
});

it('sends another role on to its own dashboard', async () => {
  expect((await visit('/candidate/jobs/j1?action=apply', 'EMPLOYER'))?.pathname).toBe('/employer');
});
