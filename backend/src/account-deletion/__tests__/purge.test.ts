/**
 * Deleting an account for good (account-deletion/purge.ts, 23 Dec 2026): the
 * order of its steps, and that one that fails leaves the account to be tried
 * again rather than half deleted.
 */
const steps: string[] = [];
const step =
  (name: string, result: unknown = undefined) =>
  async () => {
    steps.push(name);
    return result;
  };

const prisma = {
  user: {
    findUnique: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
    delete: jest.fn(),
  },
  companyProfile: { findUnique: jest.fn(), update: jest.fn(), deleteMany: jest.fn() },
  employerTeamMember: { deleteMany: jest.fn() },
  jobPost: { deleteMany: jest.fn() },
  companyClaim: { deleteMany: jest.fn() },
  companyJoinRequest: { deleteMany: jest.fn() },
  apiKey: { deleteMany: jest.fn() },
  webhookEndpoint: { deleteMany: jest.fn() },
  $transaction: jest.fn(),
};
const stopAutopay = jest.fn();
const keepInvoiceBuyers = jest.fn();
const deleteAccountFiles = jest.fn();
const forgetCopies = jest.fn();
const handOverToCompanies = jest.fn();
const keepRegistrationRecord = jest.fn();
const deleteOldRecords = jest.fn();
const settle = jest.fn();
const releaseSeats = jest.fn();
const prepareAccountDeletion = jest.fn();
const endAllForAccount = jest.fn();
const pseudonymiseAccount = jest.fn();
const recordSystemChanges = jest.fn();
const emailAdd = jest.fn();
const send = jest.fn();

jest.mock('../../config/prisma', () => ({ prisma }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../utils/distributed-lock', () => ({
  withLock: (_key: string, _ttl: number, run: () => unknown) => run(),
}));
jest.mock('../billing', () => ({
  stopAutopay: (...a: unknown[]) => stopAutopay(...a),
  keepInvoiceBuyers: (...a: unknown[]) => keepInvoiceBuyers(...a),
}));
jest.mock('../files', () => ({
  deleteAccountFiles: (...a: unknown[]) => deleteAccountFiles(...a),
}));
jest.mock('../forget', () => ({ forgetCopies: (...a: unknown[]) => forgetCopies(...a) }));
jest.mock('../handover', () => ({
  handOverToCompanies: (...a: unknown[]) => handOverToCompanies(...a),
}));
jest.mock('../records', () => ({
  keepRegistrationRecord: (...a: unknown[]) => keepRegistrationRecord(...a),
  deleteOldRecords: (...a: unknown[]) => deleteOldRecords(...a),
}));
jest.mock('../request', () => ({ settle: (...a: unknown[]) => settle(...a) }));
jest.mock('../../services/team.service', () => ({
  releaseSeatsForDeletedAccount: (...a: unknown[]) => releaseSeats(...a),
}));
jest.mock('../../services/assisted-hiring.service', () => ({
  prepareAccountDeletion: (...a: unknown[]) => prepareAccountDeletion(...a),
}));
jest.mock('../../services/session.service', () => ({
  sessionService: { endAllForAccount: (...a: unknown[]) => endAllForAccount(...a) },
}));
jest.mock('../../audit/retention', () => ({
  pseudonymiseAccount: (...a: unknown[]) => pseudonymiseAccount(...a),
}));
jest.mock('../../audit/system-changes', () => ({
  recordSystemChanges: (...a: unknown[]) => recordSystemChanges(...a),
}));
jest.mock('../../jobs/email.queue', () => ({
  emailQueue: { add: (...a: unknown[]) => emailAdd(...a) },
}));
jest.mock('../../services/notification.service', () => ({
  notificationService: { send: (...a: unknown[]) => send(...a) },
}));

import { deleteAccount, MOST_PER_RUN, purgeDeletedAccounts } from '../purge';

const NOW = new Date('2027-01-22T04:25:00Z');
const asked = (id: string, at: string) => ({
  id,
  email: `${id}@example.com`,
  isEmailVerified: true,
  firstName: 'Priya',
  deletionRequestedAt: new Date(at),
});
const DUE = asked('due', '2026-12-24T04:00:00Z');
const WAITING = asked('waiting', '2026-12-25T00:00:00Z');

beforeEach(() => {
  jest.clearAllMocks();
  steps.length = 0;
  prisma.user.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => ({
    id: where.id,
    email: `${where.id}@example.com`,
    role: 'CANDIDATE',
    mobileNumber: null,
    whatsappNumber: null,
  }));
  prisma.user.count.mockResolvedValue(1);
  prisma.user.findMany.mockResolvedValue([DUE, WAITING]);
  prisma.user.delete.mockImplementation(step('the account'));
  prisma.companyProfile.findUnique.mockResolvedValue(null);
  prisma.employerTeamMember.deleteMany.mockImplementation(step('team seats'));
  handOverToCompanies.mockImplementation(step('what is their company’s'));
  prisma.jobPost.deleteMany.mockImplementation(step('its jobs'));
  prisma.companyProfile.deleteMany.mockImplementation(step('its company'));
  stopAutopay.mockImplementation(step('autopay', { stopped: 0, failed: 0 }));
  keepInvoiceBuyers.mockImplementation(step('invoice buyers'));
  deleteAccountFiles.mockImplementation(step('files'));
  keepRegistrationRecord.mockImplementation(step('registration record'));
  forgetCopies.mockImplementation(step('copies elsewhere'));
  endAllForAccount.mockImplementation(step('sessions'));
  releaseSeats.mockImplementation(step('own seats'));
  prepareAccountDeletion.mockResolvedValue(null);
  pseudonymiseAccount.mockResolvedValue(undefined);
  recordSystemChanges.mockResolvedValue(undefined);
  emailAdd.mockResolvedValue(undefined);
  settle.mockResolvedValue({ failed: 0 });
  deleteOldRecords.mockResolvedValue(0);
  send.mockResolvedValue(undefined);
});

describe('one account', () => {
  it('stops charges first, and deletes the account only after its files and copies', async () => {
    await deleteAccount('user-1');
    expect(steps).toEqual([
      'autopay',
      'files',
      'registration record',
      'invoice buyers',
      'copies elsewhere',
      'sessions',
      'team seats',
      'what is their company’s',
      'its jobs',
      'its company',
      'the account',
    ]);
    expect(stopAutopay).toHaveBeenCalledWith('user-1', { now: true });
  });

  it('is not deleted while Razorpay could still charge it', async () => {
    stopAutopay.mockResolvedValue({ stopped: 0, failed: 1 });
    await expect(deleteAccount('user-1')).rejects.toMatchObject({ code: 'AUTOPAY_NOT_STOPPED' });
    expect(deleteAccountFiles).not.toHaveBeenCalled();
    expect(prisma.user.delete).not.toHaveBeenCalled();
  });

  it('is not deleted while a file of theirs is still stored', async () => {
    deleteAccountFiles.mockRejectedValue(new Error('storage is down'));
    await expect(deleteAccount('user-1')).rejects.toThrow('storage is down');
    expect(forgetCopies).not.toHaveBeenCalled();
    expect(prisma.user.delete).not.toHaveBeenCalled();
  });

  it('gives a company page our jobs engine made back as unclaimed', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'owner',
      email: 'o@example.com',
      role: 'EMPLOYER',
    });
    prisma.companyProfile.findUnique.mockResolvedValue({ id: 'co-1', origin: 'EXTERNAL' });
    await deleteAccount('owner');
    const update = prisma.companyProfile.update.mock.calls[0][0];
    expect(update.where).toEqual({ id: 'co-1' });
    expect(update.data).toMatchObject({ userId: null, claimStatus: 'UNCLAIMED', panNumber: null });
    // Only the owner's own jobs go: those from other sites stay
    expect(prisma.jobPost.deleteMany).toHaveBeenCalledWith({
      where: { companyId: 'co-1', origin: 'NATIVE' },
    });
  });
});

describe('the hourly run', () => {
  it('deletes those whose time is up, says goodbye, and leaves the rest', async () => {
    await expect(purgeDeletedAccounts(NOW)).resolves.toEqual({
      deleted: 1,
      failed: 0,
      waiting: 1,
      recordsDeleted: 0,
    });
    expect(prisma.user.delete).toHaveBeenCalledTimes(1);
    expect(prisma.user.delete).toHaveBeenCalledWith({ where: { id: 'due' } });
    expect(emailAdd).toHaveBeenCalledWith(
      'send-email',
      expect.objectContaining({ to: 'due@example.com' })
    );
    // What couldn't be stopped when they asked is tried again
    expect(settle).toHaveBeenCalledWith('waiting');
    expect(settle).toHaveBeenCalledTimes(1);
  });

  it('says goodbye only to an address they confirmed', async () => {
    prisma.user.findMany.mockResolvedValue([{ ...DUE, isEmailVerified: false }]);
    await expect(purgeDeletedAccounts(NOW)).resolves.toMatchObject({ deleted: 1 });
    expect(emailAdd).not.toHaveBeenCalled();
  });

  it('only ever reads candidates and employers', async () => {
    await purgeDeletedAccounts(NOW);
    expect(prisma.user.findMany.mock.calls[0][0].where).toEqual({
      deletionRequestedAt: { not: null },
      role: { in: ['CANDIDATE', 'EMPLOYER'] },
    });
  });

  it('leaves an account kept a moment ago, its jobs and its plan too', async () => {
    prisma.user.count.mockResolvedValue(0);
    await expect(purgeDeletedAccounts(NOW)).resolves.toMatchObject({ deleted: 0, failed: 0 });
    expect(prisma.user.delete).not.toHaveBeenCalled();
    expect(emailAdd).not.toHaveBeenCalled();
    expect(settle).not.toHaveBeenCalled();
  });

  it('deletes only so many in one run, and says when that leaves some late', async () => {
    const many = Array.from({ length: MOST_PER_RUN + 5 }, (_, i) =>
      asked(`u${i}`, '2026-12-20T00:00:00Z')
    );
    prisma.user.findMany.mockImplementation(async ({ where }: { where: { role: unknown } }) =>
      where.role === 'SUPER_ADMIN' ? [{ id: 'admin-1' }] : many
    );
    await expect(purgeDeletedAccounts(NOW)).resolves.toMatchObject({ deleted: MOST_PER_RUN });
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringMatching(/^5 accounts should have been/) })
    );
  });

  it('goes on after one that fails, and tells super admins once it is half a day late', async () => {
    const late = asked('late', '2026-12-20T00:00:00Z');
    prisma.user.findMany.mockImplementation(async ({ where }: { where: { role: unknown } }) =>
      where.role === 'SUPER_ADMIN' ? [{ id: 'admin-1' }] : [late, DUE]
    );
    deleteAccountFiles.mockImplementation(async ({ id }: { id: string }) => {
      if (id === 'late') throw new Error('storage is down');
    });
    await expect(purgeDeletedAccounts(NOW)).resolves.toMatchObject({ deleted: 1, failed: 1 });
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'admin-1', title: 'Account deletions are stuck' })
    );
  });
});
