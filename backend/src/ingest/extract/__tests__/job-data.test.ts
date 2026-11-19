/**
 * Jobs in the data a careers site loads itself (19 Nov 2026): its own JSON
 * (Berger Paints' `/api/career`), a WordPress content type of jobs, JSON in
 * its page. Lists that aren't jobs (offices, testimonials) stay out.
 */
import { isJobLike, jobsInJson, jsonInPage, postingFromData } from '../job-data';

/** Berger Paints' /api/career on 19 Nov 2026 (two of its ten rows) */
const BERGER = [
  {
    REQUISITION_TITLE: 'Sales Officer',
    OPENINGS: 2,
    RECRUITING_TYPE: 'Professional',
    ORGANIZATION: 'Berger Paints India Limited',
    PRIMARY_POSTING_LOCATION: 'Kolkata',
    DEPARTMENT: 'Sales',
    DESIGNATION: 'Officer',
    JOB_IDENTIFICATION: '1234',
    JOB_POSTING_DATE: '2026-11-03',
    JOB_SCHEDULE: 'Full time',
  },
  {
    REQUISITION_TITLE: 'Plant Chemist',
    OPENINGS: 1,
    PRIMARY_POSTING_LOCATION: 'Hindupur',
    JOB_IDENTIFICATION: '1240',
    JOB_POSTING_DATE: '2026-11-10',
  },
];

/** A WordPress job post type (the WP Job Openings plugin) */
const WP_JOBS = [
  {
    id: 812,
    date: '2026-11-12T10:00:00',
    link: 'https://www.gicindia.com/jobs/sales-engineer-madurai/',
    title: { rendered: 'Sales Engineer (Madurai)' },
    content: { rendered: '<p>Sell compressors to industrial buyers.</p>' },
    type: 'awsm_job_openings',
  },
  {
    id: 813,
    date: '2026-11-10T10:00:00',
    link: 'https://www.gicindia.com/jobs/regional-head/',
    title: { rendered: 'Regional Head &#8211; Exports' },
    content: { rendered: '<p>Lead exports.</p>' },
    type: 'awsm_job_openings',
  },
];

describe('isJobLike', () => {
  it('takes a site’s own job rows, whatever their keys are called', () => {
    expect(BERGER.every((row) => isJobLike(row))).toBe(true);
  });

  it('keeps out offices and testimonials, even on a careers page', () => {
    expect(isJobLike({ name: 'Pune', city: 'Pune', address: 'Baner Road' }, true)).toBe(false);
    expect(
      isJobLike(
        { id: 3, name: 'Priya Sharma', designation: 'Senior Engineer', quote: 'Great place' },
        false
      )
    ).toBe(false);
    expect(
      isJobLike({ title: 'Careers', body: 'Join us', id: 1, created: '2026-01-01' }, true)
    ).toBe(false);
  });

  it('takes every titled item of a content type of jobs', () => {
    expect(WP_JOBS.every((post) => isJobLike(post, true, true))).toBe(true);
  });
});

describe('jobsInJson', () => {
  it('finds the job list wherever it is in the data', () => {
    const found = jobsInJson({
      props: { pageProps: { footer: [{ name: 'Home' }], data: BERGER } },
    });
    expect(found?.path).toBe('$.props.pageProps.data');
    expect(found?.items).toHaveLength(2);
  });

  it('finds none in data that holds no jobs', () => {
    expect(
      jobsInJson({ offices: [{ name: 'Pune', city: 'Pune' }], menu: ['Home', 'About'] })
    ).toBeNull();
  });
});

describe('postingFromData', () => {
  it('maps a row to a JobPosting: its place, date, id, and the listing page as its address', () => {
    const posting = postingFromData(BERGER[0]!, 'https://www.bergerpaints.com/career');
    expect(posting).toMatchObject({
      '@type': 'JobPosting',
      title: 'Sales Officer',
      url: 'https://www.bergerpaints.com/career#job-1234',
      identifier: { value: 'bergerpaints.com|1234' },
      jobLocation: [{ address: { addressLocality: 'Kolkata' } }],
      employmentType: 'Full time',
      occupationalCategory: 'Sales',
    });
    expect(String(posting.datePosted)).toMatch(/^2026-11-03/);
  });

  it('keeps a WordPress job’s own page and decodes its title', () => {
    const posting = postingFromData(WP_JOBS[1]!, 'https://www.gicindia.com/careers/');
    expect(posting.title).toBe('Regional Head – Exports');
    expect(posting.url).toBe('https://www.gicindia.com/jobs/regional-head/');
    expect(posting.description).toBe('<p>Lead exports.</p>');
  });
});

describe('jsonInPage', () => {
  it('reads Next.js data and a state object a page writes into itself', () => {
    const html = `<html><body>
      <script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { jobs: BERGER } } })}</script>
      <script>window.__INITIAL_STATE__ = ${JSON.stringify({ careers: { openings: WP_JOBS } })};</script>
    </body></html>`;
    const blocks = jsonInPage(html);
    expect(blocks).toHaveLength(2);
    expect(jobsInJson(blocks[0])?.items).toHaveLength(2);
  });
});
