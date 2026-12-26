/**
 * POST /auth/firebase-login on an account someone made with a password and
 * never confirmed (26 Dec 2026): Firebase says the address is this person's,
 * so the account is taken over before its session is made. Until then the
 * sign-in worked, the email stayed unconfirmed and the old password waited.
 */
const users: { existing: Record<string, unknown> | null } = { existing: null };
const steps: string[] = [];
jest.mock('../../config/prisma', () => ({
  __esModule: true,
  default: { user: { findUnique: async () => users.existing, update: async () => ({}) } },
}));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
const token = {
  uid: 'firebase-1',
  email: 'Asha@Example.com',
  email_verified: true,
  firebase: { sign_in_provider: 'google.com' },
};
jest.mock('../../config/firebase', () => ({ auth: { verifyIdToken: async () => token } }));
const takenOver = jest.fn(async (account: object, _by: object) => {
  steps.push('taken over');
  return { ...account, isEmailVerified: true, password: null };
});
jest.mock('../../services/unconfirmed-account', () => ({
  takeOverUnconfirmed: (account: object, by: object) => takenOver(account, by),
}));
const signedIn = jest.fn(async (_user: object) => {
  steps.push('signed in');
  return { accessToken: 'a', refreshToken: 'r', sessionId: 's' };
});
jest.mock('../../services/auth.service', () => ({
  generateTokens: (user: object) => signedIn(user),
  getCurrentUser: async () => ({ id: 'u-1' }),
}));
jest.mock('../../services/mfa-challenge.service', () => ({ startMfaChallenge: async () => 'mfa' }));
jest.mock('../../kafka/producer', () => ({ publishEvent: jest.fn() }));
jest.mock('../../kafka/topics', () => ({ KafkaTopics: {} }));
jest.mock('../../tracking/ingest', () => ({ trackServerEvent: jest.fn(async () => undefined) }));
jest.mock('../../utils/cookie-helpers', () => ({ setTokenCookies: jest.fn() }));
jest.mock('../../utils/sign-in-checks', () => ({ runSignInChecks: jest.fn() }));

import type { Request, Response } from 'express';
import { firebaseLogin } from '../firebase-auth.controller';

const signIn = async () => {
  const next = jest.fn();
  const res = { status: jest.fn(), json: jest.fn(), locals: {} } as unknown as Response;
  (res.status as jest.Mock).mockReturnValue(res);
  await firebaseLogin(
    { body: { idToken: 'x' }, headers: {}, ip: '203.0.113.9' } as unknown as Request,
    res,
    next
  );
  return { next, res };
};
const account = {
  id: 'u-1',
  isActive: true,
  isSuspended: false,
  mfaEnabled: false,
  role: 'CANDIDATE',
};

beforeEach(() => {
  steps.length = 0;
  jest.clearAllMocks();
});

it('takes an unconfirmed account over first, then signs it in as it is now', async () => {
  users.existing = { ...account, isEmailVerified: false, password: 'theirs' };
  const { next } = await signIn();
  expect(next).not.toHaveBeenCalled();
  expect(takenOver).toHaveBeenCalledWith(users.existing, { provider: 'Google' });
  expect(steps).toEqual(['taken over', 'signed in']);
  expect(signedIn.mock.calls[0][0]).toMatchObject({ isEmailVerified: true, password: null });
});

it('leaves a confirmed account as it is', async () => {
  users.existing = { ...account, isEmailVerified: true, password: 'mine' };
  await signIn();
  expect(takenOver).not.toHaveBeenCalled();
  expect(signedIn.mock.calls[0][0]).toMatchObject({ password: 'mine' });
});

it('signs nobody in when the take-over fails', async () => {
  users.existing = { ...account, isEmailVerified: false };
  takenOver.mockRejectedValueOnce(new Error('database away'));
  const { next } = await signIn();
  expect(next).toHaveBeenCalledWith(expect.objectContaining({ message: 'database away' }));
  expect(signedIn).not.toHaveBeenCalled();
});
