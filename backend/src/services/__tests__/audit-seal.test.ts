/**
 * Audit log seals (6 Nov 2026): an HMAC over the entry's facts in a canonical
 * form, so an untouched entry still verifies after Postgres reorders its
 * details and after its person's account is deleted; an edited one doesn't.
 * Without the key, entries are sealed plain and sealed with it later.
 */
const ORIGINAL_KEY = process.env.AUDIT_SEAL_KEY;
const findMany = jest.fn();
const updateMany = jest.fn();
const usersFindMany = jest.fn();
const redisGet = jest.fn();
const redisSet = jest.fn();
const redisDel = jest.fn();
const send = jest.fn();
const warn = jest.fn();

jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: (...args: unknown[]) => warn(...args), error: jest.fn() },
}));
jest.mock('../../config/prisma', () => {
  const client = {
    auditLog: {
      findMany: (...args: unknown[]) => findMany(...args),
      updateMany: (...args: unknown[]) => updateMany(...args),
    },
    user: { findMany: (...args: unknown[]) => usersFindMany(...args) },
  };
  return { __esModule: true, default: client, prisma: client };
});
jest.mock('../../config/redis', () => ({
  redis: {
    get: (...args: unknown[]) => redisGet(...args),
    set: (...args: unknown[]) => redisSet(...args),
    del: (...args: unknown[]) => redisDel(...args),
  },
}));
jest.mock('../notification.service', () => ({
  notificationService: { send: (...args: unknown[]) => send(...args) },
}));

import {
  canonicalJson,
  checkEntrySeals,
  checkSeal,
  computeSeal,
  sealAuditEntry,
  sealPendingEntries,
  type SealableRow,
} from '../audit-seal';

const KEY = 'k'.repeat(40);

/** The entry as Postgres gives it back: details with its keys in another order. */
type StoredRow = SealableRow & { performedBy: string | null };

const TEXT_FIELDS = [
  'entityId',
  'actorId',
  'ipAddress',
  'userAgent',
  'category',
  'severity',
  'outcome',
  'actorType',
  'actorRole',
  'reason',
  'requestId',
  'sessionId',
  'source',
  'country',
  'city',
  'retention',
] as const;

function stored(data: ReturnType<typeof sealAuditEntry>, over: Partial<StoredRow> = {}): StoredRow {
  const details = data.details as Record<string, unknown> | undefined;
  const reordered = details ? Object.fromEntries(Object.entries(details).reverse()) : null;
  const text = Object.fromEntries(
    TEXT_FIELDS.map((field) => [field, (data[field] as string | null | undefined) ?? null])
  ) as Record<(typeof TEXT_FIELDS)[number], string | null>;
  return {
    ...text,
    id: data.id as string,
    action: data.action,
    entity: data.entity,
    performedBy: (data.performedBy as string | null | undefined) ?? null,
    details: reordered,
    changes: (data.changes as unknown) ?? null,
    createdAt: new Date(data.createdAt as Date),
    seal: data.seal as string,
    sealedAt: new Date(data.sealedAt as Date),
    ...over,
  };
}

const entry = () =>
  sealAuditEntry({
    action: 'SUSPEND_USER',
    entity: 'User',
    entityId: 'user-1',
    performedBy: 'admin-1',
    details: {
      method: 'PATCH',
      url: '/api/v1/admin/users/user-1/suspend',
      body: { reason: 'spam', days: 7 },
    },
    ipAddress: '203.0.113.9',
    userAgent: 'jest',
  });

beforeEach(() => {
  jest.clearAllMocks();
  process.env.AUDIT_SEAL_KEY = KEY;
  redisGet.mockResolvedValue(null);
  redisSet.mockResolvedValue('OK');
  redisDel.mockResolvedValue(1);
  updateMany.mockResolvedValue({ count: 1 });
  usersFindMany.mockResolvedValue([{ id: 'super-1' }]);
  send.mockResolvedValue(undefined);
});

afterAll(() => {
  if (ORIGINAL_KEY === undefined) delete process.env.AUDIT_SEAL_KEY;
  else process.env.AUDIT_SEAL_KEY = ORIGINAL_KEY;
});

describe('canonicalJson', () => {
  it('reads the same whatever order the keys are in, at every level', () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe(
      canonicalJson({ a: { c: 3, d: 2 }, b: 1 })
    );
  });

  it('keeps array order, drops undefined fields and writes dates as Prisma stores them', () => {
    const at = new Date('2026-11-06T10:32:00.000Z');
    expect(canonicalJson({ list: [3, 1, 2], gone: undefined, at })).toBe(
      '{"at":"2026-11-06T10:32:00.000Z","list":[3,1,2]}'
    );
  });
});

describe('sealAuditEntry', () => {
  it('adds the id, time, person and a keyed seal, and changes nothing passed', () => {
    const data = entry();
    expect(data).toMatchObject({
      action: 'SUSPEND_USER',
      entityId: 'user-1',
      performedBy: 'admin-1',
      actorId: 'admin-1',
      ipAddress: '203.0.113.9',
    });
    expect(data.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(data.seal).toMatch(/^h1\.[0-9a-f]{8}:[0-9a-f]{64}$/);
    expect(data.sealedAt).toEqual(data.createdAt);
  });

  it('seals plain without the key, or with a key too short to trust', () => {
    delete process.env.AUDIT_SEAL_KEY;
    expect(entry().seal).toMatch(/^s1:[0-9a-f]{64}$/);
    process.env.AUDIT_SEAL_KEY = 'short';
    expect(entry().seal).toMatch(/^s1:/);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('checkSeal', () => {
  it('verifies an untouched entry, though Postgres reordered its details', () => {
    expect(checkSeal(stored(entry())).status).toBe('VERIFIED');
  });

  it('still verifies once the account is deleted and performedBy cleared', () => {
    expect(checkSeal(stored(entry(), { performedBy: null })).status).toBe('VERIFIED');
  });

  it('catches an edit to the details, the record or the person', () => {
    const data = entry();
    expect(checkSeal(stored(data, { details: { reason: 'edited' } })).status).toBe('CHANGED');
    expect(checkSeal(stored(data, { entityId: 'user-2' })).status).toBe('CHANGED');
    expect(checkSeal(stored(data, { actorId: 'admin-2' })).status).toBe('CHANGED');
    expect(checkSeal(stored(data, { createdAt: new Date(0) })).status).toBe('CHANGED');
  });

  it('a seal made later vouches from then on', () => {
    const later = sealAuditEntry({
      action: 'SUSPEND_USER',
      entity: 'User',
      createdAt: new Date('2026-10-01T00:00:00Z'),
    });
    // As the pending walk seals an older entry: its own time, sealed a month on
    const row = stored(later, { sealedAt: new Date('2026-11-06T00:00:00Z') });
    row.seal = computeSeal({ ...row, sealedAt: row.sealedAt as Date });
    expect(checkSeal(row).status).toBe('UNCHANGED_SINCE_SEALED');
  });

  it('a plain seal matches without proving much, and still catches a careless edit', () => {
    delete process.env.AUDIT_SEAL_KEY;
    const data = entry();
    process.env.AUDIT_SEAL_KEY = KEY;
    expect(checkSeal(stored(data)).status).toBe('MATCHES_WITHOUT_KEY');
    expect(checkSeal(stored(data, { action: 'ACTIVATE_USER' })).status).toBe('CHANGED');
  });

  it('says when it cannot check: no key here, another key, no seal', () => {
    const data = entry();
    delete process.env.AUDIT_SEAL_KEY;
    expect(checkSeal(stored(data)).status).toBe('NO_KEY');
    process.env.AUDIT_SEAL_KEY = 'z'.repeat(40);
    expect(checkSeal(stored(data)).status).toBe('OTHER_KEY');
    expect(checkSeal(stored(data, { seal: null, sealedAt: null })).status).toBe('NOT_SEALED');
    expect(checkSeal(stored(data, { seal: 'not-a-seal' })).status).toBe('CHANGED');
  });
});

describe('sealPendingEntries', () => {
  it('does nothing until the key is set', async () => {
    delete process.env.AUDIT_SEAL_KEY;
    await expect(sealPendingEntries()).resolves.toMatchObject({
      sealed: 0,
      skipped: expect.any(String),
    });
    expect(findMany).not.toHaveBeenCalled();
  });

  it('seals older entries as they are, keeping the person, only while still unsealed', async () => {
    const empty = Object.fromEntries(TEXT_FIELDS.map((field) => [field, null])) as Record<
      (typeof TEXT_FIELDS)[number],
      string | null
    >;
    const old = {
      ...empty,
      id: 'old-1',
      action: 'CREATE_USER',
      entity: 'User',
      entityId: 'u9',
      performedBy: 'admin-1',
      details: { role: 'CANDIDATE' },
      changes: null,
      createdAt: new Date('2026-10-07T00:00:00Z'),
      seal: null,
      sealedAt: null,
    };
    findMany.mockResolvedValueOnce([old]).mockResolvedValueOnce([]);
    await expect(sealPendingEntries()).resolves.toMatchObject({ sealed: 1, upgraded: 0 });
    const call = updateMany.mock.calls[0][0];
    expect(call.where).toEqual({ id: 'old-1', seal: null });
    expect(call.data.actorId).toBe('admin-1');
    expect(call.data.seal).toMatch(/^h1\./);
    // The registry's facts, as a new entry has them; the outcome isn't known
    expect(call.data).toMatchObject({
      category: 'SECURITY',
      retention: 'LONG',
      actorType: 'USER',
    });
    expect(call.data.outcome).toBeUndefined();
    // And it verifies, as sealed later
    const row = { ...old, ...call.data };
    expect(checkSeal(row).status).toBe('UNCHANGED_SINCE_SEALED');
  });

  it('seals plain entries with the key only while they match, and moves past a mismatch', async () => {
    delete process.env.AUDIT_SEAL_KEY;
    const good = stored(entry());
    const bad = stored(entry(), { action: 'TAMPERED' });
    process.env.AUDIT_SEAL_KEY = KEY;
    findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([good, bad]);
    await expect(sealPendingEntries()).resolves.toMatchObject({ upgraded: 1, mismatched: 1 });
    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(updateMany.mock.calls[0][0].where).toEqual({ id: good.id, seal: good.seal });
    expect(redisSet).toHaveBeenCalledWith(
      'audit:seal:plain-cursor',
      `${bad.createdAt.toISOString()}|${bad.id}`
    );
  });
});

describe('checkEntrySeals', () => {
  it('counts each status, and alerts the super admins about a changed entry', async () => {
    const ok = stored(entry());
    const changed = stored(entry(), { details: { reason: 'edited' } });
    findMany.mockResolvedValueOnce([ok, changed]).mockResolvedValueOnce([]);
    const out = await checkEntrySeals();
    expect(out).toMatchObject({ checked: 2, VERIFIED: 1, CHANGED: 1 });
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'super-1',
        title: 'Audit entries changed',
        category: 'security',
      })
    );
  });

  it('stays quiet when nothing changed', async () => {
    findMany.mockResolvedValueOnce([stored(entry())]).mockResolvedValueOnce([]);
    await checkEntrySeals();
    expect(send).not.toHaveBeenCalled();
  });
});
