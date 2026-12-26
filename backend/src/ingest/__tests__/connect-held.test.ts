/**
 * "Connect your ATS": a check of an employer's website that the engine holds back
 * (26 Dec 2026) decides nothing. The request still waits for its check, instead
 * of going to a reviewer as "not found on the website".
 */
const updateRequests = jest.fn();
const fingerprintWebsite = jest.fn();
const tellReviewers = jest.fn();

/** Whatever isn't named here finds nothing */
const empty = new Proxy(
  {},
  {
    get: (_target, method) =>
      jest.fn(async () => (method === 'findMany' ? [] : method === 'count' ? 0 : null)),
  }
);
const requests = [{ id: 'r1' }, { id: 'r2' }];
/** Someone at Acme with a confirmed address there: only then is its website read */
const company = {
  findUnique: async () => ({
    user: { email: 'hr@acme.in', isEmailVerified: true },
    teamMembers: [],
  }),
};
jest.mock('../../config/prisma', () => ({
  prisma: new Proxy(
    {},
    {
      get: (_target, table) =>
        table === 'atsConnectRequest'
          ? {
              findMany: async ({ where }: { where: { checkedAt: unknown } }) =>
                where.checkedAt === null ? requests : [],
              findUnique: async ({ where }: { where: { id: string } }) => ({
                id: where.id,
                status: 'PENDING',
                checkedAt: null,
                companyId: 'c1',
                sourceId: 's1',
                boardKey: 'acme',
                source: { key: 'lever', kind: 'LEVER' },
                company: { id: 'c1', companyName: 'Acme', website: 'https://acme.in/' },
              }),
              updateMany: async (args: unknown) => updateRequests(args),
            }
          : table === 'companyProfile'
            ? company
            : empty,
    }
  ),
}));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('../../utils/distributed-lock', () => ({
  withLock: (_key: string, _ttl: number, fn: () => Promise<unknown>) => fn(),
}));
jest.mock('../../services/staff-work-items', () => ({ workItem: () => ({}) }));
jest.mock('../companies/resolve', () => ({ addCompanyAlias: jest.fn() }));
jest.mock('../notify/admin', () => ({
  notifyAdmins: (...args: unknown[]) => tellReviewers(...args),
}));
jest.mock('../scheduler/operations', () => ({ createRun: jest.fn() }));
jest.mock('../engine', () => ({ runAllowed: async () => ({ ok: true }) }));
jest.mock('../http/client', () => ({ ingestHttp: {} }));
jest.mock('../discovery/fingerprint', () => ({
  fingerprintWebsite: (...args: unknown[]) => fingerprintWebsite(...args),
}));

import { runConnectChecks } from '../connect-ownership';
import { CrawlHeldError } from '../http/held';

beforeEach(() => {
  jest.clearAllMocks();
  updateRequests.mockResolvedValue({ count: 1 });
});

it('leaves the request waiting, and asks about no other', async () => {
  fingerprintWebsite.mockRejectedValue(new CrawlHeldError('stopped', 'The engine is stopped'));
  expect(await runConnectChecks()).toEqual({ checked: 0, connected: 0, toReview: 0 });
  expect(fingerprintWebsite).toHaveBeenCalledTimes(1);
  expect(updateRequests).not.toHaveBeenCalled();
  expect(tellReviewers).not.toHaveBeenCalled();
});

it('one whose website was read is decided', async () => {
  fingerprintWebsite.mockResolvedValue({ status: 'ok', ats: [], jobBoards: [] });
  expect(await runConnectChecks()).toMatchObject({ checked: 2 });
  expect(updateRequests).toHaveBeenCalledTimes(2);
});
