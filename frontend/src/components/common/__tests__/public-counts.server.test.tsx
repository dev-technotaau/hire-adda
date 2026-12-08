/**
 * @jest-environment node
 */
import { renderToString } from 'react-dom/server';
import StatsSection from '../StatsSection';
import ImpactBanner from '@/components/home/ImpactBanner';
import { fetchPublicCounts } from '@/lib/public-counts';

/**
 * The site's counts are in the pages' HTML, which search engines and AI agents
 * read (8 Dec 2026): About's section said "0+" for every count until the
 * browser had fetched them, and the homepage's impact band said "0" until each
 * number had counted up on screen.
 */

jest.mock('@/lib/api', () => ({ __esModule: true, default: { get: jest.fn() } }));

/** The text of a render, tags and comments out */
const textOf = (html: string) =>
  html
    .replace(/<!--.*?-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

describe("About's numbers in the server's HTML", () => {
  it('prints the counts the page read on the server', () => {
    const text = textOf(
      renderToString(
        <StatsSection
          variant="card"
          counts={{ activeJobs: 12_600, companies: 850, cities: 1_960, roles: 41 }}
        />,
      ),
    );
    expect(text).toBe('12k+ Active Jobs 850+ Companies 1.9k+ Cities 41+ Job Roles');
  });

  it('prints a dash, never 0, for a count the server could not read', () => {
    const text = textOf(
      renderToString(<StatsSection variant="card" counts={{ companies: 850 }} />),
    );
    expect(text).toBe('— Active Jobs 850+ Companies — Cities — Job Roles');
    expect(textOf(renderToString(<StatsSection counts={null} />))).not.toMatch(/\b0\+?/);
  });
});

describe("the homepage's impact band in the server's HTML", () => {
  it('prints the real numbers, not the 0 its count-up starts from', () => {
    const text = textOf(
      renderToString(
        <ImpactBanner stats={{ activeJobs: 12_600, companies: 850, cities: 0, roles: 41 }} />,
      ),
    );
    expect(text).toContain('12k+ Live jobs');
    expect(text).toContain('850+ Companies');
    // A real 0 is still a 0
    expect(text).toContain('0 Cities');
    expect(text).toContain('41+ Job roles');
  });

  it('prints a dash for a count the server could not read', () => {
    const text = textOf(renderToString(<ImpactBanner stats={{ activeJobs: 5 }} />));
    expect(text).toContain('5+ Live jobs');
    expect(text).toContain('— Companies');
    expect(text).toContain('— Cities');
    expect(text).toContain('— Job roles');
    expect(textOf(renderToString(<ImpactBanner stats={null} />))).not.toMatch(/\b0\b/);
  });
});

describe('fetchPublicCounts', () => {
  const realFetch = globalThis.fetch;
  const secret = process.env.BFF_SECRET;
  let fetchMock: jest.Mock;

  beforeEach(() => {
    process.env.BFF_SECRET = 'test-render-secret';
    fetchMock = jest.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
    if (secret === undefined) delete process.env.BFF_SECRET;
    else process.env.BFF_SECRET = secret;
  });

  const answer = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

  it("asks as a page render, kept for 10 minutes, so the API never limits it as a visitor's", async () => {
    fetchMock.mockResolvedValue(
      answer(200, {
        status: 'success',
        data: { activeJobs: 12_600, companies: 850, cities: 120, roles: 41, candidates: 9 },
      }),
    );
    await expect(fetchPublicCounts()).resolves.toEqual({
      activeJobs: 12_600,
      companies: 850,
      cities: 120,
      roles: 41,
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/\/public\/stats$/);
    expect(init.headers).toEqual({
      'x-bff-secret': 'test-render-secret',
      'x-bff-caller': 'server',
    });
    expect(init.next).toEqual({ revalidate: 600 });
  });

  it('leaves out a count the answer lacks', async () => {
    fetchMock.mockResolvedValue(answer(200, { data: { activeJobs: 3, cities: 'many' } }));
    await expect(fetchPublicCounts()).resolves.toEqual({ activeJobs: 3 });
  });

  it('is null when the counts cannot be read', async () => {
    fetchMock.mockResolvedValueOnce(answer(429, { status: 'fail' }));
    await expect(fetchPublicCounts()).resolves.toBeNull();
    fetchMock.mockResolvedValueOnce(answer(200, { status: 'success' }));
    await expect(fetchPublicCounts()).resolves.toBeNull();
    fetchMock.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    await expect(fetchPublicCounts()).resolves.toBeNull();
  });
});
