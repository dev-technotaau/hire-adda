import { landingLabel, relatedLandings, type JobLanding } from '../job-landings';
import { parseJobSearchSlug } from '../job-slug-resolver';

const landings: JobLanding[] = [
  { path: '/jobs/in/pune', kind: 'city', city: 'pune', count: 300 },
  { path: '/jobs/in/thane', kind: 'city', city: 'thane', count: 82 },
  { path: '/jobs/it-jobs-in-pune', kind: 'role-city', role: 'it', city: 'pune', count: 120 },
  { path: '/jobs/it-jobs-in-thane', kind: 'role-city', role: 'it', city: 'thane', count: 9 },
  { path: '/jobs/sales-jobs-in-pune', kind: 'role-city', role: 'sales', city: 'pune', count: 40 },
  {
    path: '/jobs/it-jobs-for-5-years-experience',
    kind: 'role-experience',
    role: 'it',
    years: 5,
    count: 60,
  },
  {
    path: '/jobs/it-jobs-for-2-years-experience',
    kind: 'role-experience',
    role: 'it',
    years: 2,
    count: 80,
  },
  {
    path: '/jobs/relationship-manager-jobs',
    kind: 'role',
    role: 'relationship-manager',
    count: 204,
  },
];

const match = (path: string) => parseJobSearchSlug(path.replace(/^\/jobs\//, '').split('/'));
const hrefs = (groups: ReturnType<typeof relatedLandings>) =>
  Object.fromEntries(groups.map((g) => [g.heading, g.links.map((l) => l.href)]));

describe('landingLabel', () => {
  it('reads as the page’s own heading', () => {
    expect(landingLabel('/jobs/it-jobs-in-pune')).toBe('IT Jobs in Pune');
    expect(landingLabel('/jobs/in/navi-mumbai')).toBe('Jobs in Navi Mumbai');
    expect(landingLabel('/jobs/relationship-manager-jobs')).toBe('Relationship Manager Jobs');
    expect(landingLabel('/jobs/it-jobs-for-2-years-experience')).toBe(
      'IT Jobs for 2+ Years Experience',
    );
  });
});

describe('relatedLandings', () => {
  it('links a role in a city to the role elsewhere and to other roles there', () => {
    const groups = relatedLandings(
      match('/jobs/it-jobs-in-pune'),
      landings,
      '/jobs/it-jobs-in-pune',
    );
    expect(hrefs(groups)).toEqual({
      'IT jobs in other cities': ['/jobs/it-jobs-in-thane'],
      'More jobs in Pune': ['/jobs/sales-jobs-in-pune'],
      'Also browse': ['/jobs/in/pune'],
    });
  });

  it('links a category page to its cities and its levels of experience', () => {
    const groups = relatedLandings(match('/jobs/category/it'), landings, '/jobs/category/it');
    expect(hrefs(groups)).toEqual({
      'IT jobs by city': ['/jobs/it-jobs-in-pune', '/jobs/it-jobs-in-thane'],
      'IT jobs by experience': [
        '/jobs/it-jobs-for-2-years-experience',
        '/jobs/it-jobs-for-5-years-experience',
      ],
    });
  });

  it('links a city page to its popular searches and the other cities', () => {
    const groups = relatedLandings(match('/jobs/in/pune'), landings, '/jobs/in/pune');
    expect(hrefs(groups)).toEqual({
      'Popular searches in Pune': ['/jobs/it-jobs-in-pune', '/jobs/sales-jobs-in-pune'],
      'Jobs in other cities': ['/jobs/in/thane'],
    });
  });

  it('links a department page to its cities, under the department’s name', () => {
    const department: JobLanding[] = [
      {
        path: '/jobs/dept-finance-jobs-in-pune',
        kind: 'role-city',
        role: 'dept-finance',
        city: 'pune',
        count: 7,
      },
    ];
    const groups = relatedLandings(
      match('/jobs/department/finance'),
      department,
      '/jobs/department/finance',
    );
    expect(hrefs(groups)).toEqual({
      'Finance Department jobs by city': ['/jobs/dept-finance-jobs-in-pune'],
    });
    expect(groups[0].links[0].label).toBe('Finance Department Jobs in Pune');
  });

  it('gives nothing when the catalogue has no neighbours', () => {
    expect(relatedLandings(match('/jobs/in/pune'), [], '/jobs/in/pune')).toEqual([]);
  });
});
