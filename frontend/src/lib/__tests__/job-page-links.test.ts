/**
 * A job page's and a landing page's links to the landing pages around them
 * (lib/job-landings.ts, 5 Dec 2026): a job's breadcrumbs, location link and
 * pages to browse; a landing page's place hierarchy and breadcrumbs.
 */
jest.mock('next/navigation', () => ({ unstable_rethrow: jest.fn() }));

import { jobPageLinks, landingTrail, relatedLandings, type JobLanding } from '../job-landings';
import { parseJobSearchSlug } from '../job-slug-resolver';

const place = (city: string, kind: 'city' | 'district' | 'state' = 'city'): JobLanding => ({
  path: `/jobs/in/${city}`,
  kind,
  city,
  place: kind,
  count: 10,
});
const roleIn = (role: string, city: string, level: 'city' | 'state' = 'city'): JobLanding => ({
  path: `/jobs/${role}-jobs-in-${city}`,
  kind: 'role-city',
  role,
  city,
  place: level,
  count: 5,
});

describe('a job page’s links', () => {
  const landings = {
    home: place('pune'),
    places: [place('pune'), place('pune-district', 'district'), place('maharashtra', 'state')],
    roles: [
      roleIn('sales-manager', 'pune'),
      { path: '/jobs/sales-manager-jobs', kind: 'role' as const, role: 'sales-manager', count: 40 },
    ],
    company: [
      {
        path: '/companies/acme/jobs',
        kind: 'company' as const,
        company: 'acme',
        name: 'Acme',
        count: 3,
      },
    ],
  };

  it('trails from its place to its role there, and links its place', () => {
    const links = jobPageLinks(landings, 'Acme');
    expect(links.trail).toEqual([
      { name: 'Jobs in Pune', href: '/jobs/in/pune' },
      { name: 'Sales Manager Jobs in Pune', href: '/jobs/sales-manager-jobs-in-pune' },
    ]);
    expect(links.placeHref).toBe('/jobs/in/pune');
  });

  it('offers its role’s, its area’s and its company’s pages to browse', () => {
    expect(jobPageLinks(landings, 'Acme').groups.map((g) => g.heading)).toEqual([
      'Jobs like this',
      'Jobs in this area',
      'More jobs at Acme',
    ]);
  });

  it('names its category pages and its facts’ pages (5 Dec 2026)', () => {
    const links = jobPageLinks(
      {
        ...landings,
        curated: [
          { path: '/jobs/category/sales', label: 'Sales Jobs' },
          { path: '/jobs/walk-in-jobs', label: 'Walk-in Jobs' },
        ],
        curatedPlaces: [roleIn('sales', 'pune')],
        factPages: { functionalArea: '/jobs/category/sales', role: '/jobs/sales-manager-jobs' },
      },
      'Acme',
    );
    expect(links.groups.find((g) => g.heading === 'Job categories')?.links).toEqual([
      { href: '/jobs/category/sales', label: 'Sales Jobs' },
      { href: '/jobs/walk-in-jobs', label: 'Walk-in Jobs' },
      { href: '/jobs/sales-jobs-in-pune', label: 'Sales Jobs in Pune' },
    ]);
    expect(links.factHrefs).toEqual({
      functionalArea: '/jobs/category/sales',
      role: '/jobs/sales-manager-jobs',
    });
  });

  it('has its role across India in its trail when its place has no page', () => {
    const links = jobPageLinks({ ...landings, home: null }, 'Acme');
    expect(links.trail).toEqual([{ name: 'Sales Manager Jobs', href: '/jobs/sales-manager-jobs' }]);
    expect(links.placeHref).toBeNull();
  });

  it('is nothing from an API that doesn’t say', () => {
    expect(jobPageLinks(undefined)).toEqual({
      trail: [],
      placeHref: null,
      groups: [],
      factHrefs: {},
    });
  });
});

describe('a landing page’s place hierarchy', () => {
  it('trails from the widest place to the page’s own place', () => {
    const match = parseJobSearchSlug(['sales-manager-jobs-in-pune']);
    const self = '/jobs/sales-manager-jobs-in-pune';
    const parents = [
      place('pune-district', 'district'),
      roleIn('sales-manager', 'pune-district'),
      place('maharashtra', 'state'),
    ];
    expect(landingTrail(match, [place('pune'), ...parents], parents, self)).toEqual([
      { name: 'Jobs in Maharashtra', href: '/jobs/in/maharashtra' },
      { name: 'Jobs in Pune District', href: '/jobs/in/pune-district' },
      { name: 'Jobs in Pune', href: '/jobs/in/pune' },
    ]);
  });

  it('groups the places above a state’s page and inside it', () => {
    const match = parseJobSearchSlug(['in', 'maharashtra']);
    const groups = relatedLandings(
      match,
      [place('maharashtra', 'state')],
      '/jobs/in/maharashtra',
      12,
      {
        parents: [],
        children: [place('pune'), place('thane')],
      },
    );
    expect(groups.find((g) => g.heading === 'Places in Maharashtra')?.links).toEqual([
      { href: '/jobs/in/pune', label: 'Jobs in Pune' },
      { href: '/jobs/in/thane', label: 'Jobs in Thane' },
    ]);
  });

  it('has no trail for a page about no place', () => {
    expect(
      landingTrail(parseJobSearchSlug(['sales-manager-jobs']), [], [], '/jobs/sales-manager-jobs'),
    ).toEqual([]);
  });
});
