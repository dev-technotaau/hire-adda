/**
 * A company page's Jobs tab address (lib/company-jobs-tab.ts, 5 Dec 2026),
 * read the same way by the company page's server render and the tab, and a
 * job card's company link (components/jobs/CompanyFilterTrigger.tsx).
 */
import {
  COMPANY_JOBS_PAGE_SIZE,
  companyJobsParams,
  companyJobsQuery,
  sameCompanyJobsQuery,
} from '../company-jobs-tab';
import { jobCompanyHref } from '@/components/jobs/CompanyFilterTrigger';

describe('the Jobs tab’s address', () => {
  it('is page 1 of 10 with no pills by default', () => {
    expect(companyJobsQuery({ tab: 'jobs' })).toEqual({
      filters: {
        jobType: undefined,
        workMode: undefined,
        location: undefined,
        experienceLevel: undefined,
        department: undefined,
      },
      page: 1,
      pageSize: COMPANY_JOBS_PAGE_SIZE,
    });
  });

  it('reads its pills, page and size, and ignores nonsense', () => {
    const q = companyJobsQuery(new URLSearchParams('tab=jobs&workMode=REMOTE&page=3&limit=20'));
    expect(q).toMatchObject({ page: 3, pageSize: 20 });
    expect(q.filters.workMode).toBe('REMOTE');
    expect(companyJobsQuery({ page: 'x', limit: '-4' })).toMatchObject({ page: 1, pageSize: 10 });
  });

  it('knows the same view whatever else the address holds', () => {
    expect(
      sameCompanyJobsQuery(
        companyJobsQuery({ tab: 'jobs', workMode: 'REMOTE' }),
        companyJobsQuery(new URLSearchParams('workMode=REMOTE&utm_source=x')),
      ),
    ).toBe(true);
    expect(
      sameCompanyJobsQuery(companyJobsQuery({ page: '2' }), companyJobsQuery({ page: '3' })),
    ).toBe(false);
  });

  it('asks for only what the address set', () => {
    expect(companyJobsParams(companyJobsQuery({ department: 'Sales', page: '2' }))).toEqual({
      department: 'Sales',
      page: '2',
      limit: '10',
    });
  });
});

describe('a job card’s company link', () => {
  it('links a company whose page is public', () => {
    expect(jobCompanyHref({ company: { slug: 'acme', publicSearchable: true } })).toBe(
      '/companies/acme',
    );
  });

  it('links no hidden company, no company the search didn’t vouch for, and no confidential job', () => {
    expect(jobCompanyHref({ company: { slug: 'acme', publicSearchable: false } })).toBeNull();
    expect(jobCompanyHref({ company: { slug: 'acme' } })).toBeNull();
    expect(
      jobCompanyHref({ isConfidential: true, company: { slug: 'acme', publicSearchable: true } }),
    ).toBeNull();
    expect(jobCompanyHref({ company: { slug: null, publicSearchable: true } })).toBeNull();
  });
});
