/**
 * Seeds whose website no longer exists (19 Nov 2026): looked up once more, on
 * Wikipedia, then at the same name's usual other endings, taken only when the
 * site there answers, isn't a "for sale" page and names the company.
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
import {
  DEAD_WEBSITE_RELOOKUP,
  distinctiveWords,
  domainVariants,
  namesCompany,
  relookDeadWebsites,
} from '../seed-websites';

const page = (title: string) =>
  `<html><head><title>${title}</title></head><body><h1>${title}</h1></body></html>`;

function http(answers: Record<string, string>) {
  const requested: string[] = [];
  const client = {
    request: async (url: string) => {
      requested.push(url);
      const body = answers[url];
      return body === undefined
        ? {
            outcome: 'network_error',
            status: 0,
            url,
            body: '',
            bytes: 0,
            error: 'fetch failed (ENOTFOUND)',
          }
        : { outcome: 'ok', status: 200, url, body, bytes: body.length };
    },
  } as unknown as IngestHttpClient;
  return { client, requested };
}

beforeEach(() => {
  jest.clearAllMocks();
  findUnique.mockResolvedValue(null);
  update.mockResolvedValue({});
});

describe('the words that name a company', () => {
  it('keeps the name’s own words, not its legal and trade words', () => {
    expect(distinctiveWords('Acme Infotech Pvt. Ltd.')).toEqual(['acme']);
    expect(distinctiveWords('Shree Sai Oto Tube Mill Ltd')).toEqual([
      'shree',
      'sai',
      'oto',
      'tube',
      'mill',
    ]);
  });

  it('finds a company named on a page', () => {
    expect(
      namesCompany(page('Acme Infotech – Software for Logistics'), 'Acme Infotech Pvt Ltd')
    ).toBe(true);
    expect(namesCompany(page('Acmeware Solutions'), 'Acme Infotech Pvt Ltd')).toBe(false);
    expect(namesCompany(page('Sai Tube Mill, Pune'), 'Shree Sai Oto Tube Mill Ltd')).toBe(false);
    expect(
      namesCompany(page('Shree Sai Oto Tube Mill — Pune'), 'Shree Sai Oto Tube Mill Ltd')
    ).toBe(true);
  });

  it('tries the same name at the usual other endings', () => {
    expect(domainVariants('acmeinfotech.in')).toEqual([
      'acmeinfotech.com',
      'acmeinfotech.co.in',
      'acmeinfotechindia.com',
      'acmeinfotech.net',
    ]);
  });
});

describe('relookDeadWebsites', () => {
  it('moves a seed to the website its name answers at now', async () => {
    findMany.mockResolvedValueOnce([
      { id: 's1', name: 'Acme Infotech Pvt Ltd', domain: 'acmeinfotech.in' },
    ]);
    findMany.mockResolvedValueOnce([]);
    const { client } = http({ 'https://acmeinfotech.com/': page('Acme Infotech') });
    await expect(relookDeadWebsites({ http: client, batch: 10 })).resolves.toEqual({
      looked: 1,
      found: 1,
    });
    expect(update).toHaveBeenCalledWith({
      where: { id: 's1' },
      data: expect.objectContaining({
        website: 'https://acmeinfotech.com/',
        domain: 'acmeinfotech.com',
        lastFingerprintAt: null,
        lastStatus: null,
        lastError: null,
        probedKinds: { push: DEAD_WEBSITE_RELOOKUP },
      }),
    });
  });

  it('never takes a "for sale" page, another company’s site, or a domain another seed has', async () => {
    findMany.mockResolvedValueOnce([
      { id: 's1', name: 'Acme Infotech Pvt Ltd', domain: 'acmeinfotech.in' },
      { id: 's2', name: 'Bravo Steels Ltd', domain: 'bravosteels.in' },
      { id: 's3', name: 'Charlie Foods Ltd', domain: 'charliefoods.in' },
    ]);
    findMany.mockResolvedValueOnce([]);
    findUnique.mockImplementation(async ({ where }: { where: { domain: string } }) =>
      where.domain === 'charliefoods.com' ? { id: 'other' } : null
    );
    const { client } = http({
      'https://acmeinfotech.com/':
        '<html><head><title>acmeinfotech.com is for sale</title></head><body>Buy this domain</body></html>',
      'https://bravosteels.com/': page('Bravo Travels – Holidays'),
      'https://charliefoods.com/': page('Charlie Foods'),
    });
    await expect(relookDeadWebsites({ http: client, batch: 10 })).resolves.toEqual({
      looked: 3,
      found: 0,
    });
    for (const call of update.mock.calls) {
      expect(call[0].data).toEqual({
        probedKinds: { push: DEAD_WEBSITE_RELOOKUP },
        lastProbeAt: expect.any(Date),
      });
    }
  });
});
