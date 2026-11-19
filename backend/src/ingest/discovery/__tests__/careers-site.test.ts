/**
 * Careers sites the check finds (19 Nov 2026): on a careers host of its own
 * with microdata (careers.asianpaints.com, SAP SuccessFactors), a careers page
 * listing job pages with no markup (read from their content), a listing that
 * holds its jobs as JSON-LD, Zoho Recruit on the employer's own domain, and
 * another company's careers site (a group's), which needs markup naming the
 * hiring organisation.
 */
jest.mock('../../../config/prisma', () => ({ prisma: {} }));

import type { IngestHttpClient } from '../../http/client';
import { findCareersSite } from '../careers-site';

type Answer = { outcome: string; status?: number; body?: string };

function http(answers: Record<string, Answer>, sitemaps: Record<string, string[]> = {}) {
  const requested: string[] = [];
  const client = {
    request: async (url: string) => {
      requested.push(url);
      const a = answers[url] ?? { outcome: 'http_error', status: 404 };
      return {
        outcome: a.outcome,
        status: a.status ?? (a.outcome === 'ok' ? 200 : 0),
        url,
        body: a.body ?? '',
        bytes: (a.body ?? '').length,
      };
    },
    sitemaps: async (origin: string) => sitemaps[origin] ?? [],
  } as unknown as IngestHttpClient;
  return { client, requested };
}
const ok = (body: string): Answer => ({ outcome: 'ok', status: 200, body });
const urlset = (urls: string[]) =>
  `<?xml version="1.0"?><urlset>${urls.map((u) => `<url><loc>${u}</loc></url>`).join('')}</urlset>`;

const microdataJob = (title: string) => `<html><body>
  <div itemscope itemtype="http://schema.org/JobPosting">
    <h1 itemprop="title">${title}</h1>
    <meta itemprop="datePosted" content="${new Date().toISOString().slice(0, 10)}">
    <div itemprop="hiringOrganization" itemscope itemtype="http://schema.org/Organization">
      <meta itemprop="name" content="Asian Paints"></div>
    <div itemprop="jobLocation" itemscope itemtype="http://schema.org/Place">
      <div itemprop="address" itemscope itemtype="http://schema.org/PostalAddress">
        <meta itemprop="addressLocality" content="Mumbai"><meta itemprop="addressCountry" content="IN">
      </div></div>
    <span itemprop="description"><p>Sell decorative paints to dealers.</p></span>
  </div></body></html>`;

const textJob = (title: string) => `<html><head><title>${title} | K G Somani</title></head><body>
  <main><h1>${title}</h1><div class="job-description">
  <p>Location: New Delhi</p><p>Experience: 2-5 years</p>
  <h3>Responsibilities</h3><p>${'Statutory audits, tax filings and client reporting for listed companies. '.repeat(5)}</p>
  <h3>Qualifications</h3><p>Qualified Chartered Accountant.</p></div>
  <a href="mailto:careers@kgsomani.com">Apply</a></main></body></html>`;

describe('findCareersSite', () => {
  it('finds a careers host of its own, by its sitemap, with microdata', async () => {
    const jobs = [1, 2, 3, 4].map(
      (n) => `https://careers.asianpaints.com/job/Mumbai-Sales-Officer-${n}/10${n}/`
    );
    const { client } = http(
      {
        'https://careers.asianpaints.com/sitemap.xml': ok(urlset(jobs)),
        ...Object.fromEntries(jobs.map((u, i) => [u, ok(microdataJob(`Sales Officer ${i + 1}`))])),
      },
      { 'https://careers.asianpaints.com': ['https://careers.asianpaints.com/sitemap.xml'] }
    );
    const site = await findCareersSite(client, {
      website: 'https://www.asianpaints.com/',
      careersUrl: 'https://careers.asianpaints.com/',
      careersPage: {
        url: 'https://careers.asianpaints.com/',
        html: '<html><body>Careers</body></html>',
      },
      indiaDefault: true,
    });
    expect(site).toMatchObject({
      boardKey: 'careers.asianpaints.com',
      domain: 'asianpaints.com',
      own: true,
      via: 'sitemap',
      extraction: 'markup',
      sitemapUrls: ['https://careers.asianpaints.com/sitemap.xml'],
      jobPages: 4,
      india: 4,
      freshIndia: 4,
      employer: 'Asian Paints',
    });
  });

  it('reads job pages a careers page lists, from their content when they carry no markup', async () => {
    const careers = {
      url: 'https://kgsomani.com/careers/',
      html: `<html><body><h1>Careers</h1>
        <a href="/openings/23">Chartered Accountant</a>
        <a href="/openings/22">Audit Associate</a>
        <a href="/openings/21">Tax Manager</a></body></html>`,
    };
    const { client } = http({
      'https://kgsomani.com/openings/23': ok(textJob('Chartered Accountant')),
      'https://kgsomani.com/openings/22': ok(textJob('Audit Associate')),
      'https://kgsomani.com/openings/21': ok(textJob('Tax Manager')),
    });
    const site = await findCareersSite(client, {
      website: 'https://kgsomani.com/',
      careersUrl: careers.url,
      careersPage: careers,
      indiaDefault: true,
    });
    expect(site).toMatchObject({
      boardKey: 'kgsomani.com',
      own: true,
      via: 'listing',
      extraction: 'page',
      listingUrls: ['https://kgsomani.com/careers/'],
      sitemapUrls: [],
      jobPages: 3,
      pagesRead: 3,
      india: 3,
    });
  });

  it('reads jobs a listing holds itself as JSON-LD', async () => {
    const posting = (title: string) =>
      `<script type="application/ld+json">${JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'JobPosting',
        title,
        jobLocation: {
          '@type': 'Place',
          address: { addressLocality: 'Pune', addressCountry: 'IN' },
        },
      })}</script>`;
    const careers = {
      url: 'https://xyntriq.in/careers',
      html: `<html><head>${posting('HR Recruiter')}${posting('HR Coordinator')}</head><body><h1>Careers</h1></body></html>`,
    };
    const { client } = http({});
    const site = await findCareersSite(client, {
      website: 'https://xyntriq.in/',
      careersUrl: careers.url,
      careersPage: careers,
    });
    expect(site).toMatchObject({ via: 'listing', extraction: 'markup', jobPages: 2, india: 2 });
  });

  it('reads Zoho Recruit on the employer’s own domain as its whole list', async () => {
    const zohoJson = (value: unknown) => JSON.stringify(value).replace(/"/g, '&#34;');
    const portal = `<html><body><input type="hidden" value="${zohoJson([
      {
        id: '161219000000694031',
        Job_Opening_Name: 'Senior Business Analyst',
        City: 'Chennai',
        Country: 'India',
        Publish: true,
        Date_Opened: '2026-11-01',
      },
    ])}"></body></html>`;
    const careers = {
      url: 'https://www.solverminds.com/careers',
      html: '<html><body><a href="/jobs/Careers/161219000000694031/Senior-Business-Analyst">Senior Business Analyst</a></body></html>',
    };
    const { client } = http({ 'https://www.solverminds.com/jobs/Careers': ok(portal) });
    const site = await findCareersSite(client, {
      website: 'https://www.solverminds.com/',
      careersUrl: careers.url,
      careersPage: careers,
    });
    expect(site).toMatchObject({
      boardKey: 'www.solverminds.com',
      via: 'platform',
      platform: 'zoho',
      platformRef: 'Careers',
      jobPages: 1,
      india: 1,
    });
  });

  it("takes another company's careers site only with markup naming the employer", async () => {
    const careers = {
      url: 'https://careers.accor.com/global/en/',
      html: '<html><body><a href="/global/en/job/123456-sales-manager">Sales Manager</a><a href="/global/en/job/123457-chef">Chef</a></body></html>',
    };
    const { client } = http({
      'https://careers.accor.com/global/en/job/123456-sales-manager': ok(textJob('Sales Manager')),
      'https://careers.accor.com/global/en/job/123457-chef': ok(textJob('Chef de Partie')),
    });
    const site = await findCareersSite(client, {
      website: 'https://www.novotelhyderabad.com/',
      careersUrl: careers.url,
      careersPage: careers,
      indiaDefault: true,
    });
    expect(site).toBeNull();
  });

  it('follows "View all openings" when the careers page links to no job of its own', async () => {
    const careers = {
      url: 'https://www.acme.in/careers/',
      html: `<html><body><a href="/careers/engineering-team">Our engineering team</a>
        <a href="/careers/openings">View all openings</a></body></html>`,
    };
    const { client } = http({
      'https://www.acme.in/careers/engineering-team': ok(
        `<html><body><h1>Engineering at Acme</h1><p>${'We build paint plants. '.repeat(20)}</p></body></html>`
      ),
      'https://www.acme.in/careers/openings': ok(
        '<html><body><a href="/careers/openings/4411-tax-manager">Tax Manager</a><a href="/careers/openings/4412-auditor">Auditor</a></body></html>'
      ),
      'https://www.acme.in/careers/openings/4411-tax-manager': ok(textJob('Tax Manager')),
      'https://www.acme.in/careers/openings/4412-auditor': ok(textJob('Auditor')),
    });
    const site = await findCareersSite(client, {
      website: 'https://www.acme.in/',
      careersUrl: careers.url,
      careersPage: careers,
      indiaDefault: true,
    });
    expect(site).toMatchObject({
      via: 'listing',
      extraction: 'page',
      listingUrls: ['https://www.acme.in/careers/openings'],
      jobPages: 2,
    });
  });

  it('finds nothing on a careers page that only asks for CVs', async () => {
    const careers = {
      url: 'https://www.vidcom.in/career.html',
      html: '<html><body><h1>Career</h1><form><input type="file"></form><a href="mailto:hr@vidcom.in">Mail us</a></body></html>',
    };
    const { client } = http({});
    await expect(
      findCareersSite(client, {
        website: 'https://www.vidcom.in/',
        careersUrl: careers.url,
        careersPage: careers,
      })
    ).resolves.toBeNull();
  });
});

describe('findCareersSite: whole lists a site serves', () => {
  it("reads a WordPress careers site's content type of jobs", async () => {
    const careers = {
      url: 'https://www.gicindia.com/careers/',
      html: '<html><head><link rel="https://api.w.org/" href="https://www.gicindia.com/wp-json/"></head><body><h1>Careers</h1></body></html>',
    };
    const { client } = http({
      'https://www.gicindia.com/wp-json/wp/v2/types': ok(
        JSON.stringify({
          post: { slug: 'post', rest_base: 'posts', name: 'Posts' },
          page: { slug: 'page', rest_base: 'pages', name: 'Pages' },
          awsm_job_openings: {
            slug: 'awsm_job_openings',
            rest_base: 'awsm_job_openings',
            name: 'Jobs',
          },
        })
      ),
      'https://www.gicindia.com/wp-json/wp/v2/awsm_job_openings?per_page=100': ok(
        JSON.stringify([
          {
            id: 812,
            date: new Date().toISOString(),
            link: 'https://www.gicindia.com/jobs/sales-engineer-madurai/',
            title: { rendered: 'Sales Engineer (Madurai)' },
            content: { rendered: '<p>Sell compressors.</p>' },
          },
        ])
      ),
    });
    const site = await findCareersSite(client, {
      website: 'https://www.gicindia.com/',
      careersUrl: careers.url,
      careersPage: careers,
      indiaDefault: true,
    });
    expect(site).toMatchObject({
      boardKey: 'gicindia.com',
      via: 'data',
      dataSource: {
        kind: 'wp',
        url: 'https://www.gicindia.com/wp-json/wp/v2/awsm_job_openings',
        pageUrl: careers.url,
      },
      jobPages: 1,
      india: 1,
    });
  });

  it('reads the JSON address its careers page’s script named (Berger Paints’ /api/career)', async () => {
    const careers = {
      url: 'https://www.bergerpaints.com/career',
      html: '<html><body><div id="__next"></div></body></html>',
    };
    const { client } = http({
      'https://www.bergerpaints.com/api/career': ok(
        JSON.stringify([
          {
            REQUISITION_TITLE: 'Sales Officer',
            PRIMARY_POSTING_LOCATION: 'Kolkata',
            JOB_IDENTIFICATION: '1234',
            OPENINGS: 2,
          },
          {
            REQUISITION_TITLE: 'Plant Chemist',
            PRIMARY_POSTING_LOCATION: 'Hindupur',
            JOB_IDENTIFICATION: '1240',
            OPENINGS: 1,
          },
        ])
      ),
    });
    const site = await findCareersSite(client, {
      website: 'https://www.bergerpaints.com/',
      careersUrl: careers.url,
      careersPage: careers,
      dataEndpoints: ['https://www.bergerpaints.com/api/career'],
      indiaDefault: true,
    });
    expect(site).toMatchObject({
      via: 'data',
      dataSource: {
        kind: 'json',
        url: 'https://www.bergerpaints.com/api/career',
        pageUrl: careers.url,
      },
      jobPages: 2,
      india: 2,
    });
  });

  it('reads jobs its careers page writes into itself as JSON', async () => {
    const data = {
      props: {
        pageProps: {
          openings: [{ title: 'Area Sales Manager', location: 'Pune', experience: '5 years' }],
        },
      },
    };
    const careers = {
      url: 'https://www.acme.in/careers',
      html: `<html><body><div id="__next"></div><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script></body></html>`,
    };
    const site = await findCareersSite(http({}).client, {
      website: 'https://www.acme.in/',
      careersUrl: careers.url,
      careersPage: careers,
    });
    expect(site).toMatchObject({
      via: 'data',
      dataSource: { kind: 'inline', url: careers.url },
      jobPages: 1,
    });
  });

  it('reads the job feed its careers page names', async () => {
    const careers = {
      url: 'https://www.cure.org.in/job-openings/',
      html: '<html><head><link rel="alternate" type="application/rss+xml" title="Job Openings Feed" href="https://www.cure.org.in/job-openings/feed/"></head><body></body></html>',
    };
    const { client } = http({
      'https://www.cure.org.in/job-openings/feed/': ok(
        '<?xml version="1.0"?><rss version="2.0"><channel><item><title>Program Officer</title><link>https://www.cure.org.in/job-openings/program-officer/</link></item></channel></rss>'
      ),
    });
    const site = await findCareersSite(client, {
      website: 'https://www.cure.org.in/',
      careersUrl: careers.url,
      careersPage: careers,
      indiaDefault: true,
    });
    expect(site).toMatchObject({
      via: 'feed',
      feedUrls: ['https://www.cure.org.in/job-openings/feed/'],
      jobPages: 1,
      india: 1,
    });
  });

  it('reads Zoho Recruit on a careers host of the employer’s, linked from its careers page', async () => {
    const zohoJson = (value: unknown) => JSON.stringify(value).replace(/"/g, '&#34;');
    const careers = {
      url: 'https://wearetorq.com/apply-for-job/',
      html: '<html><body><a href="https://careers.torqcommodities.com/jobs/Careers">Current openings</a></body></html>',
    };
    const { client } = http({
      'https://careers.torqcommodities.com/jobs/Careers': ok(
        `<html><body><input type="hidden" value="${zohoJson([
          {
            id: '161219000000694099',
            Job_Opening_Name: 'Trade Operations Executive',
            Country: 'India',
            Publish: true,
          },
        ])}"></body></html>`
      ),
    });
    const site = await findCareersSite(client, {
      website: 'https://wearetorq.com/',
      careersUrl: careers.url,
      careersPage: careers,
    });
    expect(site).toMatchObject({
      boardKey: 'careers.torqcommodities.com',
      via: 'platform',
      platform: 'zoho',
      platformRef: 'Careers',
      jobPages: 1,
    });
  });
});

describe('findCareersSite: roles a careers page lists', () => {
  it('reads roles listed one after another, from the page’s content', async () => {
    const careers = {
      url: 'https://www.lexellence.in/career',
      html: `<html><head><title>Career | Lexellence</title></head><body><main>
        <div><h2>Account Executive</h2></div>
        <div><p>Qualification : B.com/ Mcom/ CA Inter</p><p>Experience : Fresher / 2 to 4 years</p></div>
        <div><h2>Audit Officer</h2></div>
        <div><p>Qualification : CA Inter / B.com / M.com</p><p>Experience : Fresher / 4 to 5 years</p></div>
        <form><input type="file" name="cv"><button>Submit</button></form></main></body></html>`,
    };
    const site = await findCareersSite(http({}).client, {
      website: 'https://www.lexellence.in/',
      careersUrl: careers.url,
      careersPage: careers,
      indiaDefault: true,
    });
    expect(site).toMatchObject({
      boardKey: 'lexellence.in',
      via: 'listing',
      extraction: 'page',
      listingUrls: [careers.url],
      jobPages: 2,
      india: 2,
    });
  });
});
