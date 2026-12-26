/**
 * Signing in with Google or LinkedIn on an account someone made with a
 * password (26 Dec 2026). Its email never confirmed: the provider has just
 * proved whose it is, so the account is taken over, without that password
 * (services/unconfirmed-account.ts, with tests of its own). Confirmed: it is
 * only linked.
 */
const users: { existing: Record<string, unknown> | null } = { existing: null };
const saved = jest.fn(async ({ data }: { data: object }) => ({ ...users.existing, ...data }));
const made = jest.fn(async ({ data }: { data: object }) => ({ id: 'u-new', ...data }));
jest.mock('../prisma', () => ({
  __esModule: true,
  default: {
    user: {
      findUnique: async () => users.existing,
      update: (a: { data: object }) => saved(a),
      create: (a: { data: object }) => made(a),
    },
  },
}));
jest.mock('../logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../env', () => ({
  env: {
    JWT_SECRET: 'x'.repeat(40),
    GOOGLE_CLIENT_ID: 'client',
    GOOGLE_CLIENT_SECRET: 'secret',
    GOOGLE_CALLBACK_URL: 'https://api.hireadda.test/google',
    LINKEDIN_CLIENT_ID: 'client',
    LINKEDIN_CLIENT_SECRET: 'secret',
    LINKEDIN_CALLBACK_URL: 'https://api.hireadda.test/linkedin',
  },
}));
jest.mock('../oauth-state', () => ({ oauthStateStore: {}, requestedRoleOf: () => undefined }));
const takenOver = jest.fn(async (account: object, _by: object) => ({
  ...account,
  isEmailVerified: true,
  password: null,
}));
jest.mock('../../services/unconfirmed-account', () => ({
  takeOverUnconfirmed: (account: object, by: object) => takenOver(account, by),
}));

import passport from 'passport';
import '../passport';

type Verify = (
  req: unknown,
  access: string,
  refresh: string,
  profile: unknown,
  done: (err: unknown, user?: unknown) => void
) => void;

const signIn = (
  provider: 'google' | 'linkedin',
  verified: boolean | string = true,
  givenName = 'Asha'
) =>
  new Promise((resolve, reject) => {
    const { _strategies } = passport as unknown as {
      _strategies: Record<string, { _verify: Verify }>;
    };
    const profile = {
      id: 'provider-1',
      emails: [{ value: 'Asha@Gmail.com', verified }],
      name: { givenName, familyName: '' },
      photos: [{ value: 'https://photos.test/asha.jpg' }],
    };
    _strategies[provider]._verify({}, 'access', 'refresh', profile, (err, user) =>
      err ? reject(err) : resolve(user)
    );
  });
const account = {
  id: 'u-1',
  email: 'asha@gmail.com',
  password: 'set by whoever signed up',
  role: 'EMPLOYER',
  isActive: true,
  isSuspended: false,
  mfaEnabled: false,
};
const avatar = 'https://photos.test/asha.jpg';

beforeEach(() => jest.clearAllMocks());

it.each([
  ['google', 'Google', { googleId: 'provider-1', avatar }],
  ['linkedin', 'LinkedIn', { linkedinId: 'provider-1', avatar }],
] as const)('takes over an unconfirmed account: %s', async (strategy, provider, link) => {
  users.existing = { ...account, isEmailVerified: false };
  expect(await signIn(strategy)).toMatchObject({ id: 'u-1', password: null });
  expect(takenOver).toHaveBeenCalledWith(users.existing, { provider, link });
  // Nothing is saved beside it, which could leave the old password in place
  expect(saved).not.toHaveBeenCalled();
});

it('only links an account whose email is confirmed: its password stays', async () => {
  users.existing = { ...account, isEmailVerified: true };
  expect(await signIn('google')).toMatchObject({
    googleId: 'provider-1',
    password: account.password,
  });
  expect(saved.mock.calls[0][0].data).toEqual({ googleId: 'provider-1', avatar });
  expect(takenOver).not.toHaveBeenCalled();
});

it('leaves an account with two-factor as it is until its code is right', async () => {
  users.existing = { ...account, isEmailVerified: false, mfaEnabled: true };
  expect(await signIn('google')).toBe(users.existing);
  expect(takenOver).not.toHaveBeenCalled();
  expect(saved).not.toHaveBeenCalled();
});

it('takes nothing over on an address the provider has not verified, or a suspended account', async () => {
  users.existing = { ...account, isEmailVerified: false };
  expect(await signIn('google', false)).toBe(false);
  users.existing = { ...account, isEmailVerified: false, isSuspended: true };
  expect(await signIn('google')).toBe(false);
  expect(takenOver).not.toHaveBeenCalled();
});

it('makes a new account with the letters of the name only: our emails greet people by it', async () => {
  users.existing = null;
  await signIn('google', true, 'Visit evil.com');
  expect(made.mock.calls[0][0].data).toMatchObject({
    email: 'asha@gmail.com',
    firstName: 'Visit evil com',
    lastName: null,
    isEmailVerified: true,
  });
});

it('fails the sign-in when the take-over fails, instead of letting it through', async () => {
  users.existing = { ...account, isEmailVerified: false };
  takenOver.mockRejectedValueOnce(new Error('database away'));
  await expect(signIn('google')).rejects.toThrow('database away');
});
