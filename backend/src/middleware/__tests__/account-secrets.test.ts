/**
 * The last check on every JSON answer (middleware/account-secrets; 30 Nov
 * 2026): if a route sends a whole account by mistake, as saving a profile did,
 * its secrets are taken out, and the route is reported.
 */
const error = jest.fn();
const captureMessage = jest.fn();
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error, debug: jest.fn() },
}));
jest.mock('@sentry/node', () => ({ captureMessage }));

import express, { Router, type Request, type Response } from 'express';
import request from 'supertest';
import { accountSecretsGuard, withoutAccountSecrets } from '../account-secrets';

/** A whole User row, with a mark in every secret */
const account = {
  id: 'user-1',
  email: 'asha@example.com',
  firstName: 'Asha',
  mfaEnabled: true,
  password: '$2b$12$SECRET.password.hash',
  mfaSecret: 'v1:SECRET',
  mfaBackupCodes: ['SECRET-1'],
  mfaRecoveryToken: 'SECRET',
  mfaRecoveryExpires: '2026-11-30T00:00:00.000Z',
  passwordResetToken: 'SECRET',
  passwordResetExpires: null,
  emailVerificationToken: 'SECRET',
  emailVerificationExpires: null,
  mobileVerificationToken: 'SECRET',
  mobileVerificationExpires: null,
  whatsappVerificationToken: 'SECRET',
  whatsappVerificationExpires: null,
};

function appWith(handler: (req: Request, res: Response) => unknown) {
  const app = express();
  app.use(accountSecretsGuard());
  // As the audit and cache middleware do: they wrap res.json, below the guard
  app.use((_req, res, next) => {
    const json = res.json.bind(res);
    res.json = (body: unknown) => json(body);
    next();
  });
  const router = Router();
  router.get('/things/:id', handler);
  app.use('/api', router);
  return app;
}

beforeEach(() => jest.clearAllMocks());

it('takes an account’s secrets out wherever it is, and keeps the rest', async () => {
  const app = appWith((_req, res) =>
    res.status(201).json({
      status: 'success',
      data: { profile: { headline: 'Analyst', user: account }, team: [{ member: account }] },
    })
  );
  const res = await request(app).get('/api/things/deep').expect(201);
  expect(res.text).not.toContain('SECRET');
  expect(res.headers['content-type']).toMatch(/json/);
  const kept = { id: 'user-1', email: 'asha@example.com', firstName: 'Asha', mfaEnabled: true };
  expect(res.body).toEqual({
    status: 'success',
    data: { profile: { headline: 'Analyst', user: kept }, team: [{ member: kept }] },
  });
  expect(Number(res.headers['content-length'])).toBe(Buffer.byteLength(res.text));
});

it('takes a password’s hash out of any answer', async () => {
  const app = appWith((_req, res) =>
    res.json({ data: { id: 'x', password: account.password, name: 'Kept' } })
  );
  const res = await request(app).get('/api/things/password').expect(200);
  expect(res.body).toEqual({ data: { id: 'x', name: 'Kept' } });
});

it('reports the route, never the address, and once a minute at most', async () => {
  const app = appWith((_req, res) => res.json(account));
  // The tests above reported this route already
  const start = Date.now() + 60 * 60_000;
  const now = jest.spyOn(Date, 'now').mockReturnValue(start);
  await request(app).get('/api/things/private-id-1?token=abc');
  now.mockReturnValue(start + 59_000);
  await request(app).get('/api/things/private-id-2');
  await new Promise((resolve) => setImmediate(resolve));
  expect(error).toHaveBeenCalledTimes(1);
  expect(captureMessage).toHaveBeenCalledTimes(1);
  now.mockReturnValue(start + 60_000);
  await request(app).get('/api/things/private-id-3');
  await new Promise((resolve) => setImmediate(resolve));
  now.mockRestore();
  expect(error).toHaveBeenCalledTimes(2);
  expect(captureMessage).toHaveBeenCalledTimes(2);
  expect(error.mock.calls[0][1]).toEqual({ route: 'GET /api/things/:id' });
  const reported = JSON.stringify([error.mock.calls, captureMessage.mock.calls]);
  expect(reported).not.toMatch(/private-id|abc|SECRET/);
});

it('leaves every other answer exactly as it was', async () => {
  const body = {
    data: { methods: ['password'], hasPassword: true, password: 'not-a-hash', text: '₹4–6 LPA' },
  };
  const app = appWith((req, res) => {
    if (req.params.id === 'json') return res.json(body);
    if (req.params.id === 'html') return res.send('<p>"mfaBackupCodes":</p>');
    if (req.params.id === 'empty') return res.status(204).send();
    return res.send(Buffer.from('"mfaBackupCodes":'));
  });
  const json = await request(app).get('/api/things/json').expect(200);
  expect(json.text).toBe(JSON.stringify(body));
  const html = await request(app).get('/api/things/html').expect(200);
  expect(html.text).toBe('<p>"mfaBackupCodes":</p>');
  await request(app).get('/api/things/empty').expect(204);
  const file = await request(app).get('/api/things/file').expect(200);
  expect(String(file.body)).toBe('"mfaBackupCodes":');
  expect(error).not.toHaveBeenCalled();
});

it('sends none of an answer it can’t read', async () => {
  const app = appWith((_req, res) =>
    res.type('application/json').send('{"mfaBackupCodes":["SECRET"], broken')
  );
  const res = await request(app).get('/api/things/broken').expect(500);
  expect(res.text).not.toContain('SECRET');
});

it('keeps what isn’t an account’s, under the same names', () => {
  const other = { emailVerificationToken: 'not an account', password: null, list: [1, null] };
  expect(withoutAccountSecrets(other)).toEqual(other);
});
