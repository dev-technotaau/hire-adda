import { COMMUNITY_SETTINGS_TAG, COMMUNITY_TAG, tagVersions } from '../services/cache-tags';

/**
 * Answers kept for a few seconds in this server's memory (PLAN.md 7.6): the
 * feed's lists, filter counts and numbers. They're kept under the feed's tag
 * version, so after any change visitors can see, an old one is never used
 * again. Requests for the same one at the same time share it.
 *
 * Not in Redis: anyone can ask for any mix of filters, and Redis also runs
 * the job queues, so it must never fill up. This has a fixed limit.
 */

const MAX_KEPT = 300;

const kept = new Map<string, { until: number; value: Promise<unknown> }>();

export async function remember<T>(
  name: string,
  seconds: number,
  load: () => Promise<T>
): Promise<T> {
  const version = await tagVersions([COMMUNITY_TAG, COMMUNITY_SETTINGS_TAG]);
  // Without a version there's no way to know an answer is still right
  if (!version) return load();
  const key = `${version}|${name}`;
  const found = kept.get(key);
  if (found && found.until > Date.now()) return found.value as Promise<T>;

  const value = load();
  kept.delete(key);
  kept.set(key, { until: Date.now() + seconds * 1000, value });
  // One that failed is tried again by the next request
  value.catch(() => {
    if (kept.get(key)?.value === value) kept.delete(key);
  });
  for (const oldest of kept.keys()) {
    if (kept.size <= MAX_KEPT) break;
    kept.delete(oldest);
  }
  return value;
}
