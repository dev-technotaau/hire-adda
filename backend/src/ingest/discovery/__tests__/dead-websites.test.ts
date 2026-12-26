/**
 * Seeds looked up on Wikipedia: those with no website, and those whose website
 * no longer exists (19 Nov 2026). Only the articles and the website an article
 * names are asked for: until 26 Dec 2026 a dead name was also tried at other
 * endings (.com, .net, …), and no address is guessed any more. A lookup the
 * engine holds back ends the batch, and its seed stays due.
 */
const findMany = jest.fn();
const findUnique = jest.fn();
const update = jest.fn();

jest.mock('../../../config/prisma', () => ({
  prisma: {
    ingestDiscoverySeed: {
      findMany: (...args: unknown[]) => findMany(...args),
      findUnique: (...args: unknown[]) => findUnique(...args),
      update: (...args: unknown[]) => update(...args),
    },
  },
}));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../http/client', () => ({ ingestHttp: {} }));

import type { IngestHttpClient } from '../../http/client';
import { CrawlHeldError } from '../../http/held';
import {
  DEAD_WEBSITE_RELOOKUP,
  WIKIPEDIA_LOOKUP,
  findSeedWebsites,
  relookDeadWebsites,
} from '../seed-websites';

const page = (title: string) =>
  `<html><head><title>${title}</title></head><body><h1>${title}</h1></body></html>`;
const article = (website: string) =>
  `<table class="infobox ib-company"><tr><th class="infobox-label">Industry</th><td>Steel</td></tr>
<tr><th class="infobox-label">Website</th><td><a class="external text" href="${website}">site</a></td></tr></table>`;
const WIKI = 'https://en.wikipedia.org/wiki/';

/** Answers by address; `held` addresses are held back by the engine; the rest don't resolve */
function http(answers: Record<string, string>, held: string[] = []) {
  const requested: string[] = [];
  const client = {
    request: async (url: string) => {
      if (held.includes(url)) throw new CrawlHeldError('stopped', 'The engine is stopped');
      requested.push(url);
      const body = answers[url];
      if (body !== undefined) return { outcome: 'ok', status: 200, url, body, bytes: body.length };
      return url.startsWith(WIKI)
        ? { outcome: 'http_error', status: 404, url, body: '', bytes: 0 }
        : { outcome: 'network_error', status: 0, url, body: '', bytes: 0, error: 'ENOTFOUND' };
    },
  } as unknown as IngestHttpClient;
  return { client, requested };
}

beforeEach(() => {
  jest.resetAllMocks();
  findUnique.mockResolvedValue(null);
  update.mockResolvedValue({});
  findMany.mockResolvedValue([]);
});

describe('relookDeadWebsites', () => {
  it('moves a seed to the website its Wikipedia article names now', async () => {
    findMany.mockResolvedValueOnce([{ id: 's1', name: 'Acme Steel', domain: 'acmesteel.in' }]);
    const { client } = http({
      [`${WIKI}Acme_Steel`]: article('https://www.acme.com/'),
      'https://www.acme.com/': page('Acme'),
    });
    await expect(relookDeadWebsites({ http: client, batch: 10 })).resolves.toEqual({
      looked: 1,
      found: 1,
    });
    expect(update).toHaveBeenCalledWith({
      where: { id: 's1' },
      data: expect.objectContaining({
        website: 'https://www.acme.com/',
        domain: 'acme.com',
        lastFingerprintAt: null,
        lastStatus: null,
        lastError: null,
        probedKinds: { push: DEAD_WEBSITE_RELOOKUP },
      }),
    });
  });

  it('asks for the articles and nothing else when none names a website', async () => {
    findMany.mockResolvedValueOnce([{ id: 's1', name: 'Acme Steel', domain: 'acmesteel.in' }]);
    const { client, requested } = http({ 'https://acmesteel.com/': page('Acme Steel') });
    await expect(relookDeadWebsites({ http: client, batch: 10 })).resolves.toEqual({
      looked: 1,
      found: 0,
    });
    expect(requested.length).toBeGreaterThan(0);
    expect(requested.every((url) => url.startsWith(WIKI))).toBe(true);
  });

  it('never takes a "for sale" page, the dead domain itself, or one another seed has', async () => {
    findMany.mockResolvedValueOnce([
      { id: 's1', name: 'Alpha Steel', domain: 'alpha.in' },
      { id: 's2', name: 'Bravo Steel', domain: 'bravo.in' },
      { id: 's3', name: 'Charlie Foods', domain: 'charlie.in' },
    ]);
    findUnique.mockImplementation(async ({ where }: { where: { domain: string } }) =>
      where.domain === 'charliefoods.com' ? { id: 'other' } : null
    );
    const { client, requested } = http({
      [`${WIKI}Alpha_Steel`]: article('https://alpha.com/'),
      'https://alpha.com/':
        '<html><head><title>alpha.com is for sale</title></head><body>Buy this domain</body></html>',
      [`${WIKI}Bravo_Steel`]: article('https://www.bravo.in/'),
      [`${WIKI}Charlie_Foods`]: article('https://charliefoods.com/'),
      'https://charliefoods.com/': page('Charlie Foods'),
    });
    await expect(relookDeadWebsites({ http: client, batch: 10 })).resolves.toEqual({
      looked: 3,
      found: 0,
    });
    expect(requested).not.toContain('https://www.bravo.in/');
    for (const call of update.mock.calls) {
      expect(call[0].data).toEqual({
        probedKinds: { push: DEAD_WEBSITE_RELOOKUP },
        lastProbeAt: expect.any(Date),
      });
    }
  });
});

describe('a lookup the engine holds back', () => {
  const seeds = [
    { id: 's1', name: 'Alpha Steel', domain: 'alpha.in' },
    { id: 's2', name: 'Bravo Steel', domain: 'bravo.in' },
    { id: 's3', name: 'Charlie Foods', domain: 'charlie.in' },
  ];

  it.each([
    ['for a website', findSeedWebsites, WIKIPEDIA_LOOKUP],
    ['for a dead website', relookDeadWebsites, DEAD_WEBSITE_RELOOKUP],
  ])('%s ends the batch, and leaves its seed due', async (_what, lookUp, mark) => {
    findMany.mockResolvedValueOnce(seeds);
    const { client, requested } = http({}, [`${WIKI}Bravo_Steel`]);
    await expect(lookUp({ http: client, batch: 10 })).resolves.toEqual({ looked: 1, found: 0 });
    // Alpha was looked up; Bravo wasn't, and is asked about another time
    expect(update).toHaveBeenCalledTimes(1);
    expect(update.mock.calls[0][0]).toMatchObject({
      where: { id: 's1' },
      data: { probedKinds: { push: mark } },
    });
    expect(requested.some((url) => /Bravo|Charlie/.test(url))).toBe(false);
  });
});
