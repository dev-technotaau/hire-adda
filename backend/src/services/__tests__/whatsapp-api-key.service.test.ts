/**
 * Tests for the conversion keys (src/services/whatsapp-api-key.service.ts): a
 * key a website or CRM reports conversions with. Only its hash is kept; a
 * revoked key, or one used from an address it is not allowed, is refused.
 */

const prismaMock = {
  waApiKey: {
    create: jest.fn(),
    findUnique: jest.fn(),
    findMany: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
    count: jest.fn(),
  },
};
jest.mock('../../config/prisma', () => ({ prisma: prismaMock }));

import {
  createApiKey,
  hashApiKey,
  hasActiveApiKeys,
  revokeApiKey,
  verifyApiKey,
} from '../whatsapp-api-key.service';

const row = (over: Record<string, unknown> = {}) => ({
  id: 'key-1',
  name: 'Shopify',
  prefix: 'wack_abcdefgh',
  keyHash: 'h',
  allowedIps: [] as string[],
  createdBy: 'admin-1',
  createdAt: new Date(),
  lastUsedAt: null,
  lastUsedIp: null,
  revokedAt: null,
  revokedBy: null,
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.waApiKey.updateMany.mockResolvedValue({ count: 1 });
});

describe('createApiKey', () => {
  it('keeps only the hash and a short prefix, and shows the key once', async () => {
    prismaMock.waApiKey.create.mockImplementation(async ({ data }) => row(data));

    const { key, record } = await createApiKey({ name: ' Shopify ', allowedIps: ['1.2.3.4'] });

    expect(key).toMatch(/^wack_[A-Za-z0-9_-]{43}$/);
    const data = prismaMock.waApiKey.create.mock.calls[0][0].data;
    expect(data.keyHash).toBe(hashApiKey(key));
    expect(data.prefix).toBe(key.slice(0, 13));
    expect(data.name).toBe('Shopify');
    expect(JSON.stringify(data)).not.toContain(key);
    // The console never sees the hash
    expect(record).not.toHaveProperty('keyHash');
  });

  it('draws again when two keys would share a prefix', async () => {
    prismaMock.waApiKey.create
      .mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 'P2002' }))
      .mockImplementationOnce(async ({ data }) => row(data));

    await createApiKey({ name: 'CRM' });

    expect(prismaMock.waApiKey.create).toHaveBeenCalledTimes(2);
  });
});

describe('verifyApiKey', () => {
  it('accepts a live key, by its hash, and notes its use', async () => {
    prismaMock.waApiKey.findUnique.mockResolvedValue(row());

    const check = await verifyApiKey('wack_secret', '1.2.3.4');

    expect(check).toEqual({
      ok: true,
      key: { id: 'key-1', name: 'Shopify', prefix: 'wack_abcdefgh' },
    });
    expect(prismaMock.waApiKey.findUnique).toHaveBeenCalledWith({
      where: { keyHash: hashApiKey('wack_secret') },
    });
    expect(prismaMock.waApiKey.updateMany.mock.calls[0][0].data).toEqual({
      lastUsedAt: expect.any(Date),
      lastUsedIp: '1.2.3.4',
    });
  });

  it('refuses a revoked key, and one used from an address it is not allowed', async () => {
    prismaMock.waApiKey.findUnique.mockResolvedValue(row({ revokedAt: new Date() }));
    expect(await verifyApiKey('wack_secret', '1.2.3.4')).toEqual({ ok: false, reason: 'revoked' });

    prismaMock.waApiKey.findUnique.mockResolvedValue(row({ allowedIps: ['10.0.0.0/8'] }));
    expect(await verifyApiKey('wack_secret', '1.2.3.4')).toEqual({ ok: false, reason: 'ip' });
    expect(await verifyApiKey('wack_secret', '10.20.30.40')).toMatchObject({ ok: true });
  });

  it('never looks up something that is not one of these keys', async () => {
    expect(await verifyApiKey('some-environment-key', null)).toEqual({
      ok: false,
      reason: 'unknown',
    });
    expect(prismaMock.waApiKey.findUnique).not.toHaveBeenCalled();
  });
});

describe('revokeApiKey / hasActiveApiKeys', () => {
  it('keeps the first revocation date', async () => {
    const first = new Date('2026-11-01T00:00:00.000Z');
    prismaMock.waApiKey.findUnique.mockResolvedValue(row({ revokedAt: first }));

    const out = await revokeApiKey('key-1', 'admin-2');

    expect(prismaMock.waApiKey.update).not.toHaveBeenCalled();
    expect(out.revokedAt).toEqual(first);
  });

  it('says whether any key could be accepted', async () => {
    prismaMock.waApiKey.findUnique.mockResolvedValue(row());
    prismaMock.waApiKey.update.mockResolvedValue(row({ revokedAt: new Date() }));
    // Revoking empties the cache, so the next question is answered afresh
    await revokeApiKey('key-1', 'admin-2');
    prismaMock.waApiKey.count.mockResolvedValue(0);
    expect(await hasActiveApiKeys()).toBe(false);
  });
});
