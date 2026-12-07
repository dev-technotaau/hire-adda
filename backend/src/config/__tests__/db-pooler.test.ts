import { Client, type ClientConfig, type PoolClient } from 'pg';
import promClient from 'prom-client';
import {
  createPoolRouter,
  poolerConnectionString,
  poolerMetrics,
  probePooler,
  type PoolRouterOptions,
} from '../db-pooler';

describe('poolerConnectionString', () => {
  const DIRECT = 'postgresql://postgres:s3cr%40t@postgres:5432/hireadda?schema=public';

  it('swaps only the host and port', () => {
    expect(poolerConnectionString(DIRECT, 'pgbouncer:6432')).toBe(
      'postgresql://postgres:s3cr%40t@pgbouncer:6432/hireadda?schema=public'
    );
    expect(poolerConnectionString(DIRECT, ' pgbouncer:6432 ')).toBe(
      'postgresql://postgres:s3cr%40t@pgbouncer:6432/hireadda?schema=public'
    );
  });

  it('gives pg the same user, password and database as the direct address', () => {
    const read = (connectionString: string) => {
      const p = (
        new Client({ connectionString }) as unknown as {
          connectionParameters: Record<'user' | 'password' | 'database' | 'host', string> & {
            port: number;
          };
        }
      ).connectionParameters;
      return {
        user: p.user,
        password: p.password,
        database: p.database,
        host: p.host,
        port: p.port,
      };
    };
    for (const url of [
      DIRECT,
      'postgresql://app:p%3Ass%2Fw0rd@postgres:5432/hireadda',
      'postgresql://app:pa$$w0rd-_.~@postgres:5432/hireadda?sslmode=disable',
    ]) {
      const pooled = poolerConnectionString(url, 'pgbouncer:6432');
      expect(pooled).not.toBeNull();
      expect(read(pooled as string)).toEqual({
        ...read(url),
        host: 'pgbouncer',
        port: 6432,
      });
    }
  });

  it.each([
    ['postgres://u:p@db/x', 'postgres://u:p@pgbouncer:6432/x'],
    // An unescaped '@' in the password: the last '@' ends it, as in URL parsing.
    ['postgresql://u:p@ss@postgres:5432/db', 'postgresql://u:p@ss@pgbouncer:6432/db'],
    ['postgresql://postgres:5432/db', 'postgresql://pgbouncer:6432/db'],
    ['postgresql://u:p@[::1]:5432/db', 'postgresql://u:p@pgbouncer:6432/db'],
    ['postgresql://u:p@postgres:5432', 'postgresql://u:p@pgbouncer:6432'],
    [
      'postgresql://u:p@postgres:5432/db?sslmode=disable&application_name=api',
      'postgresql://u:p@pgbouncer:6432/db?sslmode=disable&application_name=api',
    ],
  ])('%s → %s', (url, expected) => {
    expect(poolerConnectionString(url, 'pgbouncer:6432')).toBe(expected);
  });

  it.each([
    undefined,
    '',
    '   ',
    'pgbouncer',
    'pgbouncer:',
    ':6432',
    'pgbouncer:0',
    'pgbouncer:65536',
    'pg bouncer:6432',
    'postgres://pgbouncer:6432',
    'pgbouncer:6432/hireadda',
  ])('is off for DATABASE_POOLER_HOST %p', (host) => {
    expect(poolerConnectionString(DIRECT, host)).toBeNull();
  });

  it.each([
    'mysql://u:p@db:3306/x',
    'postgresql:///hireadda?host=/var/run/postgresql',
    'postgresql://u:p@h1:5432,h2:5432/db',
    'postgresql://u:p@postgres:5432/db?host=other',
    '',
  ])('is off when DATABASE_URL %p cannot be pointed elsewhere', (url) => {
    expect(poolerConnectionString(url, 'pgbouncer:6432')).toBeNull();
  });
});

describe('probePooler', () => {
  const fakeClient = (opts: {
    connect?: () => Promise<void>;
    rows?: Array<{ setting: string }>;
  }) => {
    const calls: string[] = [];
    const client = {
      on: jest.fn((event: string) => {
        calls.push(`on:${event}`);
      }),
      connect: jest.fn(async () => {
        calls.push('connect');
        await opts.connect?.();
      }),
      query: jest.fn(async () => {
        calls.push('query');
        return { rows: opts.rows ?? [{ setting: '30000' }] };
      }),
      end: jest.fn(async () => {
        calls.push('end');
      }),
    };
    return { client, calls };
  };

  it('passes when PgBouncer answers with the 30-second limit, and closes the connection', async () => {
    const { client, calls } = fakeClient({});
    const configs: ClientConfig[] = [];
    await probePooler({ connectionString: 'postgresql://u:p@pgbouncer:6432/db' }, 30_000, (c) => {
      configs.push(c);
      return client as never;
    });
    expect(configs).toEqual([
      {
        connectionString: 'postgresql://u:p@pgbouncer:6432/db',
        connectionTimeoutMillis: 5_000,
        query_timeout: 5_000,
      },
    ]);
    // The error listener is in place before anything can fail.
    expect(calls).toEqual(['on:error', 'connect', 'query', 'end']);
  });

  it.each([[[{ setting: '0' }]], [[]]])(
    'fails, naming connect_query, when the limit is not %j',
    async (rows) => {
      const { client } = fakeClient({ rows });
      await expect(probePooler({}, 30_000, () => client as never)).rejects.toThrow(/connect_query/);
      expect(client.end).toHaveBeenCalled();
    }
  );

  it('fails when PgBouncer cannot be reached, and still closes the client', async () => {
    const refused = Object.assign(new Error('connect ECONNREFUSED 10.43.0.10:6432'), {
      code: 'ECONNREFUSED',
    });
    const { client } = fakeClient({ connect: () => Promise.reject(refused) });
    await expect(probePooler({}, 30_000, () => client as never)).rejects.toBe(refused);
    expect(client.query).not.toHaveBeenCalled();
    expect(client.end).toHaveBeenCalled();
  });
});

describe('createPoolRouter', () => {
  const direct = { side: 'direct' } as unknown as PoolClient;
  const pooled = { side: 'pooler' } as unknown as PoolClient;
  const refused = () =>
    Object.assign(new Error('connect ECONNREFUSED 10.43.0.10:6432'), { code: 'ECONNREFUSED' });

  const setup = (overrides: Partial<PoolRouterOptions> = {}) => {
    const log = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
    const onRoute = jest.fn();
    const onFallback = jest.fn();
    const connectDirect = jest.fn(async () => direct);
    const connectPooler = jest.fn(async () => pooled);
    const probe = jest.fn(async () => undefined);
    const options: PoolRouterOptions = {
      connectDirect,
      connectPooler,
      probe,
      label: 'pgbouncer:6432',
      log,
      onRoute,
      onFallback,
      ...overrides,
    };
    return { router: createPoolRouter(options), ...options, log, onRoute, onFallback };
  };

  const settle = () => jest.advanceTimersByTimeAsync(0);

  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('starts on the direct connection and moves to PgBouncer once the check passes', async () => {
    const { router, probe, onRoute, log, connectPooler } = setup();
    await expect(router.connect()).resolves.toBe(direct);
    expect(probe).not.toHaveBeenCalled();

    router.start();
    expect(onRoute).toHaveBeenNthCalledWith(1, 'direct');
    await settle();

    expect(router.route()).toBe('pooler');
    expect(onRoute).toHaveBeenLastCalledWith('pooler');
    expect(log.info).toHaveBeenCalledWith(expect.stringContaining('pgbouncer:6432'));
    await expect(router.connect()).resolves.toBe(pooled);
    expect(connectPooler).toHaveBeenCalledTimes(1);
    router.close();
  });

  it('stays direct while the check fails: again after 30 s, 1 min, 2 min, then every 5 min', async () => {
    const probe = jest.fn<Promise<void>, []>(async () => {
      throw refused();
    });
    const { router, log, connectPooler } = setup({ probe });
    router.start();
    await settle();
    expect(probe).toHaveBeenCalledTimes(1);
    expect(router.route()).toBe('direct');
    expect(log.warn).toHaveBeenLastCalledWith(expect.stringContaining('next check in 30 s'), {
      err: { message: 'connect ECONNREFUSED 10.43.0.10:6432', code: 'ECONNREFUSED' },
      failedChecks: 1,
    });

    await jest.advanceTimersByTimeAsync(29_999);
    expect(probe).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    expect(probe).toHaveBeenCalledTimes(2);
    expect(log.warn).toHaveBeenLastCalledWith(
      expect.stringContaining('next check in 60 s'),
      expect.anything()
    );
    await jest.advanceTimersByTimeAsync(60_000);
    expect(probe).toHaveBeenCalledTimes(3);
    await jest.advanceTimersByTimeAsync(120_000);
    expect(probe).toHaveBeenCalledTimes(4);
    expect(log.warn).toHaveBeenLastCalledWith(
      expect.stringContaining('next check in 300 s'),
      expect.anything()
    );
    await jest.advanceTimersByTimeAsync(300_000);
    expect(probe).toHaveBeenCalledTimes(5);

    await expect(router.connect()).resolves.toBe(direct);
    expect(connectPooler).not.toHaveBeenCalled();

    probe.mockImplementation(async () => undefined);
    await jest.advanceTimersByTimeAsync(300_000);
    expect(router.route()).toBe('pooler');
    router.close();
  });

  it('goes back to direct when a PgBouncer connection fails; that checkout still gets one', async () => {
    const { router, probe, connectPooler, onFallback, onRoute, log } = setup();
    router.start();
    await settle();
    expect(router.route()).toBe('pooler');

    (connectPooler as jest.Mock).mockRejectedValueOnce(refused());
    await expect(router.connect()).resolves.toBe(direct);
    expect(router.route()).toBe('direct');
    expect(onRoute).toHaveBeenLastCalledWith('direct');
    expect(onFallback).toHaveBeenCalledTimes(1);
    expect(log.error).toHaveBeenCalledWith(expect.stringContaining('next check in 30 s'), {
      err: { message: 'connect ECONNREFUSED 10.43.0.10:6432', code: 'ECONNREFUSED' },
    });
    await expect(router.connect()).resolves.toBe(direct);

    await jest.advanceTimersByTimeAsync(30_000);
    expect(probe).toHaveBeenCalledTimes(2);
    expect(router.route()).toBe('pooler');
    await expect(router.connect()).resolves.toBe(pooled);
    router.close();
  });

  it('a busy app pool is not a PgBouncer failure', async () => {
    const { router, connectPooler, connectDirect, onFallback } = setup();
    router.start();
    await settle();
    const busy = new Error('timeout exceeded when trying to connect');
    (connectPooler as jest.Mock).mockRejectedValueOnce(busy);

    await expect(router.connect()).rejects.toBe(busy);
    expect(router.route()).toBe('pooler');
    expect(onFallback).not.toHaveBeenCalled();
    expect(connectDirect).not.toHaveBeenCalled();
    router.close();
  });

  it('several checkouts failing together fall back once, and all get a connection', async () => {
    const waits: Array<(err: Error) => void> = [];
    const connectPooler = jest.fn(
      () =>
        new Promise<PoolClient>((_resolve, reject) => {
          waits.push(reject);
        })
    );
    const { router, onFallback, log } = setup({ connectPooler });
    router.start();
    await settle();

    const checkouts = [router.connect(), router.connect(), router.connect()];
    await settle();
    waits[0](refused());
    // Failed while the first one was switching: queued, then timed out.
    waits[1](new Error('timeout exceeded when trying to connect'));
    waits[2](refused());

    await expect(Promise.all(checkouts)).resolves.toEqual([direct, direct, direct]);
    expect(onFallback).toHaveBeenCalledTimes(1);
    expect(log.error).toHaveBeenCalledTimes(1);
    router.close();
  });

  it('stops checking once closed', async () => {
    let finish: () => void = () => undefined;
    const probe = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        })
    );
    const { router, log } = setup({ probe });
    router.start();
    router.close();
    finish();
    await settle();
    expect(router.route()).toBe('direct');
    expect(log.info).not.toHaveBeenCalled();

    const failing = setup({
      probe: jest.fn(async () => {
        throw refused();
      }),
    });
    failing.router.start();
    await settle();
    failing.router.close();
    await jest.advanceTimersByTimeAsync(600_000);
    expect(failing.probe).toHaveBeenCalledTimes(1);
  });
});

describe('poolerMetrics', () => {
  afterEach(() => {
    promClient.register.removeSingleMetric('db_pooler_in_use');
    promClient.register.removeSingleMetric('db_pooler_fallbacks_total');
  });

  it('registers once, however often it is called', () => {
    const first = poolerMetrics();
    const second = poolerMetrics();
    expect(second.inUse).toBe(first.inUse);
    expect(second.fallbacks).toBe(first.fallbacks);
  });
});
