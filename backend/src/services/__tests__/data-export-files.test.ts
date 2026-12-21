/**
 * Finished exports (R-D6, docs/r2-storage/PLAN.md): kept under their owner
 * and their own id, found only by that owner, offered for 7 days and deleted
 * a day later.
 */
const listObjectKeys = jest.fn();
const deleteFileFromR2 = jest.fn();

jest.mock('../storage.service', () => ({
  listObjectKeys: (...args: unknown[]) => listObjectKeys(...args),
  deleteFileFromR2: (...args: unknown[]) => deleteFileFromR2(...args),
  isR2Configured: () => true,
}));

import { deleteOldExports, exportKey, exportPagePath, findExport } from '../data-export-files';

const ID = '0b9f6f1e-7c1d-4a52-9d36-5f2c8e1a4b70';
const NOW = new Date('2026-12-21T12:00:00Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 24 * 60 * 60 * 1000);

beforeEach(() => {
  jest.clearAllMocks();
  listObjectKeys.mockResolvedValue({ objects: [] });
  deleteFileFromR2.mockResolvedValue(undefined);
});

describe('where an export is kept', () => {
  it('is under its owner and its id, and its page under the employer dashboard', () => {
    expect(exportKey('exports', 'user-1', ID, 'candidates-1.xlsx')).toBe(
      `exports/user-1/${ID}/candidates-1.xlsx`
    );
    expect(exportPagePath(ID)).toBe(`/employer/exports/${ID}`);
  });
});

describe('findExport', () => {
  it('finds a spreadsheet under its owner only', async () => {
    listObjectKeys.mockResolvedValueOnce({
      objects: [
        { key: `exports/user-1/${ID}/candidates-1.xlsx`, lastModified: daysAgo(1), size: 2048 },
      ],
    });
    const found = await findExport('user-1', ID, NOW);
    expect(listObjectKeys).toHaveBeenCalledWith(`exports/user-1/${ID}/`, undefined, 10);
    expect(found).toMatchObject({
      fileName: 'candidates-1.xlsx',
      kind: 'candidates',
      size: 2048,
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      expired: false,
    });
    expect(found?.availableUntil?.toISOString()).toBe(
      new Date(daysAgo(1).getTime() + 7 * 24 * 60 * 60 * 1000).toISOString()
    );
  });

  it('finds a ZIP of CVs, walking past an empty page of the private bucket', async () => {
    listObjectKeys
      .mockResolvedValueOnce({ objects: [] }) // exports/: none, in either bucket
      .mockResolvedValueOnce({ objects: [], nextToken: '1|' }) // resume-exports/: not in the private one
      .mockResolvedValueOnce({
        objects: [{ key: `resume-exports/user-1/${ID}/resumes-1.zip`, lastModified: daysAgo(2) }],
      });
    const found = await findExport('user-1', ID, NOW);
    expect(found).toMatchObject({ kind: 'resumes', mimeType: 'application/zip', size: null });
    expect(listObjectKeys).toHaveBeenLastCalledWith(`resume-exports/user-1/${ID}/`, '1|', 10);
  });

  it('says an export older than 7 days has expired', async () => {
    listObjectKeys.mockResolvedValueOnce({
      objects: [{ key: `exports/user-1/${ID}/a.csv`, lastModified: daysAgo(8) }],
    });
    await expect(findExport('user-1', ID, NOW)).resolves.toMatchObject({
      expired: true,
      mimeType: 'text/csv',
    });
  });

  it('finds nothing for an id that is not one', async () => {
    await expect(findExport('user-1', '../other', NOW)).resolves.toBeNull();
    await expect(findExport('user/1', ID, NOW)).resolves.toBeNull();
    expect(listObjectKeys).not.toHaveBeenCalled();
  });

  it('finds nothing when there is no such export', async () => {
    await expect(findExport('user-2', ID, NOW)).resolves.toBeNull();
  });
});

describe('deleteOldExports', () => {
  it('deletes what is older than 8 days in both folders, page by page', async () => {
    listObjectKeys
      .mockResolvedValueOnce({
        objects: [
          { key: 'exports/a.xlsx', lastModified: daysAgo(9) },
          { key: 'exports/b.xlsx', lastModified: daysAgo(3) },
        ],
        nextToken: '1|',
      })
      .mockResolvedValueOnce({ objects: [{ key: 'exports/c.xlsx', lastModified: daysAgo(30) }] })
      .mockResolvedValueOnce({
        objects: [{ key: 'resume-exports/u/x/r.zip', lastModified: daysAgo(8.5) }],
      });
    await expect(deleteOldExports(NOW)).resolves.toBe(3);
    expect(deleteFileFromR2.mock.calls.map(([k]) => k)).toEqual([
      'exports/a.xlsx',
      'exports/c.xlsx',
      'resume-exports/u/x/r.zip',
    ]);
  });
});
