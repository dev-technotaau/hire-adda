/**
 * Pages at their Markdown addresses (lib/agent/markdown-alias.ts, 9 Dec 2026):
 * the llms.txt proposal's .md convention, which page each address names, and
 * which pages have a copy worth naming.
 */
import { hasMarkdownCopy, markdownAliasOf, markdownAliasTarget } from '../markdown-alias';

describe('markdownAliasTarget', () => {
  it.each([
    ['/about.md', '/about'],
    ['/jobs/in/pune.md', '/jobs/in/pune'],
    ['/index.html.md', '/'],
    ['/index.md', '/'],
    ['/jobs/index.html.md', '/jobs'],
    ['/companies/acme/jobs.md', '/companies/acme/jobs'],
  ])('%s is the Markdown of %s', (address, page) => {
    expect(markdownAliasTarget(address)).toBe(page);
  });

  it.each([
    '/about',
    '/robots.txt.md',
    '/.well-known/security.txt.md',
    '/about.md.md',
    '/api/v1/jobs.md',
    '/api.md',
    '/_next/static/x.md',
    '/monitoring.md',
    '//evil.example.md',
    `/${'a'.repeat(2050)}.md`,
  ])('%s names no page', (address) => {
    expect(markdownAliasTarget(address)).toBeNull();
  });
});

describe('markdownAliasOf', () => {
  it('gives the home page the proposal’s /index.html.md, and the rest their path with .md', () => {
    expect(markdownAliasOf('/')).toBe('/index.html.md');
    expect(markdownAliasOf('/about')).toBe('/about.md');
    expect(markdownAliasOf('/jobs/in/pune/')).toBe('/jobs/in/pune.md');
  });

  it('round-trips with markdownAliasTarget', () => {
    for (const page of ['/', '/about', '/jobs/python-developer-jobs-in-pune', '/companies/acme']) {
      expect(markdownAliasTarget(markdownAliasOf(page))).toBe(page);
    }
  });
});

describe('hasMarkdownCopy', () => {
  it.each([
    '/',
    '/about',
    '/jobs',
    '/jobs/in/pune',
    '/companies/acme',
    '/billing/quote',
    '/vendors',
  ])('%s has one', (page) => expect(hasMarkdownCopy(page)).toBe(true));

  it.each([
    '/candidate',
    '/candidate/profile',
    '/employer/jobs',
    '/admin',
    '/super-admin/users',
    '/billing/plans',
    '/auth/login',
    '/auth',
    '/notifications',
    '/support/ticket/abc',
    '/go/abc',
    '/share',
    '/api/v1/jobs',
    '/robots.txt',
    'about',
  ])('%s has none (signed in, a one-off link, a sign-in page or a file)', (page) => {
    expect(hasMarkdownCopy(page)).toBe(false);
  });
});
