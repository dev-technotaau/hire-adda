/**
 * The rate limiters' fallback (utils/resilient-limiter-store.ts). On 2 Nov 2026 a full Redis
 * refused every limiter's counter, and the API answered 500 to every request.
 */
import type { Options, Store } from 'express-rate-limit';
import { ResilientLimiterStore } from '../resilient-limiter-store';

const OPTIONS = { windowMs: 60_000 } as Options;
const OOM = new Error("OOM command not allowed when used memory > 'maxmemory'.");

/** A shared store whose answers the test decides. */
function fakeShared(answer: () => Promise<unknown>) {
  const calls: string[] = [];
  const store = {
    init: () => {},
    increment: async (key: string) => {
      calls.push(`increment ${key}`);
      await answer();
      return { totalHits: 7, resetTime: undefined };
    },
    decrement: async (key: string) => {
      calls.push(`decrement ${key}`);
      await answer();
    },
    resetKey: async (key: string) => {
      calls.push(`resetKey ${key}`);
      await answer();
    },
    get: async (key: string) => {
      calls.push(`get ${key}`);
      await answer();
      return { totalHits: 7, resetTime: undefined };
    },
  } as Store;
  return { store, calls };
}

function storeWith(answer: () => Promise<unknown>, waitMs = 2000) {
  const fallbacks: unknown[] = [];
  const shared = fakeShared(answer);
  const store = new ResilientLimiterStore(
    shared.store,
    'rl:test:',
    (error) => fallbacks.push(error),
    waitMs
  );
  store.init(OPTIONS);
  return { store, fallbacks, calls: shared.calls };
}

describe('ResilientLimiterStore', () => {
  it('uses the shared store while it answers', async () => {
    const { store, fallbacks } = storeWith(async () => undefined);
    expect((await store.increment('a')).totalHits).toBe(7);
    expect(fallbacks).toHaveLength(0);
  });

  it('counts in memory when the shared store refuses', async () => {
    const { store, fallbacks } = storeWith(async () => {
      throw OOM;
    });
    expect((await store.increment('a')).totalHits).toBe(1);
    expect((await store.increment('a')).totalHits).toBe(2);
    expect((await store.increment('b')).totalHits).toBe(1);
    expect(fallbacks).toEqual([OOM, OOM, OOM]);
  });

  it("doesn't wait for a shared store that never answers", async () => {
    const { store, fallbacks } = storeWith(() => new Promise(() => {}), 20);
    expect((await store.increment('a')).totalHits).toBe(1);
    expect(fallbacks).toHaveLength(1);
  });

  it('takes back a count in memory too', async () => {
    const { store } = storeWith(async () => {
      throw OOM;
    });
    await store.increment('a');
    await store.increment('a');
    await store.decrement('a');
    expect((await store.get('a'))?.totalHits).toBe(1);
  });

  it('goes back to the shared store once it answers again', async () => {
    let refusing = true;
    const { store } = storeWith(async () => {
      if (refusing) throw OOM;
    });
    expect((await store.increment('a')).totalHits).toBe(1);
    refusing = false;
    expect((await store.increment('a')).totalHits).toBe(7);
  });

  it('resets a key in both, whatever the shared store says', async () => {
    const { store, calls } = storeWith(async () => {
      throw OOM;
    });
    await store.increment('a');
    await store.resetKey('a');
    expect(calls).toContain('resetKey a');
    expect(await store.get('a')).toBeUndefined();
  });

  it('keeps its prefix, which tells limiters apart in the double-count check', () => {
    expect(storeWith(async () => undefined).store.prefix).toBe('rl:test:');
  });
});
