import {
  MemoryStore,
  type ClientRateLimitInfo,
  type IncrementResponse,
  type Options,
  type Store,
} from 'express-rate-limit';

/** Longest a request waits on the shared counter before counting in this process instead. */
const SHARED_STORE_WAIT_MS = 2000;

/**
 * A rate limiter's counters that keep working when the shared store doesn't.
 *
 * With only the Redis store, every request to the API answered 500 while Redis
 * was full, because the limiter runs first and a store error fails the request
 * (2 Nov 2026). Waving requests through instead would leave sign-in and MFA with
 * no limit just when something is already wrong, so each limiter falls back to
 * counting in this process's memory. With two pods a client can get up to twice
 * its limit for that time, which is the only thing that gets looser. Once the
 * shared store answers again it's back in charge, with a fresh count.
 */
export class ResilientLimiterStore implements Store {
  /** express-rate-limit's double-count check tells limiters apart by this. */
  readonly prefix: string;
  private readonly fallback = new MemoryStore();

  constructor(
    private readonly shared: Store,
    prefix: string,
    private readonly onFallback: (error: unknown) => void,
    private readonly waitMs = SHARED_STORE_WAIT_MS
  ) {
    this.prefix = prefix;
  }

  init(options: Options): void {
    void this.shared.init?.(options);
    this.fallback.init(options);
  }

  async increment(key: string): Promise<IncrementResponse> {
    try {
      return await this.inTime(() => this.shared.increment(key));
    } catch (error) {
      this.onFallback(error);
      return this.fallback.increment(key);
    }
  }

  async decrement(key: string): Promise<void> {
    try {
      await this.inTime(() => this.shared.decrement(key));
    } catch (error) {
      this.onFallback(error);
      await this.fallback.decrement(key);
    }
  }

  async get(key: string): Promise<ClientRateLimitInfo | undefined> {
    try {
      return await this.inTime(() => this.shared.get?.(key));
    } catch (error) {
      this.onFallback(error);
      return this.fallback.get(key);
    }
  }

  async resetKey(key: string): Promise<void> {
    await this.fallback.resetKey(key);
    try {
      await this.inTime(() => this.shared.resetKey(key));
    } catch (error) {
      this.onFallback(error);
    }
  }

  /** An unreachable Redis doesn't fail a command, it queues it: don't let a request wait on that. */
  private async inTime<T>(work: () => Promise<T> | T): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error(`no answer in ${this.waitMs} ms`)), this.waitMs);
    });
    try {
      return await Promise.race([work(), late]);
    } finally {
      clearTimeout(timer);
    }
  }
}
