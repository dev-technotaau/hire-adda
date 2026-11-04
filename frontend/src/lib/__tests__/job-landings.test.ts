import {
  companyJobsLabel,
  landingLabel,
  listedOrUnknown,
  relatedCompanyLandings,
  relatedLandings,
  type JobLanding,
} from '../job-landings';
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

describe('places above a city, experience and companies', () => {
  const wider: JobLanding[] = [
    {
      path: '/jobs/in/maharashtra',
      kind: 'state',
      city: 'maharashtra',
      place: 'state',
      count: 900,
    },
    { path: '/jobs/in/karnataka', kind: 'state', city: 'karnataka', place: 'state', count: 800 },
    { path: '/jobs/in/pune', kind: 'city', city: 'pune', place: 'city', count: 300 },
    {
      path: '/jobs/jobs-for-5-years-experience-in-maharashtra',
      kind: 'experience',
      years: 5,
      city: 'maharashtra',
      place: 'state',
      count: 200,
    },
    {
      path: '/jobs/jobs-for-2-years-experience-in-maharashtra',
      kind: 'experience',
      years: 2,
      city: 'maharashtra',
      place: 'state',
      count: 300,
    },
    {
      path: '/companies/acme/jobs/in/maharashtra',
      kind: 'company',
      company: 'acme',
      name: 'Acme',
      city: 'maharashtra',
      place: 'state',
      count: 12,
    },
  ];

  it('links a state page to its levels of experience, its companies and other states', () => {
    const groups = relatedLandings(match('/jobs/in/maharashtra'), wider, '/jobs/in/maharashtra');
    expect(hrefs(groups)).toEqual({
      'Jobs in Maharashtra by experience': [
        '/jobs/jobs-for-2-years-experience-in-maharashtra',
        '/jobs/jobs-for-5-years-experience-in-maharashtra',
      ],
      'Companies hiring in Maharashtra': ['/companies/acme/jobs/in/maharashtra'],
      'Jobs in other states': ['/jobs/in/karnataka'],
    });
    expect(groups[1].links[0].label).toBe('Acme Jobs in Maharashtra');
  });

  it('links a level of experience to the others in the same place', () => {
    const self = '/jobs/jobs-for-5-years-experience-in-maharashtra';
    const groups = relatedLandings(match(self), wider, self);
    expect(hrefs(groups)).toEqual({
      'Other levels of experience in Maharashtra': [
        '/jobs/jobs-for-2-years-experience-in-maharashtra',
      ],
      'Also browse': ['/jobs/in/maharashtra'],
    });
  });

  it('reads a district or a state page as listed when the catalogue lists it', () => {
    expect(listedOrUnknown(true)).toBe(true);
    expect(listedOrUnknown(false)).toBe(false);
    // Not knowing (no catalogue yet, no answer) takes no page out of the index.
    expect(listedOrUnknown(null)).toBe(true);
  });
});

describe('a company by role and by place', () => {
  const acme: JobLanding[] = [
    { path: '/companies/acme/jobs', kind: 'company', company: 'acme', name: 'Acme', count: 30 },
    {
      path: '/companies/acme/jobs/in/pune',
      kind: 'company',
      company: 'acme',
      name: 'Acme',
      city: 'pune',
      place: 'city',
      count: 12,
    },
    {
      path: '/companies/acme/jobs/software-engineer-jobs',
      kind: 'company',
      company: 'acme',
      name: 'Acme',
      role: 'software-engineer',
      count: 9,
    },
    {
      path: '/companies/acme/jobs/software-engineer-jobs-in-pune',
      kind: 'company',
      company: 'acme',
      name: 'Acme',
      role: 'software-engineer',
      city: 'pune',
      place: 'city',
      count: 4,
    },
    { path: '/jobs/in/pune', kind: 'city', city: 'pune', place: 'city', count: 300 },
  ];

  it('names a company page by its role and place', () => {
    expect(landingLabel(acme[3].path, acme[3])).toBe('Acme Software Engineer Jobs in Pune');
    expect(companyJobsLabel('Acme', 'dept-finance', null)).toBe('Acme Finance Department Jobs');
    expect(companyJobsLabel('Acme', null, 'pune-district')).toBe('Acme Jobs in Pune District');
  });

  it('links a company role page to the role elsewhere, the other roles and the company', () => {
    const self = '/companies/acme/jobs/software-engineer-jobs';
    const groups = relatedCompanyLandings('acme', 'Acme', 'software-engineer', null, acme, self);
    expect(hrefs(groups)).toEqual({
      'Acme Software Engineer jobs by place': [
        '/companies/acme/jobs/software-engineer-jobs-in-pune',
      ],
      'Acme jobs by place': ['/companies/acme/jobs/in/pune'],
      'Acme jobs across India': ['/companies/acme/jobs'],
    });
  });
});
