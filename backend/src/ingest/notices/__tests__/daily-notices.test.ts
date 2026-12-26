/**
 * At most 20 employer notices a day, oldest first (owner decision, 24 Nov 2026).
 * On 30 Oct 2026, 444 went out in ten minutes and 219 bounced, and 2,557 wait
 * today: approving a board must never send them all at once again.
 */
const queueAdd = jest.fn();
const send = jest.fn();
const updateNotice = jest.fn();
const findNotices = jest.fn();
const day = { left: 20 };

const notice = {
  id: 'n1',
  boardId: 'b1',
  status: 'PENDING',
  recipient: 'careers@acme.in',
  board: {
    id: 'b1',
    boardKey: 'acme',
    displayName: 'Acme',
    lastIndiaCount: 3,
    careersUrl: null,
    companyId: null,
    postsForOthers: true,
    source: { displayName: 'Lever' },
  },
};

jest.mock('../../../config/prisma', () => ({
  prisma: {
    jobSourceBoard: {
      findUnique: async () => ({
        ...notice.board,
        status: 'ACTIVE',
        sourceId: 's1',
        careersContact: 'careers@acme.in',
        noticeContact: 'careers@acme.in',
        primaryDomain: 'acme.in',
        company: null,
        source: { route: {}, fieldPolicy: null },
      }),
      findMany: async () => [],
      update: async () => ({}),
    },
    employerNotice: {
      findUnique: async () => notice,
      findMany: (...args: unknown[]) => findNotices(...args),
      create: async () => ({ id: 'n2' }),
      update: (args: unknown) => updateNotice(args),
      updateMany: async () => ({ count: 0 }),
      count: async () => 0,
    },
    employerNoticeEvent: {
      create: async () => ({}),
      findMany: async () => [],
      count: async () => 0,
    },
    emailSendLog: { create: async () => ({ id: 'log' }) },
    systemConfig: { findUnique: async () => null, upsert: async () => ({}) },
  },
}));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('../../../config/env', () => ({ env: {} }));
jest.mock('../../../services/cache-tags', () => ({ SEARCH_TAGS: {}, bumpTags: jest.fn() }));
jest.mock('../../../services/indexnow.service', () => ({ companyUrl: (slug: string) => slug }));
jest.mock('../../../services/email-template.service', () => ({
  previewTemplate: async () => ({ subject: 'Your roles on Hire Adda', html: '<p>', text: '' }),
}));
jest.mock('../../../services/email-sender.service', () => ({
  getDefaultSender: async () => ({ fromName: 'Hire Adda', fromEmail: 'hello@hireadda.in' }),
}));
jest.mock('../../../services/email.service', () => ({
  sendRawEmail: (...args: unknown[]) => send(...args),
}));
jest.mock('../../limits', () => ({
  noticesLeft: async () => day.left,
  takeNotice: async () => day.left > 0 && day.left-- > 0,
  returnNotice: async () => void day.left++,
}));
jest.mock('../../queues', () => ({
  ingestItemsQueue: {},
  ingestNoticeQueue: {
    add: (...args: unknown[]) => queueAdd(...args),
    getJobCounts: async () => ({ waiting: 0, active: 0 }),
  },
}));
jest.mock('../../persist/lifecycle', () => ({ ExternalCloseReason: {} }));
jest.mock('../listing', () => ({
  boardHasLiveJob: async () => true,
  companyJobsPath: async () => null,
  linkBoardsToCompanies: async () => 0,
}));
jest.mock('../template', () => ({
  approvedNoticeVersion: async () => ({
    templateId: 't1',
    version: 2,
    subject: 's',
    htmlBody: 'h',
  }),
}));
jest.mock('../tokens', () => ({ makeToken: () => 'token' }));
jest.mock('../../notify/admin', () => ({ notifyAdmins: jest.fn() }));
jest.mock('../../runner/context', () => ({
  policiesFor: async () => ({ policy: { boards: { noticePeriodDays: 0 } } }),
}));

import { createNotice, processNoticePeriods, sendNotice } from '../notices';

beforeEach(() => {
  jest.clearAllMocks();
  day.left = 20;
  send.mockResolvedValue({
    messageId: 'm1',
    accepted: ['careers@acme.in'],
    rejected: [],
    response: '250 OK',
  });
  findNotices.mockResolvedValue([]);
  updateNotice.mockResolvedValue({});
  queueAdd.mockResolvedValue({});
});

it('sends one while the day has room', async () => {
  await sendNotice('n1');
  expect(send).toHaveBeenCalledTimes(1);
  expect(day.left).toBe(19);
  expect(updateNotice.mock.calls[0][0].data.status).toBe('SENT');
});

it('leaves it waiting, untouched, once the day’s have all gone', async () => {
  day.left = 0;
  await sendNotice('n1');
  expect(send).not.toHaveBeenCalled();
  expect(updateNotice).not.toHaveBeenCalled();
});

it('gives the day back a notice our mail server never took', async () => {
  send.mockRejectedValue(new Error('connect ECONNREFUSED'));
  await expect(sendNotice('n1')).rejects.toThrow('ECONNREFUSED');
  expect(day.left).toBe(20);
  expect(updateNotice.mock.calls[0][0].data.status).toBe('FAILED');
});

it('picks the oldest that can go, no more than the day has left', async () => {
  day.left = 7;
  findNotices.mockResolvedValue([{ id: 'old' }, { id: 'newer' }]);
  expect(await processNoticePeriods()).toMatchObject({ queued: 2 });
  expect(findNotices.mock.calls[0][0]).toMatchObject({ orderBy: { createdAt: 'asc' }, take: 7 });
  expect(queueAdd.mock.calls.map(([, data]) => data)).toEqual([
    { noticeId: 'old' },
    { noticeId: 'newer' },
  ]);

  day.left = 0;
  findNotices.mockClear();
  expect(await processNoticePeriods()).toMatchObject({ queued: 0 });
  expect(findNotices).not.toHaveBeenCalled();
});

it('approving boards queues nothing by itself; a person’s own notice goes at once', async () => {
  await createNotice('b1', null);
  expect(queueAdd).not.toHaveBeenCalled();
  await createNotice('b1', 'staff-1');
  expect(queueAdd).toHaveBeenCalledWith('send', { noticeId: 'n2' }, { jobId: 'notice-n2' });
});
