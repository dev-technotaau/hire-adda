/**
 * One request a second to a site at most, never two at once (owner decision, 23
 * Dec 2026: what AWS, where the crawler's address is, asks of anyone sending
 * automated requests to many sites).
 */
const evalScript = jest.fn();
jest.mock('../../../config/redis', () => ({
  redis: { eval: (...args: unknown[]) => evalScript(...args) },
}));

import { bucketFor, platformNames, reserveSlot } from '../pacing';

describe('every site', () => {
  it.each([
    'www.acme.in',
    'api.lever.co',
    'jobs.eu.lever.co',
    'boards-api.greenhouse.io',
    'job-boards.greenhouse.io',
    'api.ashbyhq.com',
    'jobs.ashbyhq.com',
    'apply.workable.com',
    'api.smartrecruiters.com',
    'jobs.smartrecruiters.com',
    'acme.jobs.personio.de',
    'acme.breezy.hr',
    'acme.bamboohr.com',
    'acme.teamtailor.com',
    'acme.wd3.myworkdayjobs.com',
    'api.adzuna.com',
    'jooble.org',
    'en.wikipedia.org',
  ])('%s is asked at most once a second', (host) => {
    expect(bucketFor(host).intervalMs).toBeGreaterThanOrEqual(1_000);
  });

  it('Workday, which blocks quickly, every ten seconds', () => {
    expect(bucketFor('acme.wd3.myworkdayjobs.com').intervalMs).toBe(10_000);
  });

  it('all its hosts share one turn', () => {
    expect(bucketFor('careers.acme.in').key).toBe(bucketFor('www.acme.in').key);
    expect(new Set(platformNames()).size).toBe(platformNames().length);
  });
});

describe('turns', () => {
  it('are handed out one interval apart, with none in advance', async () => {
    evalScript.mockResolvedValue(String(Date.now()));
    await reserveSlot('acme.in', 1_000);
    const [, keys, key, , interval, tolerance] = evalScript.mock.calls[0];
    expect([keys, key, interval, tolerance]).toEqual([1, 'ingest:pace:acme.in', '1000', '0']);
  });

  it('are kept by this process alone when Redis is away', async () => {
    evalScript.mockRejectedValue(new Error('away'));
    const clock = jest.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    const waits = [];
    for (let i = 0; i < 4; i++) waits.push(await reserveSlot('bravo.in', 1_000));
    expect(waits).toEqual([0, 1_000, 2_000, 3_000]);
    clock.mockRestore();
  });
});
