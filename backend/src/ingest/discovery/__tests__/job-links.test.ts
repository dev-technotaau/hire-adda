/**
 * Job pages a careers listing links to (19 Nov 2026): the links that read as
 * one job's page, inside the board's reach, and the links to more of the
 * listing.
 */
import { inScope, jobLinks, looksLikeJobUrl } from '../job-links';

describe('inScope', () => {
  it('keeps a host board to its host, and a path board under its path', () => {
    expect(
      inScope('https://careers.asianpaints.com/job/Mumbai/123/', {
        host: 'careers.asianpaints.com',
      })
    ).toBe(true);
    expect(
      inScope('https://www.asianpaints.com/careers', { host: 'careers.asianpaints.com' })
    ).toBe(false);
    const jobvite = { host: 'jobs.jobvite.com', pathPrefix: '/aryaka/' };
    expect(inScope('https://jobs.jobvite.com/aryaka/job/oAbC123', jobvite)).toBe(true);
    expect(inScope('https://jobs.jobvite.com/other/job/oAbC123', jobvite)).toBe(false);
  });

  it('lets a domain board reach every host of the domain, and nothing else', () => {
    expect(inScope('https://jobs.bergerpaints.com/x', { domain: 'bergerpaints.com' })).toBe(true);
    expect(inScope('https://www.bergerpaints.com/career', { domain: 'bergerpaints.com' })).toBe(
      true
    );
    expect(inScope('https://bergerpaints.example.com/', { domain: 'bergerpaints.com' })).toBe(
      false
    );
    expect(inScope('mailto:hr@bergerpaints.com', { domain: 'bergerpaints.com' })).toBe(false);
  });
});

describe('looksLikeJobUrl', () => {
  it.each([
    ['https://kgsomani.com/openings/23', true],
    ['https://www.indswiftgroup.com/careers/territory-business-manager/', true],
    ['https://acme.icims.com/jobs/30891/director%2c-solutions-engineering/job', true],
    ['https://3scsolution.keka.com/careers/jobdetails/167182', true],
    ['https://jobs.jobvite.com/aryaka/job/oAbC123', true],
    ['https://example.com/job-details?jobId=4411', true],
    ['https://example.com/careers/', false],
    ['https://example.com/careers/benefits', false],
    ['https://example.com/careers/life-at-example', false],
    ['https://example.com/careers/why-join-us', false],
    ['https://example.com/jobs/search', false],
    ['https://example.com/about-us', false],
  ])('%s → %s', (url, expected) => {
    expect(looksLikeJobUrl(url)).toBe(expected);
  });
});

describe('jobLinks', () => {
  const listing = `<html><body>
    <nav><a href="/">Home</a><a href="/careers/">Careers</a><a href="/careers/life-at-acme">Life at Acme</a></nav>
    <ul>
      <li><a href="/careers/sales-officer-mumbai">Sales Officer, Mumbai</a> <a href="/careers/sales-officer-mumbai">Apply</a></li>
      <li><a href="/careers/plant-chemist">Plant Chemist</a></li>
      <li><a href="https://www.acme.com/careers/data-analyst-1234#apply">View</a></li>
      <li><a href="https://naukri.com/job-listings-acme-123">On Naukri</a></li>
    </ul>
    <a href="/careers/?page=2">Next</a>
    <a href="mailto:hr@acme.com">Send your CV</a>
  </body></html>`;

  it('finds the job pages and the next page, inside the board', () => {
    const found = jobLinks(listing, 'https://www.acme.com/careers/', { domain: 'acme.com' });
    expect(found.jobs).toEqual([
      'https://www.acme.com/careers/sales-officer-mumbai',
      'https://www.acme.com/careers/plant-chemist',
      'https://www.acme.com/careers/data-analyst-1234',
    ]);
    expect(found.more).toEqual(['https://www.acme.com/careers/?page=2']);
  });

  it('finds nothing outside the board', () => {
    const found = jobLinks(listing, 'https://www.acme.com/careers/', { host: 'careers.acme.com' });
    expect(found.jobs).toEqual([]);
  });
});
