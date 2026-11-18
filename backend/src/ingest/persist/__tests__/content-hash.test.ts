/**
 * The content hash leaves out the workplace's own fields (18 Nov 2026): adding
 * them made no stored job look changed, which would have held every board's
 * next run as suspect. The place a job shows still counts.
 */
import type { NormalisedJob } from '../../types';
import { contentHash } from '../job-data';

const job = {
  externalId: 'R1',
  title: 'Premier Acquisition Manager',
  location: 'Mumbai, Maharashtra',
  city: 'Mumbai',
  unmapped: {},
} as unknown as NormalisedJob;

describe('contentHash', () => {
  it("leaves out the workplace's own fields", () => {
    expect(contentHash({ ...job, site: 'Dadar (East)', siteKey: 'oracle:1354' })).toBe(
      contentHash(job)
    );
  });

  it('counts the place the job shows', () => {
    expect(contentHash({ ...job, location: 'Dadar (East), Mumbai, Maharashtra' })).not.toBe(
      contentHash(job)
    );
  });
});
