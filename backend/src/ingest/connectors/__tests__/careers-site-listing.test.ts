/**
 * Careers-site boards read another way than a sitemap (19 Nov 2026): a careers
 * page listing job pages (read from their content on a `page` board), a
 * listing that holds its jobs itself (read whole: a job gone from it closes),
 * a board keyed by its careers host, and a board on a careers platform's list.
 */
jest.mock('../../../config/redis', () => ({
  redis: { hgetall: jest.fn(), hset: jest.fn(), hdel: jest.fn(), expire: jest.fn() },
}));
jest.mock('../../../config/prisma', () => ({ prisma: {} }));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import type { FetchContext } from '../types';
import type { RawJob } from '../../types';
import { boardScope, jobsOnPage, readJsonLdSource } from '../jsonld';

type Answer = { outcome: string; status?: number; body?: string };

function context(
  boardKey: string,
  config: Record<string, unknown>,
  answers: Record<string, Answer>
) {
  const requested: string[] = [];
  const wholeListing = jest.fn();
  const ctx = {
    info: {
      sourceId: 's1',
      sourceKey: 'careers-jsonld',
      kind: 'JSONLD',
      medium: 'SITEMAP_JSONLD',
      config: { mode: 'sites' },
      credentials: null,
      board: {
        id: 'b1',
        boardKey,
        etag: null,
        lastModified: null,
        careersUrl: null,
        primaryDomain: null,
        displayName: 'Acme',
        config,
        lastIndiaCount: null,
      },
    },
    http: {
      request: async (url: string) => {
        requested.push(url);
        const a = answers[url] ?? { outcome: 'http_error', status: 404 };
        const body = a.body ?? '';
        return { outcome: a.outcome, status: a.status ?? 200, url, body, bytes: body.length };
      },
      sitemaps: async () => [],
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
const read = async (ctx: FetchContext) => {
  const out: RawJob[] = [];
  for await (const item of readJsonLdSource(ctx, { mode: 'sites', maxPages: 2000 } as never)) {
    out.push(item);
  }
  return out;
};

const textJob = (title: string) => `<html><head><title>${title} | Acme</title></head><body>
  <main><h1>${title}</h1><div class="job-description">
  <p>Location: Pune</p><p>Experience: 3 years</p>
  <h3>Responsibilities</h3><p>${'Run the plant shift, keep the line safe and on schedule. '.repeat(6)}</p>
  <h3>Requirements</h3><p>Diploma in chemical engineering.</p></div>
  <a href="mailto:hr@acme.in">Apply</a></main></body></html>`;

describe('boardScope', () => {
  it('reads the reach from the key', () => {
    expect(boardScope('bergerpaints.com')).toEqual({ domain: 'bergerpaints.com' });
    expect(boardScope('www.bergerpaints.com')).toEqual({ domain: 'bergerpaints.com' });
    expect(boardScope('careers.asianpaints.com')).toEqual({ host: 'careers.asianpaints.com' });
    expect(boardScope('jobs.jobvite.com/aryaka')).toEqual({
      host: 'jobs.jobvite.com',
      pathPrefix: '/aryaka/',
    });
  });
});

describe('a listing board', () => {
  it('reads the job pages its careers page links to, from their content on a page board', async () => {
    const { ctx, requested, wholeListing } = context(
      'acme.in',
      { listingUrls: ['https://www.acme.in/careers/'], extraction: 'page' },
      {
        'https://www.acme.in/careers/': ok(
          '<a href="/careers/shift-engineer-pune">Shift Engineer</a><a href="/careers/plant-chemist-pune">Plant Chemist</a><a href="/careers/?page=2">Next</a>'
        ),
        'https://www.acme.in/careers/?page=2': ok(
          '<a href="/careers/qa-officer-pune">QA Officer</a>'
        ),
        'https://www.acme.in/careers/shift-engineer-pune': ok(textJob('Shift Engineer')),
        'https://www.acme.in/careers/plant-chemist-pune': ok(textJob('Plant Chemist')),
        'https://www.acme.in/careers/qa-officer-pune': ok(
          '<html><body><h1>QA Officer</h1><p>This position has been filled.</p></body></html>'
        ),
      }
    );
    const jobs = await read(ctx);
    expect(jobs.map((j) => [j.externalId, j.fields.title])).toEqual([
      ['https://www.acme.in/careers/shift-engineer-pune', 'Shift Engineer'],
      ['https://www.acme.in/careers/plant-chemist-pune', 'Plant Chemist'],
    ]);
    // No sitemap is read for a listing board that names none
    expect(requested.some((u) => u.includes('sitemap'))).toBe(false);
    // Its job pages close by their own page, as on any careers site
    expect(wholeListing).not.toHaveBeenCalled();
  });

  it('reads no job from content on a markup board', async () => {
    const { ctx } = context(
      'acme.in',
      { listingUrls: ['https://www.acme.in/careers/'] },
      {
        'https://www.acme.in/careers/': ok(
          '<a href="/careers/shift-engineer-pune">Shift Engineer</a>'
        ),
        'https://www.acme.in/careers/shift-engineer-pune': ok(textJob('Shift Engineer')),
      }
    );
    await expect(read(ctx)).resolves.toEqual([]);
  });

  it('reads a listing that holds its jobs itself whole', async () => {
    const posting = (title: string, id: string) =>
      `<script type="application/ld+json">${JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'JobPosting',
        title,
        identifier: { '@type': 'PropertyValue', value: id },
      })}</script>`;
    const { ctx, wholeListing } = context(
      'xyntriq.in',
      { listingUrls: ['https://xyntriq.in/careers'] },
      {
        'https://xyntriq.in/careers': ok(
          `<html><head>${posting('HR Recruiter', 'R1')}${posting('HR Coordinator', 'R2')}</head><body></body></html>`
        ),
      }
    );
    const jobs = await read(ctx);
    expect(jobs.map((j) => j.externalId)).toEqual(['R1', 'R2']);
    expect(wholeListing).toHaveBeenCalledTimes(1);
  });

  it('fails the run when its listing refuses us', async () => {
    const { ctx } = context(
      'acme.in',
      { listingUrls: ['https://www.acme.in/careers/'] },
      { 'https://www.acme.in/careers/': { outcome: 'http_error', status: 403 } }
    );
    await expect(read(ctx)).rejects.toMatchObject({ outcome: 'http_error', status: 403 });
  });
});

describe('a board keyed by its careers host', () => {
  it('reads only that host’s sitemap and pages', async () => {
    const job = `<html><body><div itemscope itemtype="http://schema.org/JobPosting">
      <h1 itemprop="title">Sales Officer</h1></div></body></html>`;
    const { ctx, requested } = context(
      'careers.asianpaints.com',
      {},
      {
        'https://careers.asianpaints.com/sitemap.xml': ok(
          '<urlset><url><loc>https://careers.asianpaints.com/job/Mumbai-Sales-Officer/101/</loc></url><url><loc>https://www.asianpaints.com/job/other/9/</loc></url></urlset>'
        ),
        'https://careers.asianpaints.com/job/Mumbai-Sales-Officer/101/': ok(job),
      }
    );
    const jobs = await read(ctx);
    expect(jobs.map((j) => j.fields.title)).toEqual(['Sales Officer']);
    expect(requested).not.toContain('https://www.asianpaints.com/job/other/9/');
  });
});

describe('a board on a careers platform', () => {
  it('reads the platform list whole', async () => {
    const opening = JSON.stringify([
      {
        id: '161219000000694031',
        Job_Opening_Name: 'Senior Business Analyst',
        City: 'Chennai',
        Publish: true,
      },
    ]).replace(/"/g, '&#34;');
    const { ctx, requested, wholeListing } = context(
      'careers.solverminds.com',
      { platform: 'zoho', platformRef: 'Careers' },
      {
        'https://careers.solverminds.com/jobs/Careers': ok(
          `<html><body><input type="hidden" value="${opening}"></body></html>`
        ),
      }
    );
    const jobs = await read(ctx);
    expect(jobs.map((j) => j.externalId)).toEqual(['careers.solverminds.com|161219000000694031']);
    expect(requested).toEqual(['https://careers.solverminds.com/jobs/Careers']);
    expect(wholeListing).toHaveBeenCalledTimes(1);
  });
});

describe('a board on its site’s own job data', () => {
  it('reads a WordPress content type of jobs page by page, whole', async () => {
    const post = (id: number, title: string) => ({
      id,
      date: '2026-11-12T10:00:00',
      link: `https://www.gicindia.com/jobs/${id}/`,
      title: { rendered: title },
      content: { rendered: `<p>${title}</p>` },
    });
    const first = Array.from({ length: 100 }, (_, i) => post(i + 1, `Sales Engineer ${i + 1}`));
    const { ctx, requested, wholeListing } = context(
      'gicindia.com',
      {
        dataSource: {
          kind: 'wp',
          url: 'https://www.gicindia.com/wp-json/wp/v2/awsm_job_openings',
          pageUrl: 'https://www.gicindia.com/careers/',
        },
      },
      {
        'https://www.gicindia.com/wp-json/wp/v2/awsm_job_openings?per_page=100&page=1': ok(
          JSON.stringify(first)
        ),
        'https://www.gicindia.com/wp-json/wp/v2/awsm_job_openings?per_page=100&page=2': ok(
          JSON.stringify([post(101, 'Regional Sales Manager')])
        ),
      }
    );
    const jobs = await read(ctx);
    expect(jobs).toHaveLength(101);
    expect(jobs[100]).toMatchObject({
      externalId: 'gicindia.com|101',
      fields: { title: 'Regional Sales Manager', sourceUrl: 'https://www.gicindia.com/jobs/101/' },
    });
    expect(requested).toHaveLength(2);
    expect(wholeListing).toHaveBeenCalledTimes(1);
  });

  it('reads its own JSON, and fails without closing anything when the JSON no longer holds jobs', async () => {
    const rows = [
      {
        REQUISITION_TITLE: 'Sales Officer',
        PRIMARY_POSTING_LOCATION: 'Kolkata',
        JOB_IDENTIFICATION: '1234',
        OPENINGS: 2,
      },
    ];
    const config = {
      dataSource: {
        kind: 'json',
        url: 'https://www.bergerpaints.com/api/career',
        pageUrl: 'https://www.bergerpaints.com/career',
      },
    };
    const good = context('bergerpaints.com', config, {
      'https://www.bergerpaints.com/api/career': ok(JSON.stringify(rows)),
    });
    const jobs = await read(good.ctx);
    expect(jobs.map((j) => [j.externalId, j.fields.title, j.fields.sourceUrl])).toEqual([
      ['bergerpaints.com|1234', 'Sales Officer', 'https://www.bergerpaints.com/career#job-1234'],
    ]);
    expect(good.wholeListing).toHaveBeenCalledTimes(1);

    const changed = context('bergerpaints.com', config, {
      'https://www.bergerpaints.com/api/career': ok(JSON.stringify({ error: 'maintenance' })),
    });
    await expect(read(changed.ctx)).rejects.toMatchObject({ outcome: 'parse_error' });
    expect(changed.wholeListing).not.toHaveBeenCalled();
  });

  it('reads JSON its careers page writes into itself, and a Drupal content type', async () => {
    const page = context(
      'acme.in',
      { dataSource: { kind: 'inline', url: 'https://www.acme.in/careers' } },
      {
        'https://www.acme.in/careers': ok(
          `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { openings: [{ title: 'Area Sales Manager', location: 'Pune', experience: '5 years' }] } } })}</script>`
        ),
      }
    );
    expect((await read(page.ctx)).map((j) => j.fields.title)).toEqual(['Area Sales Manager']);

    const drupal = context(
      'acme.in',
      {
        dataSource: {
          kind: 'jsonapi',
          url: 'https://cms.acme.in/jsonapi/node/vacancy',
          pageUrl: 'https://www.acme.in/careers',
        },
      },
      {
        'https://cms.acme.in/jsonapi/node/vacancy': ok(
          JSON.stringify({
            data: [
              {
                type: 'node--vacancy',
                id: 'u-1',
                attributes: {
                  title: 'Plant Chemist',
                  body: { processed: '<p>Run the lab.</p>' },
                  path: { alias: '/careers/plant-chemist' },
                },
              },
            ],
            links: {
              next: { href: 'https://cms.acme.in/jsonapi/node/vacancy?page%5Boffset%5D=50' },
            },
          })
        ),
        'https://cms.acme.in/jsonapi/node/vacancy?page%5Boffset%5D=50': ok(
          JSON.stringify({ data: [], links: {} })
        ),
      }
    );
    const jobs = await read(drupal.ctx);
    expect(jobs.map((j) => [j.fields.title, j.fields.sourceUrl])).toEqual([
      ['Plant Chemist', 'https://www.acme.in/careers/plant-chemist'],
    ]);
    expect(drupal.wholeListing).toHaveBeenCalledTimes(1);
  });
});

describe('a board on its site’s job feeds', () => {
  it('reads each feed whole', async () => {
    const { ctx, wholeListing } = context(
      'cure.org.in',
      { feedUrls: ['https://www.cure.org.in/job-openings/feed/'] },
      {
        'https://www.cure.org.in/job-openings/feed/': ok(
          '<?xml version="1.0"?><rss version="2.0"><channel><item><title>Program Officer</title><link>https://www.cure.org.in/job-openings/program-officer/</link></item></channel></rss>'
        ),
      }
    );
    const jobs = await read(ctx);
    expect(jobs.map((j) => j.externalId)).toEqual([
      'https://www.cure.org.in/job-openings/program-officer/',
    ]);
    expect(wholeListing).toHaveBeenCalledTimes(1);
  });
});

describe('a listing that lists its roles itself', () => {
  it('reads them on a page board, whole', async () => {
    const { ctx, wholeListing } = context(
      'lexellence.in',
      { listingUrls: ['https://www.lexellence.in/career'], extraction: 'page' },
      {
        'https://www.lexellence.in/career': ok(`<html><body><main>
          <div><h2>Account Executive</h2></div>
          <div><p>Qualification : B.com/ Mcom/ CA Inter</p><p>Experience : Fresher / 2 to 4 years</p></div>
          <form><input type="file" name="cv"><button>Submit</button></form></main></body></html>`),
      }
    );
    const jobs = await read(ctx);
    expect(jobs.map((j) => [j.externalId, j.fields.title])).toEqual([
      ['https://www.lexellence.in/career#account-executive', 'Account Executive'],
    ]);
    expect(wholeListing).toHaveBeenCalledTimes(1);
  });
});

describe('a job page that lists several roles', () => {
  it('reads each role at its anchor on a page board', () => {
    const html = `<html><body><main><h1>Job Opportunities in Thane</h1>
      <h3>Team Leader Checkers, Modelers</h3>
      <p>Job title: Team Leader Checkers, Modelers. Location: Thane. Experience: 6 to 8 years in Tekla detailing.</p>
      <h3>Rebar Detailer</h3>
      <p>Location: Thane. Experience: 2 to 4 years; skills: AutoCAD, rebar schedules.</p>
      <a href="mailto:hr@pangulftech.com">Apply</a></main></body></html>`;
    const jobs = jobsOnPage(html, 'https://pangulftech.com/careers/jobsthane/', { pageText: true });
    expect(jobs === 'gone' ? [] : jobs.map((j) => [j.externalId, j.fields.sourceUrl])).toEqual([
      [
        'https://pangulftech.com/careers/jobsthane/#team-leader-checkers-modelers',
        'https://pangulftech.com/careers/jobsthane/#team-leader-checkers-modelers',
      ],
      [
        'https://pangulftech.com/careers/jobsthane/#rebar-detailer',
        'https://pangulftech.com/careers/jobsthane/#rebar-detailer',
      ],
    ]);
    // Never on a markup board: its pages are read for their markup alone
    expect(jobsOnPage(html, 'https://pangulftech.com/careers/jobsthane/')).toBe('gone');
  });
});
