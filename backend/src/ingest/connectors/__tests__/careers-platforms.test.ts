/**
 * Careers platforms read through their own public job lists (19 Nov 2026):
 * Keka's jobs widget list and Zoho Recruit's careers page. Fixtures follow
 * what each platform answered on 19 Nov 2026. Freshteam's widget JSON is not
 * one: its robots.txt allows crawlers only its public /jobs pages.
 */
import {
  hasZohoOpenings,
  kekaPortalIdIn,
  kekaRawJobs,
  platformBoardOf,
  platformListUrl,
  readPlatformBoard,
  taleoDescription,
  taleoPortalIn,
  taleoRawJob,
  zohoRawJobs,
} from '../careers-platforms';
import { FetchError, type FetchContext } from '../types';
import type { RawJob } from '../../types';

const KEKA_JOB = {
  id: 167182,
  title: 'Legal Intern',
  description: '<h2>About the Role</h2><div>We are looking for a Legal Intern.</div>',
  departmentIdentifier: 'c0174c31-ec45-4264-80b0-373cb33c59ce',
  departmentName: 'Legal',
  excerpt: 'About the Role We are looking for a Legal Intern.',
  jobLocations: [
    {
      id: 1491,
      name: 'Gurgaon',
      city: 'Gurgaon',
      state: 'HR',
      countryCode: 'IN',
      countryName: 'India',
    },
  ],
  jobType: 2,
  experience: '0-1',
  jobNumber: '3SC1393TA',
  salaryRange: { currency: 'INR', salaryPeriod: 0, cultureInfo: 'en-IN' },
  publishedOn: '2026-10-27T11:12:19.997Z',
  skillNames: ['Contract Drafting', 'Analytical Thinking'],
};

/** Zoho writes its JSON into the page with quotes as &#34; */
const zohoJson = (value: unknown) => JSON.stringify(value).replace(/"/g, '&#34;');
const ZOHO_PAGE = `<html><body>
<input type="hidden" id="meta" value="${zohoJson({
  sections: [{ fields: [{ api_name: 'Job_Opening_Name', field_label: 'Posting Title' }] }],
})}">
<input type="hidden" id="jobs" value="${zohoJson([
  {
    id: '115238000004557150',
    Job_Opening_Name: 'Customer Growth Associate',
    Posting_Title: 'Customer Growth Associate',
    Job_Type: 'Full time',
    City: 'Kochi',
    State: 'Kerala',
    Country: 'India',
    Publish: true,
    Date_Opened: '2026-02-17',
    Job_Description: '<p>Daily work reporting: leads converted, follow-up status.</p>',
  },
  { id: '115238000000000001', Job_Opening_Name: 'Not on the site', Publish: false },
])}">
<script src="https://static.zohocdn.com/recruit/careers.js"></script>
</body></html>`;

describe('Keka', () => {
  it('reads its active jobs list', () => {
    const [job, ...rest] = kekaRawJobs([KEKA_JOB, { id: 2 }], '3scsolution.keka.com');
    expect(rest).toHaveLength(0);
    expect(job!.externalId).toBe('3scsolution.keka.com|167182');
    expect(job!.fields).toMatchObject({
      title: 'Legal Intern',
      department: 'Legal',
      experienceText: '0-1 years',
      referenceCode: '3SC1393TA',
      postedAt: '2026-10-27T11:12:19.997Z',
      skills: ['Contract Drafting', 'Analytical Thinking'],
      sourceUrl: 'https://3scsolution.keka.com/careers/jobdetails/167182',
      applyUrl: 'https://3scsolution.keka.com/careers/jobdetails/167182',
    });
    expect(job!.fields.locations).toEqual([
      { text: 'Gurgaon', city: 'Gurgaon', region: 'HR', country: 'IN' },
    ]);
  });

  it('refuses an answer that is not a list', () => {
    expect(() => kekaRawJobs({ error: 'x' }, 'acme.keka.com')).toThrow(FetchError);
  });

  it('finds the portal id in its careers page and in embed links', () => {
    const shell = `<script>fetch('/ats/documents/90b626eb-bc27-4839-ae4e-fa3aba4fc5bb/careerportal/e02a9043e0d54760b1224c1cd807c393.html')</script>`;
    expect(kekaPortalIdIn(shell)).toBe('90b626eb-bc27-4839-ae4e-fa3aba4fc5bb');
    expect(
      kekaPortalIdIn(
        'https://3scsolution.keka.com/careers/api/embedjobs/6F255CD1-B94D-4A2E-A30C-6C75ACED8F3A'
      )
    ).toBe('6f255cd1-b94d-4a2e-a30c-6c75aced8f3a');
    expect(kekaPortalIdIn('https://acme.keka.com/careers/')).toBeUndefined();
  });
});

describe('Zoho Recruit', () => {
  it('reads the openings its careers page carries, not its field list or unpublished ones', () => {
    expect(hasZohoOpenings(ZOHO_PAGE)).toBe(true);
    const jobs = zohoRawJobs(ZOHO_PAGE, 'teaminterval.zohorecruit.in', 'Careers');
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.externalId).toBe('teaminterval.zohorecruit.in|115238000004557150');
    expect(jobs[0]!.fields).toMatchObject({
      title: 'Customer Growth Associate',
      employmentType: 'Full time',
      postedAt: '2026-02-17',
      descriptionIsHtml: true,
      sourceUrl:
        'https://teaminterval.zohorecruit.in/jobs/Careers/115238000004557150/customer-growth-associate?source=CareerSite',
    });
    expect(jobs[0]!.fields.locations).toEqual([
      { city: 'Kochi', region: 'Kerala', country: 'India' },
    ]);
  });

  it('refuses a page that is not a Zoho careers page', () => {
    expect(hasZohoOpenings('<html><body>Careers</body></html>')).toBe(false);
    expect(() => zohoRawJobs('<html></html>', 'acme.zohorecruit.com')).toThrow(FetchError);
  });
});

describe('platformBoardOf', () => {
  it('names the platform board an ATS link points at', () => {
    expect(
      platformBoardOf({
        ats: 'KEKA',
        url: 'https://3scsolution.keka.com/careers/api/embedjobs/6f255cd1-b94d-4a2e-a30c-6c75aced8f3a',
      })
    ).toEqual({
      platform: 'keka',
      host: '3scsolution.keka.com',
      ref: '6f255cd1-b94d-4a2e-a30c-6c75aced8f3a',
    });
    expect(platformBoardOf({ ats: 'KEKA', url: 'https://aurigait.keka.com/careers' })).toEqual({
      platform: 'keka',
      host: 'aurigait.keka.com',
      ref: undefined,
    });
    // Freshteam's employers are read from their public job list, page by page
    expect(
      platformBoardOf({ ats: 'FRESHTEAM', url: 'https://docon.freshteam.com/jobs' })
    ).toBeNull();
    expect(
      platformBoardOf({
        ats: 'ZOHO_RECRUIT',
        url: 'https://uniqusus.zohorecruit.com/jobs/Careers-at-Uniqus',
      })
    ).toEqual({ platform: 'zoho', host: 'uniqusus.zohorecruit.com', ref: 'Careers-at-Uniqus' });
    expect(
      platformBoardOf({
        ats: 'ZOHO_RECRUIT',
        url: 'https://barsyl.zohorecruit.in/jobs/Careers/rss',
      })
    ).toMatchObject({ host: 'barsyl.zohorecruit.in', ref: 'Careers' });
  });

  it("never takes the platform's own hosts, or an ATS read another way", () => {
    expect(
      platformBoardOf({ ats: 'FRESHTEAM', url: 'https://assets.freshteam.com/assets/portal.css' })
    ).toBeNull();
    expect(
      platformBoardOf({ ats: 'KEKA', url: 'https://cdn.keka.com/careers/v/2026/' })
    ).toBeNull();
    expect(
      platformBoardOf({ ats: 'GREENHOUSE', url: 'https://boards.greenhouse.io/acme' })
    ).toBeNull();
  });

  it('builds the list address', () => {
    expect(platformListUrl('zoho', 'acme.zohorecruit.in')).toBe(
      'https://acme.zohorecruit.in/jobs/Careers'
    );
    expect(() => platformListUrl('keka', 'acme.keka.com')).toThrow(FetchError);
  });
});

describe('readPlatformBoard', () => {
  type Answer = { outcome: string; status: number; body: string };
  function context(answers: Record<string, Answer>) {
    const requested: string[] = [];
    const wholeListing = jest.fn();
    const ctx = {
      info: { board: null },
      http: {
        request: async (url: string) => {
          requested.push(url);
          const answer = answers[url] ?? { outcome: 'http_error', status: 404, body: '' };
          return { ...answer, url, bytes: answer.body.length };
        },
      },
      ratePerMinute: null,
      log: jest.fn(),
      issue: jest.fn(),
      observe: jest.fn(),
      wholeListing,
      conditional: { etag: null, lastModified: null, set: jest.fn(), notModified: jest.fn() },
      workDir: '/tmp',
    } as unknown as FetchContext;
    return { ctx, requested, wholeListing };
  }
  const ok = (body: string): Answer => ({ outcome: 'ok', status: 200, body });
  const read = async (it: AsyncIterable<RawJob>) => {
    const out: RawJob[] = [];
    for await (const item of it) out.push(item);
    return out;
  };

  it("finds Keka's portal id on its careers page, reads the list whole and says so", async () => {
    const id = '90b626eb-bc27-4839-ae4e-fa3aba4fc5bb';
    const { ctx, requested, wholeListing } = context({
      'https://aurigait.keka.com/careers/': ok(
        `<script>fetch('/ats/documents/${id}/careerportal/e02a.html')</script>`
      ),
      [`https://aurigait.keka.com/careers/api/embedjobs/default/active/${id}`]: ok(
        JSON.stringify([KEKA_JOB])
      ),
    });
    const jobs = await read(readPlatformBoard(ctx, 'keka', 'aurigait.keka.com'));
    expect(jobs.map((j) => j.externalId)).toEqual(['aurigait.keka.com|167182']);
    expect(requested).toHaveLength(2);
    expect(wholeListing).toHaveBeenCalledTimes(1);
  });

  it("follows Keka's portal id when the one the board has is gone", async () => {
    const fresh = '6f255cd1-b94d-4a2e-a30c-6c75aced8f3a';
    const { ctx, wholeListing } = context({
      'https://acme.keka.com/careers/': ok(`<a href="/careers/api/embedjobs/js/${fresh}">`),
      [`https://acme.keka.com/careers/api/embedjobs/default/active/${fresh}`]: ok('[]'),
    });
    const jobs = await read(
      readPlatformBoard(ctx, 'keka', 'acme.keka.com', '00000000-0000-0000-0000-000000000000')
    );
    expect(jobs).toEqual([]);
    expect(wholeListing).toHaveBeenCalledTimes(1);
  });

  it('fails without saying the list was whole when the platform refuses', async () => {
    const { ctx, wholeListing } = context({
      'https://acme.zohorecruit.in/jobs/Careers': { outcome: 'http_error', status: 403, body: '' },
    });
    await expect(read(readPlatformBoard(ctx, 'zoho', 'acme.zohorecruit.in'))).rejects.toThrow(
      FetchError
    );
    expect(wholeListing).not.toHaveBeenCalled();
  });

  it('reads Zoho Recruit in one request', async () => {
    const { ctx, requested, wholeListing } = context({
      'https://teaminterval.zohorecruit.in/jobs/Careers': ok(ZOHO_PAGE),
    });
    const jobs = await read(readPlatformBoard(ctx, 'zoho', 'teaminterval.zohorecruit.in'));
    expect(jobs).toHaveLength(1);
    expect(requested).toEqual(['https://teaminterval.zohorecruit.in/jobs/Careers']);
    expect(wholeListing).toHaveBeenCalledTimes(1);
  });
});

describe('Taleo', () => {
  /** A Taleo job page's hidden field, encoded as Taleo writes it (`&lt;`, %3E, %22, \:) */
  const history = [
    'ftlUtil_resetPage!$!requisitionDescriptionInterface',
    'Submission for the position%5C: Officer - Pre - Press',
    '!*!&lt;p%3EPrepare and check pre-press files for flexible packaging print jobs.&lt;/p%3E&lt;ul%3E%0A &lt;li style=%22text-align%5C:justify%22%3EColour separation and proofing&lt;/li%3E&lt;/ul%3E',
    '!*!&lt;p%3EPrepare and check pre-press files for flexible packaging print jobs.&lt;/p%3E&lt;ul%3E%0A &lt;li style=%22text-align%5C:justify%22%3EColour separation and proofing&lt;/li%3E&lt;/ul%3E',
    '!*!&lt;p%3EDiploma in printing technology; 2 to 4 years in a converting plant.&lt;/p%3E',
    'Tell us about a friend who might be interested in this job.',
  ].join('!|!');
  const DETAIL = `<html><body><form><input type="hidden" name="initialHistory" id="initialHistory" value="${history}" /></form></body></html>`;
  const ROW = {
    jobId: '14603',
    contestNo: '22000009',
    column: ['Officer - Pre - Press', '["IN-UP-Noida"]', 'Feb 5, 2026'],
    linkedColumn: 0,
    locationsColumns: [1],
  };

  it("reads a job page's description out of its hidden field", () => {
    expect(taleoDescription(DETAIL)).toBe(
      '<p>Prepare and check pre-press files for flexible packaging print jobs.</p><ul>\n <li style="text-align:justify">Colour separation and proofing</li></ul>' +
        '<br/><p>Diploma in printing technology; 2 to 4 years in a converting plant.</p>'
    );
    expect(taleoDescription('<html></html>')).toBeNull();
  });

  it('reads a row of its list, with its place and date', () => {
    const job = taleoRawJob(ROW, 'aa193.taleo.net', 'ex');
    expect(job).toMatchObject({
      externalId: 'aa193.taleo.net|14603',
      fields: {
        title: 'Officer - Pre - Press',
        postedAt: 'Feb 5, 2026',
        referenceCode: '22000009',
        sourceUrl: 'https://aa193.taleo.net/careersection/ex/jobdetail.ftl?job=22000009&lang=en',
        locations: [{ text: 'Noida, UP, IN', city: 'Noida', region: 'UP', country: 'IN' }],
      },
    });
  });

  it('names the board an ATS link points at, and the portal its page names', () => {
    expect(
      platformBoardOf({
        ats: 'TALEO',
        url: 'https://aa193.taleo.net/careersection/ex/jobsearch.ftl?lang=en&portal=101430233',
      })
    ).toEqual({ platform: 'taleo', host: 'aa193.taleo.net', ref: 'ex|101430233' });
    expect(
      platformBoardOf({
        ats: 'TALEO',
        url: 'https://socgen.taleo.net/careersection/sgcareers/profile.ftl?lang=en',
      })
    ).toEqual({ platform: 'taleo', host: 'socgen.taleo.net', ref: 'sgcareers|' });
    expect(
      platformBoardOf({
        ats: 'TALEO',
        url: 'https://aa193.taleo.net/careersection/rest/jobboard/searchjobs',
      })
    ).toBeNull();
    expect(taleoPortalIn('<a href="jobsearch.ftl?lang=en&amp;portal=101430233">Jobs</a>')).toBe(
      '101430233'
    );
  });

  it('reads the whole list page by page, then each job page, and says it was whole', async () => {
    const requested: Array<{ url: string; body?: string }> = [];
    const wholeListing = jest.fn();
    const pages: Record<number, unknown> = {
      1: {
        requisitionList: [ROW, { ...ROW, jobId: '14604', contestNo: '22000010' }],
        pagingData: { totalCount: 3 },
      },
      2: {
        requisitionList: [{ ...ROW, jobId: '14605', contestNo: '22000011' }],
        pagingData: { totalCount: 3 },
      },
    };
    const ctx = {
      http: {
        request: async (url: string, opts: { body?: string }) => {
          requested.push({ url, body: opts.body });
          if (url.includes('jobsearch.ftl')) {
            return {
              outcome: 'ok',
              status: 200,
              url,
              body: '<a href="?portal=101430233">',
              bytes: 1,
            };
          }
          if (url.includes('/rest/jobboard/searchjobs')) {
            const page = (JSON.parse(opts.body!) as { pageNo: number }).pageNo;
            return { outcome: 'ok', status: 200, url, body: JSON.stringify(pages[page]), bytes: 1 };
          }
          if (url.includes('job=22000010')) {
            return { outcome: 'network_error', status: 0, url, body: '', bytes: 0 };
          }
          return { outcome: 'ok', status: 200, url, body: DETAIL, bytes: 1 };
        },
      },
      ratePerMinute: null,
      log: jest.fn(),
      issue: jest.fn(),
      observe: jest.fn(),
      partialListing: jest.fn(),
      wholeListing,
    } as unknown as FetchContext;
    const jobs: RawJob[] = [];
    for await (const job of readPlatformBoard(ctx, 'taleo', 'aa193.taleo.net', 'ex|')) {
      jobs.push(job);
    }
    // One job page couldn't be read: that job waits, and the run isn't whole
    expect(jobs.map((j) => j.externalId)).toEqual([
      'aa193.taleo.net|14603',
      'aa193.taleo.net|14605',
    ]);
    expect(jobs[0]!.fields.description).toContain('pre-press files');
    expect(wholeListing).not.toHaveBeenCalled();
    expect(requested.filter((r) => r.url.includes('searchjobs'))).toHaveLength(2);

    // Discovery's count: the list alone
    requested.length = 0;
    const listed: RawJob[] = [];
    for await (const job of readPlatformBoard(ctx, 'taleo', 'aa193.taleo.net', 'ex|101430233', {
      listOnly: true,
    })) {
      listed.push(job);
    }
    expect(listed).toHaveLength(3);
    expect(requested.some((r) => r.url.includes('jobdetail'))).toBe(false);
    expect(platformListUrl('taleo', 'aa193.taleo.net', 'ex|101430233')).toBe(
      'https://aa193.taleo.net/careersection/rest/jobboard/searchjobs?lang=en&portal=101430233'
    );
  });
});
