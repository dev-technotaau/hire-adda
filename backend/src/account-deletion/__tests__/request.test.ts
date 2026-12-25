/**
 * Asking for an account to be deleted, and keeping it after all
 * (account-deletion/request.ts, 23 Dec 2026).
 */
const prisma = {
  user: { findUnique: jest.fn(), update: jest.fn(), updateMany: jest.fn(), count: jest.fn() },
  companyProfile: { findUnique: jest.fn(), count: jest.fn() },
  employerTeamMember: { count: jest.fn(), findMany: jest.fn() },
  jobPost: { count: jest.fn() },
};
const withLock = jest.fn();
const verifyReauth = jest.fn();
const reauthMethods = jest.fn();
const stopAutopay = jest.fn();
const chargeableSubscriptions = jest.fn();
const closeHiring = jest.fn();
const releaseSeats = jest.fn();
const revokeAllUserTokens = jest.fn();
const revokeAllSessions = jest.fn();
const announceEnded = jest.fn();
const notifyRequested = jest.fn();
const notifyKept = jest.fn();

jest.mock('../../config/prisma', () => ({ prisma }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../utils/distributed-lock', () => ({
  withLock: (...a: unknown[]) => withLock(...a),
}));
jest.mock('../../services/reauth.service', () => ({
  verifyReauth: (...a: unknown[]) => verifyReauth(...a),
  reauthMethods: (...a: unknown[]) => reauthMethods(...a),
}));
jest.mock('../billing', () => ({
  stopAutopay: (...a: unknown[]) => stopAutopay(...a),
  chargeableSubscriptions: (...a: unknown[]) => chargeableSubscriptions(...a),
}));
jest.mock('../hiring', () => ({ closeHiring: (...a: unknown[]) => closeHiring(...a) }));
jest.mock('../../services/team.service', () => ({
  releaseSeatsForDeletedAccount: (...a: unknown[]) => releaseSeats(...a),
}));
jest.mock('../../services/token.service', () => ({
  revokeAllUserTokens: (...a: unknown[]) => revokeAllUserTokens(...a),
}));
jest.mock('../../services/session.service', () => ({
  sessionService: {
    revokeAllSessions: (...a: unknown[]) => revokeAllSessions(...a),
    announceEnded: (...a: unknown[]) => announceEnded(...a),
  },
}));
jest.mock('../../services/notification.service', () => ({
  notificationService: {
    notifyAccountDeletionRequested: (...a: unknown[]) => notifyRequested(...a),
    notifyAccountKept: (...a: unknown[]) => notifyKept(...a),
  },
}));

import { deletionOverview, keepAccount, requestAccountDeletion } from '../request';
import { assertAccountStays, deletesOn, KEEP_ACCOUNT_DAYS } from '../terms';

const DAY = 24 * 60 * 60 * 1000;
const PROOF = { password: 'right' };
const account = (role: string, deletionRequestedAt: Date | null = null) =>
  prisma.user.findUnique.mockResolvedValue({ role, deletionRequestedAt });
const settled = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(() => {
  jest.clearAllMocks();
  withLock.mockImplementation((_key: string, _ttl: number, run: () => unknown) => run());
  verifyReauth.mockResolvedValue(undefined);
  reauthMethods.mockResolvedValue(['password']);
  stopAutopay.mockResolvedValue({ stopped: 0, failed: 0 });
  chargeableSubscriptions.mockResolvedValue([]);
  closeHiring.mockResolvedValue({ closed: 0, failed: 0 });
  releaseSeats.mockResolvedValue(undefined);
  revokeAllSessions.mockResolvedValue(['this-one', 'phone']);
  notifyRequested.mockResolvedValue(undefined);
  notifyKept.mockResolvedValue(undefined);
  prisma.user.updateMany.mockResolvedValue({ count: 1 });
  prisma.user.count.mockResolvedValue(0);
  prisma.companyProfile.count.mockResolvedValue(0);
  prisma.companyProfile.findUnique.mockResolvedValue(null);
  prisma.employerTeamMember.findMany.mockResolvedValue([]);
  prisma.jobPost.count.mockResolvedValue(0);
});

describe('asking', () => {
  it('deletes a day before the 30 the site promises', () => {
    expect(KEEP_ACCOUNT_DAYS).toBe(29);
    const asked = new Date('2026-12-23T06:30:00Z');
    expect(deletesOn(asked).toISOString()).toBe('2027-01-21T06:30:00.000Z');
  });

  it('notes it, stops charges and hiring, and ends every session', async () => {
    account('CANDIDATE');
    const before = Date.now();
    const { deletesAt } = await requestAccountDeletion('user-1', PROOF, 'this-one');
    expect(verifyReauth).toHaveBeenCalledWith('user-1', PROOF, 'delete-account');
    const { data } = prisma.user.update.mock.calls[0][0];
    expect(data.deletionRequestedAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(deletesAt.getTime() - data.deletionRequestedAt.getTime()).toBe(29 * DAY);
    expect(stopAutopay).toHaveBeenCalledWith('user-1');
    expect(closeHiring).toHaveBeenCalledWith('user-1');
    expect(revokeAllUserTokens).toHaveBeenCalledWith('user-1');
    expect(revokeAllSessions).toHaveBeenCalledWith('user-1');
    // The browser that asked is signing out by itself
    expect(announceEnded).toHaveBeenCalledWith({ sessionIds: ['phone'] }, 'revoked');
    await settled();
    expect(notifyRequested).toHaveBeenCalledWith('user-1', deletesAt);
  });

  it('changes nothing without the right password', async () => {
    account('CANDIDATE');
    verifyReauth.mockRejectedValue(new Error('Incorrect password'));
    await expect(requestAccountDeletion('user-1', { password: 'wrong' })).rejects.toThrow(
      'Incorrect password'
    );
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(stopAutopay).not.toHaveBeenCalled();
    expect(revokeAllSessions).not.toHaveBeenCalled();
  });

  it('keeps the first date when it was asked for already', async () => {
    const first = new Date('2026-12-01T00:00:00Z');
    account('CANDIDATE', first);
    const { deletesAt } = await requestAccountDeletion('user-1', PROOF);
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(deletesAt).toEqual(deletesOn(first));
  });

  it('is refused to a staff account, before any password is checked', async () => {
    account('ADMIN');
    await expect(requestAccountDeletion('admin-1', PROOF)).rejects.toMatchObject({
      code: 'STAFF_ACCOUNT',
    });
    expect(verifyReauth).not.toHaveBeenCalled();
  });

  it('is refused to an owner whose company has a team, and nothing is noted', async () => {
    account('EMPLOYER');
    releaseSeats.mockRejectedValue(new Error('Acme has team members'));
    await expect(requestAccountDeletion('owner-1', PROOF)).rejects.toThrow('team members');
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(closeHiring).not.toHaveBeenCalled();
  });

  it('still stands when Razorpay can’t be reached: the purge tries again', async () => {
    account('CANDIDATE');
    stopAutopay.mockRejectedValue(new Error('Razorpay is down'));
    await expect(requestAccountDeletion('user-1', PROOF)).resolves.toHaveProperty('deletesAt');
    expect(prisma.user.update).toHaveBeenCalled();
  });

  it('waits its turn while the purge has the account', async () => {
    account('CANDIDATE');
    withLock.mockResolvedValue(null);
    await expect(requestAccountDeletion('user-1', PROOF)).rejects.toMatchObject({
      code: 'ACCOUNT_DELETION_BUSY',
    });
  });
});

describe('keeping it', () => {
  it('takes the request back and says so', async () => {
    const before = Date.now();
    await expect(keepAccount('user-1')).resolves.toEqual({ kept: true });
    const { where, data } = prisma.user.updateMany.mock.calls[0][0];
    expect(where.id).toBe('user-1');
    // Only a request whose day hasn't come
    expect(Math.abs(where.deletionRequestedAt.gt.getTime() - (before - 29 * DAY))).toBeLessThan(
      5000
    );
    expect(data).toEqual({ deletionRequestedAt: null });
    await settled();
    expect(notifyKept).toHaveBeenCalledWith('user-1');
  });

  it('is refused once the day has come: part of the account may be gone already', async () => {
    prisma.user.updateMany.mockResolvedValue({ count: 0 });
    prisma.user.count.mockResolvedValue(1);
    await expect(keepAccount('user-1')).rejects.toMatchObject({
      code: 'ACCOUNT_DELETION_STARTED',
    });
    await settled();
    expect(notifyKept).not.toHaveBeenCalled();
  });

  it('says nothing when there was no request', async () => {
    prisma.user.updateMany.mockResolvedValue({ count: 0 });
    await expect(keepAccount('user-1')).resolves.toEqual({ kept: false });
    await settled();
    expect(notifyKept).not.toHaveBeenCalled();
  });
});

describe('something new on an account that is going', () => {
  it('is refused, with the date and how to keep the account', async () => {
    account('CANDIDATE', new Date('2026-12-23T06:30:00Z'));
    await expect(assertAccountStays('user-1', 'apply to jobs')).rejects.toMatchObject({
      statusCode: 409,
      code: 'ACCOUNT_DELETION_PENDING',
      message: 'This account will be deleted on 21 Jan 2027. Keep it (Settings) to apply to jobs.',
    });
  });

  it('is fine on every other', async () => {
    account('CANDIDATE');
    await expect(assertAccountStays('user-1', 'apply to jobs')).resolves.toBeUndefined();
  });
});

describe('what the settings page is told', () => {
  it('has an employer’s open jobs, teams and autopay', async () => {
    account('EMPLOYER');
    prisma.jobPost.count.mockResolvedValue(3);
    prisma.employerTeamMember.findMany.mockResolvedValue([{ company: { companyName: 'Zenith' } }]);
    chargeableSubscriptions.mockResolvedValue([{ id: 'sub-1', status: 'ACTIVE' }]);
    await expect(deletionOverview('emp-1')).resolves.toMatchObject({
      requestedAt: null,
      blocked: null,
      openJobs: 3,
      teams: ['Zenith'],
      autopay: true,
    });
  });

  it('says why an owner with a team can’t ask yet', async () => {
    account('EMPLOYER');
    prisma.companyProfile.findUnique.mockResolvedValue({ id: 'co-1', companyName: 'Acme' });
    prisma.employerTeamMember.count.mockResolvedValue(2);
    const { blocked } = await deletionOverview('owner-1');
    expect(blocked).toMatch(/^Acme has team members\./);
  });

  it('says that a company page they had claimed stays', async () => {
    account('EMPLOYER');
    prisma.companyProfile.count.mockResolvedValue(1);
    await expect(deletionOverview('emp-1')).resolves.toMatchObject({ companyPageStays: true });
  });

  it('gives the date set when it was asked for', async () => {
    const asked = new Date('2026-12-20T00:00:00Z');
    account('CANDIDATE', asked);
    await expect(deletionOverview('user-1')).resolves.toMatchObject({
      requestedAt: asked,
      deletesAt: deletesOn(asked),
    });
  });
});
