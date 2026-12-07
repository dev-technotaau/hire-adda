/** @jest-environment node */
import { eligibility, groupFor, parseGroups, parseHosts, type PageRequest } from '../policy';

const ALL = parseGroups('all');
const HOSTS = parseHosts(undefined);

function req(
  url: string,
  over: Partial<PageRequest> = {},
  headers: string[] = [],
  cookies: string[] = [],
): PageRequest {
  const u = new URL(url, 'https://hireadda.in');
  return {
    method: 'GET',
    host: u.host,
    pathname: u.pathname,
    searchParams: u.searchParams,
    hasHeader: (n) => headers.includes(n),
    hasCookie: (n) => cookies.includes(n),
    ...over,
  };
}

describe('groupFor', () => {
  it.each([
    ['/', 'home'],
    ['/jobs', 'jobs'],
    ['/jobs/sales-jobs-in-pune', 'jobs'],
    ['/companies', 'companies'],
    ['/companies/acme', 'companies'],
    ['/companies/acme/reviews', 'companies'],
    ['/company/123', 'companies'],
    ['/about', 'static'],
    ['/pricing', 'static'],
  ])('%s → %s', (path, group) => {
    expect(groupFor(path)).toBe(group);
  });

  it.each([
    '/companies/acme/claim',
    '/community',
    '/candidate',
    '/auth/login',
    '/notifications',
    '/jobsearch',
  ])('never caches %s', (path) => {
    expect(groupFor(path)).toBeNull();
  });
});

describe('eligibility', () => {
  it('keys by host, path and the remaining query in a fixed order', () => {
    const a = eligibility(req('/jobs?page=2&city=pune&utm_source=x&gclid=1'), ALL, HOSTS);
    const b = eligibility(req('/jobs?city=pune&page=2'), ALL, HOSTS);
    expect(a).toMatchObject({
      cacheable: true,
      key: 'hireadda.in/jobs?city=pune&page=2',
      renderSearch: '?city=pune&page=2',
    });
    expect(b).toEqual(a);
  });

  it('gives each group its lifetime', () => {
    expect(eligibility(req('/'), ALL, HOSTS)).toMatchObject({ group: 'home', ttlSeconds: 120 });
    expect(eligibility(req('/companies/acme'), ALL, HOSTS)).toMatchObject({ ttlSeconds: 900 });
    expect(eligibility(req('/about'), ALL, HOSTS)).toMatchObject({ ttlSeconds: 3600 });
  });

  it.each([
    ['a POST', req('/jobs', { method: 'POST' }), 'method'],
    ['HEAD', req('/jobs', { method: 'HEAD' }), 'method'],
    ['another host', req('/jobs', { host: 'www.hireadda.in' }), 'host'],
    ['an RSC navigation', req('/jobs', {}, ['rsc']), 'not-a-page'],
    ['a router prefetch', req('/jobs', {}, ['next-router-prefetch']), 'not-a-page'],
    ['a range request', req('/jobs', {}, ['range']), 'not-a-page'],
    ['_rsc in the query', req('/jobs?_rsc=abc'), 'not-a-page'],
    ['a heatmap preview', req('/?ha_heatmap=1'), 'heatmap'],
    ['a free-text search', req('/jobs?q=driver'), 'search'],
    ['draft mode', req('/jobs', {}, [], ['__prerender_bypass']), 'draft'],
    ['too many parameters', req('/jobs?a=1&b=2&c=3&d=4&e=5&f=6&g=7&h=8&i=9'), 'params'],
    ['a dashboard', req('/candidate/profile'), 'route'],
  ])('bypasses %s', (_label, r, reason) => {
    expect(eligibility(r, ALL, HOSTS)).toEqual({ cacheable: false, reason });
  });

  it('an empty search box is not a search', () => {
    expect(eligibility(req('/jobs?q='), ALL, HOSTS)).toMatchObject({
      cacheable: true,
      key: 'hireadda.in/jobs?q=',
    });
  });

  it('only switched-on groups are cached', () => {
    expect(eligibility(req('/jobs'), parseGroups('home,static'), HOSTS)).toEqual({
      cacheable: false,
      reason: 'group-off',
    });
    expect(eligibility(req('/'), parseGroups('home,static'), HOSTS)).toMatchObject({
      cacheable: true,
    });
  });

  it('ignores the port in the host', () => {
    expect(eligibility(req('/', { host: 'hireadda.in:443' }), ALL, HOSTS)).toMatchObject({
      key: 'hireadda.in/',
    });
  });
});

describe('parse helpers', () => {
  it('reads groups and hosts', () => {
    expect([...parseGroups('jobs, Home ,nope')].sort()).toEqual(['home', 'jobs']);
    expect(parseGroups('').size).toBe(0);
    expect([...parseHosts('hireadda.in, WWW.hireadda.in')]).toEqual([
      'hireadda.in',
      'www.hireadda.in',
    ]);
  });
});
