/**
 * Sitemap files split by key (utils/sitemap-buckets.ts, 6 Nov 2026): every
 * key is in exactly one file of a level, so no page can fall between two.
 */
import { randomUUID } from 'node:crypto';
import {
  BUCKETS,
  bucketIdRange,
  hashBucket,
  parseBucket,
  type SplitLevel,
} from '../sitemap-buckets';

/** Whether an id is in a range, compared as strings, as the database does for these bounds. */
const inRange = (id: string, range: { gte?: string; lt?: string }) =>
  (range.gte === undefined || id >= range.gte) && (range.lt === undefined || id < range.lt);

describe('bucketIdRange', () => {
  it('bounds each file by its hex digits, open at both ends', () => {
    expect(bucketIdRange(0, 0)).toEqual({});
    expect(bucketIdRange(1, 0)).toEqual({ lt: '1' });
    expect(bucketIdRange(1, 9)).toEqual({ gte: '9', lt: 'a' });
    expect(bucketIdRange(1, 15)).toEqual({ gte: 'f' });
    expect(bucketIdRange(2, 0)).toEqual({ lt: '01' });
    expect(bucketIdRange(2, 0x9f)).toEqual({ gte: '9f', lt: 'a0' });
    expect(bucketIdRange(2, 255)).toEqual({ gte: 'ff' });
    // 4,096 files by the first three hex digits (4 Dec 2026)
    expect(bucketIdRange(3, 0)).toEqual({ lt: '001' });
    expect(bucketIdRange(3, 0x9ff)).toEqual({ gte: '9ff', lt: 'a00' });
    expect(bucketIdRange(3, 4095)).toEqual({ gte: 'fff' });
  });

  it.each([1, 2, 3] as SplitLevel[])(
    'puts every id in exactly one file of level %i, whatever the id',
    (level) => {
      const ids = [
        ...Array.from({ length: 2_000 }, () => randomUUID()),
        // Not UUIDs: still in exactly one file each.
        '',
        'ext-123',
        'ZZZ',
        'A1B2',
        '0',
        'ffffffff-ffff-4fff-bfff-ffffffffffff',
        '00000000-0000-4000-8000-000000000000',
      ];
      for (const id of ids) {
        const files = Array.from({ length: BUCKETS[level] }, (_, b) => b).filter((b) =>
          inRange(id, bucketIdRange(level, b))
        );
        expect(files).toHaveLength(1);
      }
    }
  );

  it('spreads random ids evenly across the 16 files', () => {
    const counts = new Array(16).fill(0);
    for (let i = 0; i < 16_000; i++) {
      const id = randomUUID();
      counts[counts.findIndex((_, b) => inRange(id, bucketIdRange(1, b)))]++;
    }
    for (const n of counts) {
      expect(n).toBeGreaterThan(800);
      expect(n).toBeLessThan(1_200);
    }
  });
});

describe('hashBucket', () => {
  it('puts the same address in the same file every time, within the level', () => {
    expect(hashBucket('/jobs/it-jobs-in-pune', 0)).toBe(0);
    const first = hashBucket('/jobs/it-jobs-in-pune', 1);
    expect(hashBucket('/jobs/it-jobs-in-pune', 1)).toBe(first);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(first).toBeLessThan(16);
    // A level-2 file lies inside its level-1 file, and a level-3 one inside its level-2 one.
    expect(Math.floor(hashBucket('/jobs/it-jobs-in-pune', 2) / 16)).toBe(first);
    const third = hashBucket('/jobs/it-jobs-in-pune', 3);
    expect(third).toBeLessThan(4096);
    expect(Math.floor(third / 16)).toBe(hashBucket('/jobs/it-jobs-in-pune', 2));
  });

  it('spreads addresses evenly across the 16 files', () => {
    const counts = new Array(16).fill(0);
    for (let i = 0; i < 16_000; i++) {
      counts[hashBucket(`/jobs/role-${i}-jobs-in-city-${i % 97}`, 1)]++;
    }
    for (const n of counts) {
      expect(n).toBeGreaterThan(800);
      expect(n).toBeLessThan(1_200);
    }
  });
});

describe('parseBucket', () => {
  it('reads a level and a file of it, and nothing else', () => {
    expect(parseBucket('1', '15')).toEqual({ level: 1, bucket: 15 });
    expect(parseBucket('0', '0')).toEqual({ level: 0, bucket: 0 });
    expect(parseBucket('2', '255')).toEqual({ level: 2, bucket: 255 });
    expect(parseBucket('3', '4095')).toEqual({ level: 3, bucket: 4095 });
    expect(parseBucket('1', '16')).toBeNull();
    expect(parseBucket('3', '4096')).toBeNull();
    expect(parseBucket('4', '0')).toBeNull();
    expect(parseBucket('1', '-1')).toBeNull();
    expect(parseBucket('1.5', '2')).toBeNull();
    expect(parseBucket(undefined, '2')).toBeNull();
    expect(parseBucket('x', 'y')).toBeNull();
  });
});
