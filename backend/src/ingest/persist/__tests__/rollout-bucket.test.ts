/**
 * The staged go-live share (ingest/persist/caps.ts, task 1.15): a record's
 * 0–99 bucket is stable across runs, so raising the share from 10% to 100%
 * only ever adds records, and the buckets spread evenly.
 */
jest.mock('../../../config/prisma', () => ({ prisma: {} }));

import { rolloutBucket } from '../caps';

describe('rolloutBucket', () => {
  it('is stable for a record', () => {
    expect(rolloutBucket('source-a', 'job-1')).toBe(rolloutBucket('source-a', 'job-1'));
  });

  it('stays within 0–99', () => {
    for (let i = 0; i < 500; i++) {
      const bucket = rolloutBucket('source-a', `job-${i}`);
      expect(bucket).toBeGreaterThanOrEqual(0);
      expect(bucket).toBeLessThan(100);
      expect(Number.isInteger(bucket)).toBe(true);
    }
  });

  it('depends on the source as well as the id', () => {
    const differ = Array.from({ length: 50 }, (_, i) => i).some(
      (i) => rolloutBucket('source-a', `job-${i}`) !== rolloutBucket('source-b', `job-${i}`)
    );
    expect(differ).toBe(true);
  });

  it('puts about a tenth of records under a 10% share', () => {
    const n = 5_000;
    let under = 0;
    for (let i = 0; i < n; i++) if (rolloutBucket('source-a', `job-${i}`) < 10) under++;
    expect(under / n).toBeGreaterThan(0.07);
    expect(under / n).toBeLessThan(0.13);
  });
});
