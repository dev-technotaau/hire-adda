import { createHash } from 'node:crypto';

/**
 * Sitemap files split by key, not by position (owner decision, 6 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A sitemap file read its list by offset, so whenever the list changed between
 * the renders of two neighbouring files (a job opened or closed, the hourly
 * catalogue rebuild), a page at the boundary could be missing from both until
 * the later file rendered again. Now a file is a fixed range of keys: a job or
 * a company by its id, a landing page by a hash of its address. Every key is
 * in exactly one file of a level, whenever each file renders.
 *
 *   level 0   one file
 *   level 1   16 files, by the key's first hex digit
 *   level 2   256 files, by its first two
 *   level 3   4,096 files, by its first three (4 Dec 2026): for a list past
 *             2.3 million, about 40 million at 10,000 a file
 *
 * Ids are UUIDs (v4, so their hex digits are uniform). A bucket is a range of
 * them compared as strings, its bounds the next hex digits: bucket "3" holds
 * ids from "3" up to "4", the first has no lower bound and the last no upper
 * one, so every id, whatever it holds, falls in exactly one. A landing page's
 * bucket is the first hex digits of its address's MD5.
 */

export type SplitLevel = 0 | 1 | 2 | 3;

/** Files at each level. */
export const BUCKETS: Record<SplitLevel, number> = { 0: 1, 1: 16, 2: 256, 3: 4096 };

/** A level and bucket from a request, or null when they aren't one. */
export function parseBucket(
  level: unknown,
  bucket: unknown
): { level: SplitLevel; bucket: number } | null {
  const l = Number(level);
  const b = Number(bucket);
  if (!Number.isInteger(l) || !Number.isInteger(b)) return null;
  if (l !== 0 && l !== 1 && l !== 2 && l !== 3) return null;
  if (b < 0 || b >= BUCKETS[l]) return null;
  return { level: l, bucket: b };
}

/** The id range of a bucket (string comparison): from its hex prefix up to the next one. */
export function bucketIdRange(level: SplitLevel, bucket: number): { gte?: string; lt?: string } {
  if (level === 0) return {};
  const hex = (n: number) => n.toString(16).padStart(level, '0');
  return {
    ...(bucket > 0 ? { gte: hex(bucket) } : {}),
    ...(bucket < BUCKETS[level] - 1 ? { lt: hex(bucket + 1) } : {}),
  };
}

/**
 * A key's hash, which its bucket is the first hex digits of: its MD5 in hex.
 * Kept with a row so its file can be read as a range of them, as ids are
 * (bucketIdRange): the popular searches' pages (4 Dec 2026).
 */
export function keyHash(key: string): string {
  return createHash('md5').update(key).digest('hex');
}

/** The bucket a key falls in by its hash: the first `level` hex digits of its MD5. */
export function hashBucket(key: string, level: SplitLevel): number {
  if (level === 0) return 0;
  return parseInt(keyHash(key).slice(0, level), 16);
}
