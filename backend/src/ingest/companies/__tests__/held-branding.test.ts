/**
 * A look for a company's logo that the engine holds back (26 Dec 2026): a stop,
 * a daily limit or the crawler's proxy. The company did nothing and lacks
 * nothing: it is left as it was, still due, and the rest of the round waits.
 */
import { crawlContext } from '../../http/crawl-context';
import { CrawlHeldError } from '../../http/held';

const due = jest.fn();
const updateCompany = jest.fn();
const request = jest.fn();
const locks = { taken: 0, given: 0 };
const contexts: unknown[] = [];

jest.mock('../../../config/prisma', () => ({
  prisma: {
    companyProfile: {
      findMany: async () => due(),
      findUnique: async ({ where }: { where: { id: string } }) => ({
        id: where.id,
        slug: where.id,
        companyName: 'Acme',
        origin: 'EXTERNAL',
        claimStatus: 'UNCLAIMED',
        userId: null,
        mergedIntoId: null,
        publicSearchable: true,
        logo: null,
        coverImage: null,
        website: null,
        externalBranding: null,
      }),
      update: async (args: unknown) => updateCompany(args),
    },
    externalJobLink: {
      findMany: async () => [
        {
          id: 'l1',
          sourceId: 's1',
          boardId: null,
          sourceUrl: 'https://careers.acme.in/jobs/1',
          normalised: {},
        },
      ],
    },
  },
}));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../../services/cache-tags', () => ({ SEARCH_TAGS: {}, bumpTags: jest.fn() }));
jest.mock('../../../utils/distributed-lock', () => ({
  acquireLock: async () => `token-${++locks.taken}`,
  releaseLock: async () => ++locks.given,
}));
jest.mock('../../../utils/egress-proxy', () => ({ outsideFetch: jest.fn() }));
jest.mock('../../http/client', () => ({
  ingestHttp: {
    request: (...args: unknown[]) => {
      contexts.push(crawlContext());
      return request(...args);
    },
  },
}));
jest.mock('../../runner/context', () => ({
  loadSource: async () => ({ id: 's1', key: 'careers-jsonld', kind: 'JSONLD', config: {} }),
  policiesFor: async () => ({
    policy: { permissions: { allowLogo: true } },
    fields: { logo: true },
  }),
}));

import { brandDueCompanies, refetchCompanyBranding } from '../branding';

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(locks, { taken: 0, given: 0 });
  contexts.length = 0;
  due.mockReturnValue([{ id: 'c1' }, { id: 'c2' }]);
  updateCompany.mockResolvedValue({});
});

it('ends the round with nothing saved: both companies stay due', async () => {
  request.mockRejectedValue(new CrawlHeldError('stopped', 'The engine is stopped'));
  expect(await brandDueCompanies()).toEqual({
    checked: 0,
    branded: 0,
    covers: 0,
    errors: 0,
    held: 'The engine is stopped',
  });
  expect(request).toHaveBeenCalledTimes(1);
  expect(updateCompany).not.toHaveBeenCalled();
  // Free for the next look
  expect(locks).toEqual({ taken: 1, given: 1 });
  expect(contexts).toEqual([{ purpose: 'logo' }]);
});

it('tells whoever pressed "Fetch again" why, whatever the engine’s state', async () => {
  request.mockRejectedValue(
    new CrawlHeldError('new_websites', "Today's 300 new websites are used up")
  );
  await expect(refetchCompanyBranding('c1')).rejects.toMatchObject({
    statusCode: 409,
    code: 'CRAWL_HELD',
    message: "Today's 300 new websites are used up",
  });
  expect(contexts[0]).toEqual({ purpose: 'logo', person: true });
});
