/**
 * Database backups (18 Dec 2026). The in-app `db-backup` job wrote full
 * pg_dumps to backups/db/ in the app's R2 bucket, which assets.hireadda.in
 * serves publicly, under keys anyone could predict from the date. It was
 * retired: the database's nightly copy is the Kubernetes CronJob, into the
 * private backup bucket, with its upload speed capped.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const upsertJobScheduler = jest.fn();
const getJobSchedulers = jest.fn();
const removeJobScheduler = jest.fn();
const removeRepeatableByKey = jest.fn();

jest.mock('bullmq', () => ({
  Queue: jest.fn().mockImplementation(() => ({
    on: jest.fn(),
    upsertJobScheduler: (...args: unknown[]) => upsertJobScheduler(...args),
    getJobSchedulers: (...args: unknown[]) => getJobSchedulers(...args),
    removeJobScheduler: (...args: unknown[]) => removeJobScheduler(...args),
    removeRepeatableByKey: (...args: unknown[]) => removeRepeatableByKey(...args),
  })),
}));
jest.mock('../../config/redis', () => ({ redis: {} }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { RETIRED_RECURRING_JOBS, scheduleRecurring, syncRecurringJobs } from '../scheduler.queue';

const SRC = join(__dirname, '../..');
const CRONJOBS = join(__dirname, '../../../../infra/k8s/apps/cronjobs');

beforeEach(() => {
  jest.clearAllMocks();
  upsertJobScheduler.mockResolvedValue(undefined);
  removeJobScheduler.mockResolvedValue(true);
  removeRepeatableByKey.mockResolvedValue(false);
});

describe('the retired in-app database backup', () => {
  it('is on the retired list, with its cleanup job', () => {
    expect(RETIRED_RECURRING_JOBS.has('db-backup')).toBe(true);
    expect(RETIRED_RECURRING_JOBS.has('backup-cleanup')).toBe(true);
  });

  it('is deleted from Redis wherever it is still scheduled, leaving unknown jobs alone', async () => {
    scheduleRecurring('token-cleanup', '0 3 * * *');
    getJobSchedulers.mockResolvedValue([
      { key: 'token-cleanup', name: 'token-cleanup' },
      { key: 'db-backup', name: 'db-backup' },
      { key: 'backup-cleanup', name: 'backup-cleanup' },
      { key: 'added-by-a-newer-pod', name: 'added-by-a-newer-pod' },
    ]);
    await expect(syncRecurringJobs()).resolves.toEqual({
      registered: 1,
      removed: 2,
      unknown: ['added-by-a-newer-pod'],
    });
    expect(removeJobScheduler).toHaveBeenCalledWith('db-backup');
    expect(removeJobScheduler).toHaveBeenCalledWith('backup-cleanup');
    expect(removeJobScheduler).not.toHaveBeenCalledWith('added-by-a-newer-pod');
  });

  it('cannot come back: no app code runs pg_dump or writes under backups/db', () => {
    // Quoted strings only, so a comment about the old job doesn't count.
    const dumpCode = /['"`]pg_dump['"`]|['"`]backups\/db/;
    const offenders = (readdirSync(SRC, { recursive: true }) as string[])
      .filter((file) => /\.ts$/.test(file) && !/(__tests__|\.test\.ts$)/.test(file))
      .filter((file) => dumpCode.test(readFileSync(join(SRC, file), 'utf8')));
    expect(offenders).toEqual([]);
  });
});

describe('the backup CronJobs', () => {
  it.each(['db-backup.yaml', 'redis-backup.yaml'])(
    '%s uploads only to the private backup bucket, at most 512 KB/s',
    (file) => {
      const text = readFileSync(join(CRONJOBS, file), 'utf8');
      expect(text).toContain('BUCKET="hire-adda-velero-backups"');
      const cap = text.indexOf('max_bandwidth = 512KB/s');
      const upload = text.indexOf('aws s3 cp');
      expect(cap).toBeGreaterThan(-1);
      expect(text).toContain('export AWS_CONFIG_FILE=/tmp/aws-config');
      // The cap is written before the upload starts.
      expect(cap).toBeLessThan(upload);
    }
  );
});
