/**
 * The government watch stops when the engine does (23 Nov 2026): it asks
 * before each page, and a stop ends the round there.
 */
const findDue = jest.fn();
const findWatch = jest.fn();
const updateWatch = jest.fn();
const request = jest.fn();

jest.mock('../../../config/prisma', () => ({
  prisma: {
    govNoticeWatch: {
      findMany: (...args: unknown[]) => findDue(...args),
      findUnique: (...args: unknown[]) => findWatch(...args),
      update: (...args: unknown[]) => updateWatch(...args),
    },
  },
}));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('../../../middleware/error', () => ({ AppError: class AppError extends Error {} }));
jest.mock('../../http/client', () => ({
  ingestHttp: { request: (...args: unknown[]) => request(...args) },
}));
jest.mock('../../notify/admin', () => ({ notifyAdmins: jest.fn() }));

import { CrawlHeldError } from '../../http/held';
import { runGovWatches } from '../watch';

beforeEach(() => {
  findDue.mockReset();
  findDue.mockResolvedValue([{ id: 'w1' }, { id: 'w2' }]);
  findWatch.mockReset();
  findWatch.mockImplementation(async ({ where }: { where: { id: string } }) => ({
    id: where.id,
    url: `https://ssc.gov.in/notices/${where.id}`,
  }));
  updateWatch.mockReset();
  updateWatch.mockResolvedValue({});
  // The page is unreachable: recorded, no links read
  request.mockReset();
  request.mockResolvedValue({ outcome: 'network_error', error: 'timeout' });
});

it('reads no page once the engine is held back', async () => {
  const keepGoing = jest.fn(async () => false);
  expect(await runGovWatches({ keepGoing })).toEqual({ checked: 0, newLinks: 0, stopped: true });
  expect(request).not.toHaveBeenCalled();
});

it('a stop between pages ends the round', async () => {
  const answers = [true];
  const keepGoing = jest.fn(async () => answers.shift() ?? false);
  expect(await runGovWatches({ keepGoing })).toEqual({ checked: 1, newLinks: 0, stopped: true });
  expect(request).toHaveBeenCalledTimes(1);
  expect(keepGoing).toHaveBeenCalledTimes(2);
});

it('a page the engine held back ends the round, and its watch stays due', async () => {
  request
    .mockResolvedValueOnce({ outcome: 'network_error', error: 'timeout' })
    .mockRejectedValue(new CrawlHeldError('stopped', 'The engine is stopped'));
  expect(await runGovWatches()).toEqual({ checked: 1, newLinks: 0, stopped: true });
  // Only the page that was read is written down
  expect(updateWatch.mock.calls.map(([args]) => args.where.id)).toEqual(['w1']);
});

it('without the question, every due page is read', async () => {
  expect(await runGovWatches()).toEqual({ checked: 2, newLinks: 0 });
  expect(request).toHaveBeenCalledTimes(2);
});
