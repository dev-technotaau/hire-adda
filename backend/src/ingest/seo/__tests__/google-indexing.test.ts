/**
 * Google's Indexing API (ingest/seo/ramp.ts): the service account it is called
 * as, and sending the queued notices without losing any that weren't sent.
 */
import crypto from 'crypto';

const mockEnv: Record<string, unknown> = {};
const redisGet = jest.fn();
const redisSpop = jest.fn();
const redisSadd = jest.fn();
const redisScard = jest.fn();
const redisIncrby = jest.fn();
const redisExpire = jest.fn();
const loggerInfo = jest.fn();
const loggerWarn = jest.fn();
const loggerError = jest.fn();
const fetchMock = jest.fn();

jest.mock('../../../config/env', () => ({
  get env() {
    return mockEnv;
  },
}));
jest.mock('../../../config/redis', () => ({
  redis: {
    get: (...args: unknown[]) => redisGet(...args),
    spop: (...args: unknown[]) => redisSpop(...args),
    sadd: (...args: unknown[]) => redisSadd(...args),
    scard: (...args: unknown[]) => redisScard(...args),
    incrby: (...args: unknown[]) => redisIncrby(...args),
    expire: (...args: unknown[]) => redisExpire(...args),
  },
}));
jest.mock('../../../config/prisma', () => ({ prisma: {} }));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: {
    info: (...args: unknown[]) => loggerInfo(...args),
    warn: (...args: unknown[]) => loggerWarn(...args),
    error: (...args: unknown[]) => loggerError(...args),
  },
}));
jest.mock('../../../services/indexnow.service', () => ({
  INDEXNOW_SHARED_ENDPOINT: 'https://api.indexnow.org/IndexNow',
  companyUrl: (slug: string) => `https://hireadda.in/companies/${slug}`,
  jobUrl: (slug: string) => `https://hireadda.in/jobs/${slug}`,
  pingIndexNow: jest.fn(),
}));
jest.mock('../../policy/global-settings', () => ({ getGlobalSettings: jest.fn() }));
jest.mock('../../pipeline/moderate', () => ({
  admissionSeoMode: jest.fn(),
  indexableSeoMode: jest.fn(),
}));
jest.mock('../../warehouse/actions', () => ({ normalisedOf: jest.fn() }));
jest.mock('../../runner/context', () => ({ loadSource: jest.fn(), policiesFor: jest.fn() }));

const { privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
const account = (email: string) =>
  JSON.stringify({ project_id: 'hire-adda', client_email: email, private_key: privateKey });

/** A fresh module each test: no access token carried over. */
const load = () => import('../ramp');
const answer = (status: number, body: unknown = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
  text: async () => JSON.stringify(body),
});
const token = answer(200, { access_token: 'token', expires_in: 3600 });
const QUEUE = 'ingest:seo:google';
const a = 'URL_UPDATED|https://hireadda.in/jobs/a';
const b = 'URL_UPDATED|https://hireadda.in/jobs/b';

beforeEach(() => {
  jest.resetModules();
  jest.clearAllMocks();
  for (const key of Object.keys(mockEnv)) delete mockEnv[key];
  Object.assign(mockEnv, { NODE_ENV: 'production', INGEST_INDEXING_DAILY_QUOTA: 200 });
  redisGet.mockResolvedValue('0');
  redisSadd.mockResolvedValue(1);
  redisScard.mockResolvedValue(0);
  redisIncrby.mockResolvedValue(1);
  redisExpire.mockResolvedValue(1);
  (globalThis as { fetch: unknown }).fetch = fetchMock;
});

describe('the account the Indexing API is called as', () => {
  it('is its own when one is set, else the Firebase one', async () => {
    mockEnv.FIREBASE_SERVICE_ACCOUNT = account('firebase@hire-adda.iam.gserviceaccount.com');
    expect((await load()).indexingAccount()).toBe(mockEnv.FIREBASE_SERVICE_ACCOUNT);
    mockEnv.INGEST_INDEXING_SERVICE_ACCOUNT = account('indexing@hire-adda.iam.gserviceaccount.com');
    expect((await load()).indexingAccount()).toBe(mockEnv.INGEST_INDEXING_SERVICE_ACCOUNT);
  });

  it('queues nothing when there is neither', async () => {
    const ramp = await load();
    expect(ramp.indexingAccount()).toBeUndefined();
    await ramp.queueGoogleIndexing('https://hireadda.in/jobs/a', 'URL_UPDATED');
    expect(redisSadd).not.toHaveBeenCalled();
  });
});

describe('sending the queued notices', () => {
  beforeEach(() => {
    mockEnv.FIREBASE_SERVICE_ACCOUNT = account('firebase@hire-adda.iam.gserviceaccount.com');
    redisSpop.mockResolvedValue([a, b]);
  });

  it('keeps every notice while Google refuses, and says whom to make an owner', async () => {
    fetchMock.mockResolvedValueOnce(token).mockResolvedValueOnce(answer(403));
    expect((await (await load()).flushGoogleIndexing()).sent).toBe(0);
    expect(redisSadd).toHaveBeenCalledWith(QUEUE, a, b);
    expect(String(loggerError.mock.calls[0][0])).toContain(
      'firebase@hire-adda.iam.gserviceaccount.com'
    );
    expect(redisIncrby).not.toHaveBeenCalled();
  });

  it('keeps the rest when Google says to slow down', async () => {
    fetchMock
      .mockResolvedValueOnce(token)
      .mockResolvedValueOnce(answer(200))
      .mockResolvedValueOnce(answer(429));
    expect((await (await load()).flushGoogleIndexing()).sent).toBe(1);
    expect(redisSadd).toHaveBeenCalledWith(QUEUE, b);
    expect(redisIncrby).toHaveBeenCalledWith(expect.stringMatching(/^ingest:seo:google-quota:/), 1);
  });

  it('keeps every notice when no access token can be had', async () => {
    fetchMock.mockResolvedValueOnce(answer(500));
    expect((await (await load()).flushGoogleIndexing()).sent).toBe(0);
    expect(redisSadd).toHaveBeenCalledWith(QUEUE, a, b);
  });

  it('sends nothing outside production', async () => {
    mockEnv.NODE_ENV = 'development';
    expect(await (await load()).flushGoogleIndexing()).toEqual({
      sent: 0,
      rejected: 0,
      left: 0,
    });
    expect(redisSpop).not.toHaveBeenCalled();
  });

  it('drops a notice Google refuses for good, says why, and counts it against the day', async () => {
    fetchMock
      .mockResolvedValueOnce(token)
      .mockResolvedValueOnce(answer(400, { error: { code: 400, message: 'Invalid URL' } }))
      .mockResolvedValueOnce(answer(200));
    expect(await (await load()).flushGoogleIndexing()).toEqual({ sent: 1, rejected: 1, left: 0 });
    expect(redisSadd).not.toHaveBeenCalled();
    expect(redisIncrby).toHaveBeenCalledWith(expect.stringMatching(/^ingest:seo:google-quota:/), 2);
    const [line, details] = loggerWarn.mock.calls[0];
    expect(line).toBe('Google Indexing API: 1 sent, 1 rejected, 0 waiting');
    expect(details.rejected).toEqual(['URL_UPDATED https://hireadda.in/jobs/a (400: Invalid URL)']);
    expect(details.accepted).toEqual(['URL_UPDATED https://hireadda.in/jobs/b']);
  });

  it('keeps the notice and the rest when Google fails, and counts none of them', async () => {
    fetchMock.mockResolvedValueOnce(token).mockResolvedValueOnce(answer(503));
    expect((await (await load()).flushGoogleIndexing()).sent).toBe(0);
    expect(redisSadd).toHaveBeenCalledWith(QUEUE, a, b);
    expect(redisIncrby).not.toHaveBeenCalled();
    expect(loggerWarn.mock.calls[0][1].stopped).toContain('503');
  });

  it('logs a quiet hour too, without asking Google for a token', async () => {
    redisSpop.mockResolvedValue([]);
    expect((await (await load()).flushGoogleIndexing()).sent).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(loggerInfo).toHaveBeenCalledWith('Google Indexing API: 0 sent, 0 rejected, 0 waiting', {
      sent: 0,
      rejected: 0,
      left: 0,
    });
  });
});
