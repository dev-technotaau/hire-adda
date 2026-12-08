/** @jest-environment node */
/**
 * Where the site's listing pages live and what they're called
 * (lib/site-pages.ts, 8 Dec 2026): one copy, shared by the pages, the sitemap
 * and the search for AI agents, which the older modules hand out unchanged.
 */
import { nameToAddress as fromLandingNames } from '@/lib/company-landing-names';
import { vendorPlaceSlug as fromSiteLists } from '@/lib/site-lists';
import {
  companyJobsLabel as labelFromJobLandings,
  landingLabel as landingFromJobLandings,
} from '@/lib/job-landings';
import {
  companyJobsLabel,
  curatedSlugToPath,
  landingLabel,
  nameToAddress,
  vendorPlaceSlug,
} from '@/lib/site-pages';

it('is the one copy the older modules hand out', () => {
  expect(fromLandingNames).toBe(nameToAddress);
  expect(fromSiteLists).toBe(vendorPlaceSlug);
  expect(labelFromJobLandings).toBe(companyJobsLabel);
  expect(landingFromJobLandings).toBe(landingLabel);
});

it('addresses each curated type as the sitemap lists it', () => {
  expect(
    [
      ['jobs-in-pune', 'JOB_LOCATION'],
      ['it-jobs', 'JOB_CATEGORY'],
      ['dept-finance-jobs', 'JOB_DEPARTMENT'],
      ['graduate-jobs', 'JOB_QUALIFICATION'],
      ['remote-jobs', 'JOB_DEMAND'],
      ['design-creative-jobs', 'JOB_COLLECTION'],
      ['companies-startups', 'COMPANY_CATEGORY'],
      ['top-mncs', 'COMPANY_COLLECTION'],
      ['companies-in-pune', 'COMPANY_LOCATION'],
      ['companies-industry-banking', 'COMPANY_INDUSTRY'],
      ['anything', 'SOMETHING_ELSE'],
    ].map(([slug, type]) => curatedSlugToPath(slug, type)),
  ).toEqual([
    '/jobs/in/pune',
    '/jobs/category/it',
    '/jobs/department/finance',
    '/jobs/qualification/graduate',
    '/jobs/remote-jobs',
    '/jobs/collection/design-creative-jobs',
    '/companies/category/startups',
    '/companies/collection/top-mncs',
    '/companies/in/pune',
    '/companies/industry/banking',
    null,
  ]);
});

it('makes addresses from names, and reads place names back', () => {
  expect(nameToAddress('Oil & Energy')).toBe('oil-and-energy');
  expect(nameToAddress('Bhubaneswar, Odisha')).toBe('bhubaneswar-odisha');
  expect(nameToAddress('&')).toBeNull();
  expect(vendorPlaceSlug('Pune District')).toBe('pune-district');
  expect(vendorPlaceSlug('Bhubaneswar, Odisha')).toBeNull();
});

it('titles a landing page as the page does', () => {
  expect(companyJobsLabel('Acme')).toBe('Acme Jobs');
  expect(
    landingLabel('/companies/acme/jobs/in/pune', {
      kind: 'company',
      company: 'acme',
      name: 'Acme',
      city: 'pune',
    }),
  ).toBe('Acme Jobs in Pune');
  expect(landingLabel('/jobs/python-developer-jobs-in-pune')).toMatch(/Python Developer/);
});
