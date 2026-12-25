/**
 * Asking for "Download my data", making it and handing it over
 * (services/account-export/requests.ts, 23 Dec 2026). Before, the request went
 * to a queue no worker read, and nobody was ever sent anything.
 */
const table = {
  findFirst: jest.fn(),
  findUnique: jest.fn(),
  findMany: jest.fn(),
  create: jest.fn(),
  update: jest.fn(),
  updateMany: jest.fn(),
  delete: jest.fn(),
};
const prisma = { accountDataExport: table, user: { findUnique: jest.fn() } };
const withLock = jest.fn();
const isR2Configured = jest.fn();
const putBufferToR2 = jest.fn();
const deleteFileFromR2 = jest.fn();
const listObjectKeys = jest.fn();
const queueAdd = jest.fn();
const buildAccountArchive = jest.fn();
const send = jest.fn();
const sendWhatsappTemplate = jest.fn();

jest.mock('../../../config/prisma', () => ({ prisma }));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../../utils/distributed-lock', () => ({
  withLock: (...a: unknown[]) => withLock(...a),
}));
jest.mock('../../storage.service', () => ({
  isR2Configured: () => isR2Configured(),
  putBufferToR2: (...a: unknown[]) => putBufferToR2(...a),
  deleteFileFromR2: (...a: unknown[]) => deleteFileFromR2(...a),
  listObjectKeys: (...a: unknown[]) => listObjectKeys(...a),
}));
jest.mock('../../../jobs/scheduler.queue', () => ({
  schedulerQueue: { add: (...a: unknown[]) => queueAdd(...a) },
}));
jest.mock('../archive', () => ({
  buildAccountArchive: (...a: unknown[]) => buildAccountArchive(...a),
}));
jest.mock('../../notification.service', () => ({
  notificationService: {
    send: (...a: unknown[]) => send(...a),
    sendWhatsappTemplate: (...a: unknown[]) => sendWhatsappTemplate(...a),
  },
}));
jest.mock('../../../templates/email/data-export', () => ({
  userDataExportReady: (name: string, until: string, page: string) => ({
    subject: 'ready',
    html: `${name} ${until} ${page}`,
    text: '',
  }),
}));
jest.mock('../../../templates/whatsapp', () => ({ dataExportReadyWhatsapp: () => ({}) }));

import {
  accountExportFile,
  accountExportState,
  deleteAccountExportFiles,
  deleteExpiredAccountExports,
  makeAccountExport,
  requestAccountExport,
} from '../requests';

const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
const ago = (ms: number) => new Date(Date.now() - ms);
const row = (over: Record<string, unknown> = {}) => ({
  id: 'exp-1',
  userId: 'user-1',
  requestedAt: ago(MIN),
  readyAt: null,
  failedAt: null,
  expiresAt: null,
  fileKey: null,
  fileSize: null,
  downloadedAt: null,
  ...over,
});
const ready = (over: Record<string, unknown> = {}) =>
  row({
    readyAt: ago(DAY),
    expiresAt: new Date(Date.now() + 6 * DAY),
    fileKey: 'account-exports/user-1/exp-1/hire-adda-data-2026-12-23.zip',
    fileSize: 1234,
    ...over,
  });

beforeEach(() => {
  jest.clearAllMocks();
  withLock.mockImplementation((_key: string, _ttl: number, run: () => unknown) => run());
  isR2Configured.mockReturnValue(true);
  table.findFirst.mockResolvedValue(null);
  table.create.mockImplementation(async () => row({ requestedAt: new Date() }));
  table.update.mockResolvedValue({});
  table.updateMany.mockResolvedValue({ count: 1 });
  table.delete.mockResolvedValue({});
  putBufferToR2.mockResolvedValue(undefined);
  deleteFileFromR2.mockResolvedValue(undefined);
  queueAdd.mockResolvedValue({});
  buildAccountArchive.mockResolvedValue(Buffer.from('zip'));
  prisma.user.findUnique.mockResolvedValue({
    email: 'priya@example.com',
    firstName: 'Priya',
    role: 'CANDIDATE',
  });
  send.mockResolvedValue(undefined);
  sendWhatsappTemplate.mockResolvedValue(undefined);
});

describe('asking', () => {
  it('starts one in the background', async () => {
    await expect(requestAccountExport('user-1')).resolves.toMatchObject({
      status: 'PREPARING',
      id: 'exp-1',
    });
    expect(queueAdd).toHaveBeenCalledWith(
      'account-data-export',
      { exportId: 'exp-1' },
      expect.objectContaining({ attempts: 3 })
    );
  });

  it('gives back the one being made, or ready, instead of a second', async () => {
    table.findFirst.mockResolvedValue(row());
    await expect(requestAccountExport('user-1')).resolves.toMatchObject({ status: 'PREPARING' });
    table.findFirst.mockResolvedValue(ready());
    await expect(requestAccountExport('user-1')).resolves.toMatchObject({
      status: 'READY',
      fileSize: 1234,
    });
    expect(table.create).not.toHaveBeenCalled();
    expect(queueAdd).not.toHaveBeenCalled();
  });

  it('makes a new one after a failure, a lost job, or the week', async () => {
    for (const old of [
      row({ failedAt: ago(MIN) }),
      row({ requestedAt: ago(2 * 60 * MIN) }),
      ready({ expiresAt: ago(MIN) }),
    ]) {
      table.create.mockClear();
      table.findFirst.mockResolvedValue(old);
      await requestAccountExport('user-1');
      expect(table.create).toHaveBeenCalledTimes(1);
    }
  });

  it('never says it is being made when it could not be queued', async () => {
    queueAdd.mockRejectedValue(new Error('Redis is down'));
    await expect(requestAccountExport('user-1')).rejects.toThrow('Redis is down');
    expect(table.delete).toHaveBeenCalledWith({ where: { id: 'exp-1' } });
  });
});

describe('making it', () => {
  it('stores the file privately, for 7 days, and tells its owner where to get it', async () => {
    table.findUnique.mockResolvedValue(row());
    await makeAccountExport('exp-1', false);
    const [, key, type] = putBufferToR2.mock.calls[0];
    expect(key).toMatch(/^account-exports\/user-1\/exp-1\/hire-adda-data-\d{4}-\d{2}-\d{2}\.zip$/);
    expect(type).toBe('application/zip');
    const { data } = table.updateMany.mock.calls[0][0];
    expect(data.expiresAt.getTime() - data.readyAt.getTime()).toBe(7 * DAY);
    const notice = send.mock.calls[0][0];
    expect(notice).toMatchObject({
      userId: 'user-1',
      link: '/candidate/settings?tab=privacy#download-my-data',
      isEssential: true,
    });
    // The page, never the file's own address
    expect(notice.emailOptions.html).toContain('/settings/data');
    expect(JSON.stringify(notice)).not.toContain('account-exports');
    // The WhatsApp message for exports says the file was emailed: it isn't
    expect(sendWhatsappTemplate).not.toHaveBeenCalled();
  });

  it('is made once, however often its job runs', async () => {
    table.findUnique.mockResolvedValue(ready());
    await makeAccountExport('exp-1', false);
    expect(buildAccountArchive).not.toHaveBeenCalled();
  });

  it('says it failed only after the last try', async () => {
    table.findUnique.mockResolvedValue(row());
    buildAccountArchive.mockRejectedValue(new Error('storage is down'));
    await expect(makeAccountExport('exp-1', false)).rejects.toThrow('storage is down');
    expect(table.updateMany).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    await expect(makeAccountExport('exp-1', true)).rejects.toThrow('storage is down');
    expect(table.updateMany).toHaveBeenCalledWith({
      where: { id: 'exp-1', readyAt: null },
      data: { failedAt: expect.any(Date) },
    });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('keeps no file for an account that was deleted meanwhile', async () => {
    table.findUnique.mockResolvedValue(row());
    table.updateMany.mockResolvedValue({ count: 0 });
    await makeAccountExport('exp-1', false);
    expect(deleteFileFromR2).toHaveBeenCalledWith(putBufferToR2.mock.calls[0][1]);
    expect(send).not.toHaveBeenCalled();
  });
});

describe('handing it over', () => {
  it('gives the file to its owner', async () => {
    table.findFirst.mockResolvedValue(ready());
    await expect(accountExportFile('user-1', 'exp-1')).resolves.toEqual({
      key: 'account-exports/user-1/exp-1/hire-adda-data-2026-12-23.zip',
      fileName: 'hire-adda-data-2026-12-23.zip',
      mimeType: 'application/zip',
    });
    expect(table.findFirst).toHaveBeenCalledWith({ where: { id: 'exp-1', userId: 'user-1' } });
  });

  it('gives nobody one that isn’t theirs, is over, or was deleted', async () => {
    for (const found of [null, ready({ expiresAt: ago(MIN) }), ready({ fileKey: null }), row()]) {
      table.findFirst.mockResolvedValue(found);
      await expect(accountExportFile('user-2', 'exp-1')).rejects.toMatchObject({
        code: 'DATA_EXPORT_NOT_FOUND',
      });
    }
  });

  it('shows the state the settings page reads', async () => {
    await expect(accountExportState('user-1')).resolves.toMatchObject({ status: 'NONE', id: null });
    table.findFirst.mockResolvedValue(row({ requestedAt: ago(2 * 60 * MIN) }));
    await expect(accountExportState('user-1')).resolves.toMatchObject({ status: 'FAILED' });
  });
});

describe('cleaning up', () => {
  it('deletes the files whose week is up, and tries a stubborn one again tomorrow', async () => {
    table.findMany.mockResolvedValue([
      { id: 'a', fileKey: 'account-exports/u/a/1.zip' },
      { id: 'b', fileKey: 'account-exports/u/b/1.zip' },
    ]);
    deleteFileFromR2.mockRejectedValueOnce(new Error('storage is down'));
    await expect(deleteExpiredAccountExports()).resolves.toBe(1);
    // Its row still names the file, or nothing would find it again
    expect(table.update).toHaveBeenCalledTimes(1);
    expect(table.update).toHaveBeenCalledWith({ where: { id: 'b' }, data: { fileKey: null } });
  });

  it('deletes every file of an account, page after page, and only that account’s', async () => {
    listObjectKeys
      .mockResolvedValueOnce({ objects: [{ key: 'account-exports/user-1/a.zip' }], nextToken: 'n' })
      .mockResolvedValueOnce({ objects: [{ key: 'account-exports/user-1/b.zip' }] });
    await expect(deleteAccountExportFiles('user-1')).resolves.toBe(2);
    expect(listObjectKeys).toHaveBeenCalledWith('account-exports/user-1/', undefined);
    listObjectKeys.mockClear();
    await expect(deleteAccountExportFiles('')).resolves.toBe(0);
    await expect(deleteAccountExportFiles('a/b')).resolves.toBe(0);
    expect(listObjectKeys).not.toHaveBeenCalled();
  });
});
