/**
 * Websites whose careers page the check used to miss (19 Nov 2026): one that
 * answers only at its www host or over http, a parked domain, a navigation
 * built by script (Adobe Edge Delivery: asianpaints.com), a careers host of its
 * own, and a site that sends every unknown address to its home page.
 */
import type { IngestHttpClient } from '../../http/client';
import {
  alternateAddresses,
  careersUrlsInText,
  fingerprintWebsite,
  jobEndpointsIn,
  looksParked,
  pageScripts,
  scriptBuilt,
} from '../fingerprint';

type Answer = { outcome: string; status?: number; body?: string; url?: string; error?: string };

function http(answers: Record<string, Answer>) {
  const requested: string[] = [];
  const client = {
    request: async (url: string) => {
      requested.push(url);
      const a = answers[url] ?? {
        outcome: 'network_error',
        error: 'TypeError: fetch failed (ECONNREFUSED)',
      };
      return {
        outcome: a.outcome,
        status: a.status ?? (a.outcome === 'ok' ? 200 : 0),
        url: a.url ?? url,
        body: a.body ?? '',
        bytes: (a.body ?? '').length,
        error: a.error,
        headers: new Headers({ 'content-type': 'text/html' }),
      };
    },
  } as unknown as IngestHttpClient;
  return { client, requested };
}
const ok = (body: string, url?: string): Answer => ({ outcome: 'ok', status: 200, body, url });
const html = (body: string) => `<html><head><title>Acme</title></head><body>${body}</body></html>`;

describe('alternateAddresses', () => {
  it('tries the www (or bare) host, then plain http', () => {
    expect(alternateAddresses('https://acme.in/', false)).toEqual([
      'https://www.acme.in/',
      'http://acme.in/',
      'http://www.acme.in/',
    ]);
    expect(alternateAddresses('https://www.acme.in/', false)).toEqual([
      'https://acme.in/',
      'http://www.acme.in/',
      'http://acme.in/',
    ]);
  });

  it('tries only the other host when the name did not resolve', () => {
    expect(alternateAddresses('https://acme.in/', true)).toEqual(['https://www.acme.in/']);
  });
});

describe('fingerprintWebsite', () => {
  it('reads a website that answers only at its www host', async () => {
    const { client } = http({
      'https://acme.in/': {
        outcome: 'robots_unreachable',
        error: 'TypeError: fetch failed (ENOTFOUND)',
      },
      'https://www.acme.in/': ok(html('<a href="https://boards.greenhouse.io/acme">Jobs</a>')),
    });
    const result = await fingerprintWebsite(client, 'https://acme.in/');
    expect(result.status).toBe('ok');
    expect(result.homeUrl).toBe('https://www.acme.in/');
    expect(result.ats.map((r) => r.ats)).toEqual(['GREENHOUSE']);
    expect(result.error).toBeUndefined();
  });

  it('stops when neither host resolves', async () => {
    const { client, requested } = http({
      'https://dead.in/': {
        outcome: 'network_error',
        error: 'TypeError: fetch failed (ENOTFOUND)',
      },
      'https://www.dead.in/': {
        outcome: 'network_error',
        error: 'TypeError: fetch failed (ENOTFOUND)',
      },
    });
    const result = await fingerprintWebsite(client, 'https://dead.in/');
    expect(result.status).toBe('unreachable');
    expect(result.error).toContain('ENOTFOUND');
    expect(requested).toEqual(['https://dead.in/', 'https://www.dead.in/']);
  });

  it('never tries other addresses of a website that refused us', async () => {
    const { client, requested } = http({
      'https://acme.in/': { outcome: 'robots_disallowed', error: 'robots.txt disallows' },
    });
    const result = await fingerprintWebsite(client, 'https://acme.in/');
    expect(result.status).toBe('robots');
    expect(requested).toEqual(['https://acme.in/']);
  });

  it('tells a parked domain apart, without reading its /careers', async () => {
    const lander =
      '<!DOCTYPE html><html><head><script>window.onload=function(){window.location.href="/lander"}</script></head></html>';
    const { client, requested } = http({ 'https://parked.in/': ok(lander) });
    const result = await fingerprintWebsite(client, 'https://parked.in/');
    expect(result.status).toBe('parked');
    expect(result.careersUrl).toBeUndefined();
    expect(requested).toEqual(['https://parked.in/']);
    expect(looksParked(lander)).toBe(true);
  });

  it("reads an Edge Delivery site's nav fragment for its careers link", async () => {
    const { client } = http({
      'https://www.asianpaints.com/': ok(
        html(
          '<header></header><main></main><script src="/eds/scripts/aem.js" type="module"></script>'
        )
      ),
      'https://www.asianpaints.com/nav.plain.html': ok(
        '<div><ul><li><a href="https://careers.asianpaints.com/">Careers</a></li></ul></div>'
      ),
      'https://careers.asianpaints.com/': ok(
        html('<a href="/job/Mumbai-Sales-Officer/123/">Sales Officer</a>')
      ),
    });
    const result = await fingerprintWebsite(client, 'https://www.asianpaints.com/');
    expect(result.careersUrl).toBe('https://careers.asianpaints.com/');
    expect(result.careersPage?.html).toContain('Sales Officer');
  });

  it('reads careers links a script writes', async () => {
    expect(
      careersUrlsInText(
        '<script>window.__NAV__={"items":[{"href":"\\/careers"},{"href":"https:\\/\\/jobs.acme.in\\/"},{"href":"\\/static\\/jobs.png"}]}</script>',
        'https://www.acme.in/',
        'acme.in'
      )
    ).toEqual(['https://jobs.acme.in/', 'https://www.acme.in/careers']);
  });

  it('tries a careers host of its own when nothing links to one', async () => {
    const { client } = http({
      'https://www.acme.in/': ok(html('<a href="/about">About</a>')),
      'https://www.acme.in/careers': ok(html('Home page again'), 'https://www.acme.in/'),
      'https://www.acme.in/jobs': { outcome: 'http_error', status: 404 },
      'https://careers.acme.in/': ok(html('<a href="/jobs/123-sales">Sales</a>')),
    });
    const result = await fingerprintWebsite(client, 'https://www.acme.in/');
    // /careers came back to the home page: no careers page there
    expect(result.careersUrl).toBe('https://careers.acme.in/');
  });
});

describe('fingerprintWebsite: careers pages built by script', () => {
  it("reads a script-built careers page's own script files for its ATS and its job data", async () => {
    const chunk =
      'var a="https://iabiiz.fa.ocs.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1/job/";fetch("/api/career").then(r=>r.json())';
    const { client, requested } = http({
      'https://www.bergerpaints.com/': ok(html('<a href="/career">Careers</a>')),
      'https://www.bergerpaints.com/career': ok(
        '<html><body><div id="__next"></div><script src="/_next/static/chunks/framework-faaf.js"></script><script src="/_next/static/chunks/pages/career-a610.js"></script></body></html>'
      ),
      'https://www.bergerpaints.com/_next/static/chunks/pages/career-a610.js': ok(chunk),
    });
    const result = await fingerprintWebsite(client, 'https://www.bergerpaints.com/');
    expect(result.ats).toEqual([
      expect.objectContaining({
        ats: 'ORACLE_RECRUITING',
        board: 'iabiiz.fa.ocs.oraclecloud.com|CX_1',
      }),
    ]);
    expect(result.dataEndpoints).toEqual(['https://www.bergerpaints.com/api/career']);
    // A library's script is never read
    expect(requested.some((u) => u.includes('framework'))).toBe(false);
  });

  it('names JSON job addresses in a script, on the site’s own domain only', () => {
    expect(
      jobEndpointsIn(
        'x("/api/career");y("https://cms.acme.in/jsonapi/node/vacancy");z("https://evil.example.com/api/jobs");w("/static/jobs.png")',
        'https://www.acme.in/careers',
        'acme.in'
      )
    ).toEqual(['https://www.acme.in/api/career', 'https://cms.acme.in/jsonapi/node/vacancy']);
  });

  it('tells a page built by script from one with its content in it', () => {
    expect(scriptBuilt('<html><body><div id="root"></div></body></html>')).toBe(true);
    expect(
      scriptBuilt(
        `<html><body><p>${'We hire engineers and sales officers in Pune. '.repeat(50)}</p></body></html>`
      )
    ).toBe(false);
    expect(
      pageScripts(
        '<script src="/js/jquery.min.js"></script><script src="https://cdn.other.com/app.js"></script><script src="/js/main.js"></script><script src="/js/careers.js"></script>',
        'https://www.acme.in/careers',
        'acme.in'
      )
    ).toEqual(['https://www.acme.in/js/careers.js', 'https://www.acme.in/js/main.js']);
  });

  it('tells the abovedomains "for sale" lander apart', () => {
    expect(
      looksParked(
        '<html><head><script src="https://assets.abovedomains.com/javascript/forsale.min.js"></script></head><body></body></html>'
      )
    ).toBe(true);
  });
});
