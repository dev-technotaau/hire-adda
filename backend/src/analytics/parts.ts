/**
 * Working out the parts of a staff dashboard or an Analytics page, so that no
 * page can weigh on the site: at most so many at the same time on a pod, each
 * with a time limit, kept for a while where everyone sees the same, and each
 * failing alone.
 */
import logger from '../config/logger';
import { redis } from '../config/redis';

const LIMIT_MS = 10_000;

/** A queue that lets so many through at once; whoever finishes hands its place on */
function lane(atOnce: number) {
  let running = 0;
  const waiting: Array<() => void> = [];
  return async function inTurn<T>(load: () => Promise<T>): Promise<T> {
    if (running >= atOnce) await new Promise<void>((resolve) => waiting.push(resolve));
    else running += 1;
    try {
      return await load();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running -= 1;
    }
  };
}

/** Staff reports read far more than a member's own: they never hold up a member */
const LANES = { staff: lane(6), members: lane(8) };
export type Lane = keyof typeof LANES;

function withLimit<T>(promise: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error(`took over ${LIMIT_MS} ms`)), LIMIT_MS);
      timer.unref?.();
    }),
  ]).finally(() => clearTimeout(timer));
}

/** Worked out in turn, within the time limit */
export const inLane = <T>(which: Lane, load: () => Promise<T>): Promise<T> =>
  withLimit(LANES[which](load));

const inflight = new Map<string, Promise<unknown>>();

/** The value kept under a key, else worked out (once at a time on a pod) and kept */
export async function shared<T>(
  key: string,
  ttlSeconds: number,
  load: () => Promise<T>,
  which: Lane = 'staff'
): Promise<T> {
  try {
    const hit = await redis.get(key);
    if (hit) return JSON.parse(hit) as T;
  } catch {
    // Redis down, or a value of another shape: work it out
  }
  const already = inflight.get(key) as Promise<T> | undefined;
  if (already) return already;
  const job = (async () => {
    const value = await inLane(which, load);
    try {
      await redis.set(key, JSON.stringify(value), 'EX', ttlSeconds);
    } catch {
      // Not kept: the next to look works it out again
    }
    return value;
  })().finally(() => inflight.delete(key));
  inflight.set(key, job);
  return job;
}

/** A part that keeps failing is logged once a minute at most */
const lastLogged = new Map<string, number>();
export function logFailure(name: string, err: unknown): void {
  const now = Date.now();
  if ((lastLogged.get(name) ?? 0) > now - 60_000) return;
  if (lastLogged.size > 500) lastLogged.clear();
  lastLogged.set(name, now);
  logger.warn(`${name} couldn't be read`, {
    err: err instanceof Error ? err.message : String(err),
  });
}

/** A part, or null when it couldn't be read: never a 0 that isn't true */
export async function orNull<T>(name: string, part: Promise<T>): Promise<T | null> {
  try {
    return await part;
  } catch (err) {
    logFailure(name, err);
    return null;
  }
}
