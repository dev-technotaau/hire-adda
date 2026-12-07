/**
 * config/prisma.ts with the PgBouncer switch off and on, against stand-in pg
 * pools: off must be exactly the old single pool; on must check PgBouncer
 * first, hand out its connections only after the check passes, and keep the
 * direct pool as the fallback.
 */
import { EventEmitter } from 'events';
import type * as PromClient from 'prom-client';
import type * as PrismaModule from '../prisma';

const DIRECT_URL = 'postgresql://postgres:pw@postgres:5432/hireadda';
const POOLER_URL = 'postgresql://postgres:pw@pgbouncer:6432/hireadda';

interface StandInClient {
  from: string;
  query: jest.Mock;
  release: jest.Mock;
}

const mockPools: MockPool[] = [];
const mockProbes: MockProbeClient[] = [];
const mockEnv: Record<string, string | undefined> = {};
const mockLog = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
const mockProbeBehaviour: { connect: () => Promise<void>; setting: string } = {
  connect: async () => undefined,
  setting: '30000',
};

class MockPool extends EventEmitter {
  options: Record<string, unknown>;
  clients: StandInClient[] = [];
  ended = false;
  constructor(options: Record<string, unknown>) {
    super();
    this.options = options;
    mockPools.push(this);
  }
  async connect(): Promise<StandInClient> {
    const client = {
      from: String(this.options.connectionString),
      query: jest.fn(async () => ({ rows: [] })),
      release: jest.fn(),
    };
    this.clients.push(client);
    return client;
  }
  async end(): Promise<void> {
    this.ended = true;
  }
}

class MockProbeClient extends EventEmitter {
  config: Record<string, unknown>;
  constructor(config: Record<string, unknown>) {
    super();
    this.config = config;
    mockProbes.push(this);
  }
  connect(): Promise<void> {
    return mockProbeBehaviour.connect();
  }
  async query(): Promise<{ rows: Array<{ setting: string }> }> {
    return { rows: [{ setting: mockProbeBehaviour.setting }] };
  }
  async end(): Promise<void> {
    return undefined;
  }
}

jest.mock('pg', () => ({ Pool: MockPool, Client: MockProbeClient }));
jest.mock('dotenv', () => ({
  __esModule: true,
  default: { config: jest.fn() },
  config: jest.fn(),
}));
jest.mock('../env', () => ({ env: mockEnv }));
jest.mock('../logger', () => ({ __esModule: true, default: mockLog }));
jest.mock('@prisma/adapter-pg', () => ({ PrismaPg: jest.fn() }));
jest.mock('@prisma/client', () => {
  class Decimal {}
  class PrismaClientInitializationError extends Error {}
  class PrismaClientKnownRequestError extends Error {
    code = '';
  }
  class PrismaClient {
    $extends(): this {
      return this;
    }
    async $disconnect(): Promise<void> {
      return undefined;
    }
  }
  return {
    Prisma: { Decimal, PrismaClientInitializationError, PrismaClientKnownRequestError },
    PrismaClient,
  };
});

type AppPool = {
  connect: {
    (): Promise<StandInClient>;
    (cb: (err: Error | null, client?: StandInClient) => void): void;
  };
};

const load = async (poolerHost?: string) => {
  mockEnv.DATABASE_POOLER_HOST = poolerHost;
  let mod: typeof PrismaModule | undefined;
  let metrics: typeof PromClient | undefined;
  await jest.isolateModulesAsync(async () => {
    metrics = await import('prom-client');
    mod = await import('../prisma');
  });
  // Outside production the module keeps its pool on globalThis (dev hot reload).
  const pool = (globalThis as unknown as { pool: AppPool }).pool;
  return { mod: mod as typeof PrismaModule, metrics: metrics as typeof PromClient, pool };
};

const settle = () => new Promise((resolve) => setImmediate(resolve));

const gauge = async (metrics: typeof PromClient, name: string) => {
  const metric = metrics.register.getSingleMetric(name);
  return metric ? (await metric.get()).values[0]?.value : undefined;
};

describe('config/prisma connection routing', () => {
  const saved = { ...process.env };

  beforeEach(() => {
    mockPools.length = 0;
    mockProbes.length = 0;
    jest.clearAllMocks();
    mockProbeBehaviour.connect = async () => undefined;
    mockProbeBehaviour.setting = '30000';
    Object.assign(mockEnv, { DATABASE_POOL_SIZE: '10', DATABASE_POOL_TIMEOUT: '10' });
    process.env.DATABASE_URL = DIRECT_URL;
    process.env.DATABASE_SSL_MODE = 'disable';
    delete (globalThis as Record<string, unknown>).pool;
    delete (globalThis as Record<string, unknown>).prisma;
  });

  afterAll(() => {
    process.env = saved;
    delete (globalThis as Record<string, unknown>).pool;
    delete (globalThis as Record<string, unknown>).prisma;
  });

  it('switch off: one direct pool, no check, every connection gets the 30-second limit', async () => {
    const { mod, metrics, pool } = await load(undefined);
    expect(mockPools).toHaveLength(1);
    expect(mockPools[0].options).toMatchObject({ connectionString: DIRECT_URL, max: 10 });
    expect(mockPools[0].options).not.toHaveProperty('maxLifetimeSeconds');
    expect(mockPools[0].options).not.toHaveProperty('ssl');
    await settle();
    expect(mockProbes).toHaveLength(0);

    const client = await pool.connect();
    expect(client.from).toBe(DIRECT_URL);
    expect(client.query).toHaveBeenCalledWith('SET statement_timeout = 30000');

    // The callback form, which pg's own pool.query() uses.
    const viaCallback = await new Promise<StandInClient | undefined>((resolve, reject) =>
      pool.connect((err, c) => (err ? reject(err) : resolve(c)))
    );
    expect(viaCallback?.from).toBe(DIRECT_URL);

    expect(metrics.register.getSingleMetric('db_pooler_in_use')).toBeUndefined();
    await mod.disconnectPrisma();
    expect(mockPools[0].ended).toBe(true);
  });

  it('switch on: checks PgBouncer, then hands out its connections', async () => {
    const { mod, metrics, pool } = await load('pgbouncer:6432');
    expect(mockPools).toHaveLength(2);
    const [direct, pooler] = mockPools;
    expect(direct.options).toMatchObject({ connectionString: DIRECT_URL });
    expect(direct.options).not.toHaveProperty('maxLifetimeSeconds');
    expect(pooler.options).toMatchObject({
      connectionString: POOLER_URL,
      max: 10,
      maxLifetimeSeconds: 60,
    });
    expect(mockProbes).toHaveLength(1);
    expect(mockProbes[0].config).toMatchObject({
      connectionString: POOLER_URL,
      connectionTimeoutMillis: 5_000,
    });

    await settle();
    expect(await gauge(metrics, 'db_pooler_in_use')).toBe(1);
    const client = await pool.connect();
    expect(client.from).toBe(POOLER_URL);
    expect(client.query).toHaveBeenCalledWith('SET statement_timeout = 30000');
    expect(direct.clients).toHaveLength(0);

    await mod.disconnectPrisma();
    expect(pooler.ended).toBe(true);
    expect(direct.ended).toBe(true);
  });

  it('switch on but PgBouncer refuses: stays on the direct pool', async () => {
    mockProbeBehaviour.connect = () =>
      Promise.reject(Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }));
    const { mod, metrics, pool } = await load('pgbouncer:6432');
    await settle();

    expect(await gauge(metrics, 'db_pooler_in_use')).toBe(0);
    expect(mockLog.warn).toHaveBeenCalledWith(
      expect.stringContaining('pgbouncer:6432 is not usable'),
      expect.objectContaining({ err: { message: 'connect ECONNREFUSED', code: 'ECONNREFUSED' } })
    );
    // Logs carry the host only, never the address with its password.
    expect(JSON.stringify(mockLog.warn.mock.calls)).not.toContain(':pw@');
    const client = await pool.connect();
    expect(client.from).toBe(DIRECT_URL);
    expect(mockPools[1].clients).toHaveLength(0);
    await mod.disconnectPrisma();
  });

  it('switch on but its connections lack the limit: stays on the direct pool', async () => {
    mockProbeBehaviour.setting = '0';
    const { mod, pool } = await load('pgbouncer:6432');
    await settle();
    expect((await pool.connect()).from).toBe(DIRECT_URL);
    await mod.disconnectPrisma();
  });

  it('a malformed DATABASE_POOLER_HOST is reported and left off', async () => {
    const { mod, pool } = await load('pgbouncer');
    expect(mockPools).toHaveLength(1);
    expect(mockProbes).toHaveLength(0);
    expect(mockLog.error).toHaveBeenCalledWith(
      expect.stringContaining('DATABASE_POOLER_HOST must be host:port'),
      { poolerHost: 'pgbouncer' }
    );
    expect((await pool.connect()).from).toBe(DIRECT_URL);
    await mod.disconnectPrisma();
  });
});
