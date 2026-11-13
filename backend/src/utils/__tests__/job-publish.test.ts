/**
 * Status-change patches (utils/job-publish.ts, task 0.4): closing records when
 * and why — once — and reopening clears it.
 */
const findUnique = jest.fn();
jest.mock('../../config/prisma', () => ({ prisma: { jobPost: { findUnique } } }));

import { JobStatus } from '@prisma/client';
import { JobCloseReason, statusChangePatch } from '../job-publish';

describe('statusChangePatch', () => {
  beforeEach(() => findUnique.mockReset());

  it('records when and why an open job closes', async () => {
    findUnique.mockResolvedValue({ status: JobStatus.OPEN });
    const patch = await statusChangePatch('j1', JobStatus.CLOSED, JobCloseReason.BY_EMPLOYER);
    expect(patch.closedReason).toBe('CLOSED_BY_EMPLOYER');
    expect(patch.closedAt).toBeInstanceOf(Date);
  });

  it('keeps the first closure of a job that already ended', async () => {
    findUnique.mockResolvedValue({ status: JobStatus.EXPIRED });
    expect(await statusChangePatch('j1', JobStatus.CLOSED, JobCloseReason.BY_ADMIN)).toEqual({});
  });

  it('clears the closure on reopen and stamps publishedAt only the first time', async () => {
    findUnique.mockResolvedValue({ publishedAt: null });
    const first = await statusChangePatch('j1', JobStatus.OPEN, JobCloseReason.BY_EMPLOYER);
    expect(first).toMatchObject({ closedAt: null, closedReason: null, closedNote: null });
    expect(first.publishedAt).toBeInstanceOf(Date);

    findUnique.mockResolvedValue({ publishedAt: new Date('2026-01-01') });
    const again = await statusChangePatch('j1', JobStatus.OPEN, JobCloseReason.BY_EMPLOYER);
    // A reopened job also drops the note its closing left (closedNote, 11 Nov 2026)
    expect(again).toEqual({ closedAt: null, closedReason: null, closedNote: null });
  });

  it('leaves other updates alone', async () => {
    expect(await statusChangePatch('j1', JobStatus.DRAFT, JobCloseReason.BY_EMPLOYER)).toEqual({});
    expect(await statusChangePatch('j1', undefined, JobCloseReason.BY_EMPLOYER)).toEqual({});
    expect(findUnique).not.toHaveBeenCalled();
  });
});
