/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * A small in-memory stand-in for Redis, for the community feed's tests and the
 * crawler's: counters, hashes, sets of visitors, and several commands in one
 * step. Like the real one, a step's commands all run together.
 */
export function fakeRedis() {
  let store = new Map<string, any>();
  let expiring = new Map<string, number>();
  let failing: string | null = null;

  const hash = (key: string): Record<string, string> => {
    if (!store.has(key)) store.set(key, {});
    return store.get(key);
  };

  const commands: Record<string, (...args: any[]) => any> = {
    get: (key: string) => store.get(key) ?? null,
    mget: (...keys: string[]) => keys.map((key) => store.get(key) ?? null),
    set: (key: string, value: string, ...rest: any[]) => {
      if (rest.includes('NX') && store.has(key)) return null;
      store.set(key, value);
      const at = rest.indexOf('EX');
      if (at !== -1) expiring.set(key, Number(rest[at + 1]));
      return 'OK';
    },
    exists: (key: string) => (store.has(key) ? 1 : 0),
    del: (key: string) => (store.delete(key) ? 1 : 0),
    incr: (key: string) => commands.incrby(key, 1),
    decr: (key: string) => commands.incrby(key, -1),
    incrby: (key: string, n: number) => {
      const next = Number(store.get(key) ?? 0) + n;
      store.set(key, String(next));
      return next;
    },
    expire: (key: string, seconds: number, mode?: string) => {
      if (mode === 'NX' && expiring.has(key)) return 0;
      expiring.set(key, seconds);
      return 1;
    },
    hincrby: (key: string, field: string, n: number) => {
      const row = hash(key);
      row[field] = String(Number(row[field] ?? 0) + n);
      return Number(row[field]);
    },
    hgetall: (key: string) => ({ ...(store.get(key) ?? {}) }),
    pfadd: (key: string, value: string) => {
      const seen: Set<string> = store.get(key) ?? new Set<string>();
      seen.add(value);
      store.set(key, seen);
      return 1;
    },
    pfcount: (key: string) => (store.get(key) as Set<string> | undefined)?.size ?? 0,
  };

  const run = (name: string, args: any[]) => {
    if (failing === name) throw new Error(`${name} failed`);
    return commands[name](...args);
  };

  const redis: Record<string, any> = { status: 'ready' };
  for (const name of Object.keys(commands)) {
    redis[name] = jest.fn(async (...args: any[]) => run(name, args));
  }
  redis.multi = jest.fn(() => {
    const queued: Array<[string, any[]]> = [];
    const step: Record<string, any> = {
      exec: async () => queued.map(([name, args]) => [null, run(name, args)]),
    };
    for (const name of Object.keys(commands)) {
      step[name] = (...args: any[]) => {
        queued.push([name, args]);
        return step;
      };
    }
    return step;
  });

  return {
    redis,
    read: (key: string) => store.get(key),
    keys: () => [...store.keys()],
    expiry: (key: string) => expiring.get(key),
    /** Make one command fail, or none */
    fail: (name: string | null) => {
      failing = name;
    },
    reset() {
      store = new Map();
      expiring = new Map();
      failing = null;
      redis.status = 'ready';
    },
  };
}
