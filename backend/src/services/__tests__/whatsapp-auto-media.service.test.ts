/**
 * Tests for automatic replies' files (src/services/whatsapp-auto-media.service.ts):
 * a reply may only name our uploads, and not another reply's; saving claims its
 * files and deletes the ones its old version dropped; deleting a reply deletes
 * its files; and the nightly sweep clears unclaimed uploads and orphaned objects.
 */

const prismaMock = {
  waAutoMedia: {
    findMany: jest.fn(),
    updateMany: jest.fn(),
    deleteMany: jest.fn(),
    findUnique: jest.fn(),
  },
};
jest.mock('../../config/prisma', () => ({ prisma: prismaMock }));

jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

const deleteFileFromR2Mock = jest.fn();
const listObjectKeysMock = jest.fn();
jest.mock('../storage.service', () => ({
  deleteFileFromR2: deleteFileFromR2Mock,
  listObjectKeys: listObjectKeysMock,
  getObjectStream: jest.fn(),
  R2RangeNotSatisfiableError: class extends Error {},
}));

import {
  AUTO_MEDIA_PREFIX,
  assertAutoMediaUsable,
  autoMediaKeyFromId,
  newAutoMediaKey,
  releaseAutoMediaOwner,
  sweepAutoMedia,
  syncAutoMediaOwner,
} from '../whatsapp-auto-media.service';
import type { WaReplyContent } from '../../utils/wa-reply-content';

const key = (n: number) => `${AUTO_MEDIA_PREFIX}00000000-0000-4000-8000-00000000000${n}.jpg`;
const photo = (n: number): WaReplyContent => ({
  type: 'media',
  kind: 'image',
  file: { key: key(n), mime: 'image/jpeg', filename: `p${n}.jpg`, size: 10 },
});

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.waAutoMedia.findMany.mockResolvedValue([]);
  prismaMock.waAutoMedia.updateMany.mockResolvedValue({ count: 0 });
  prismaMock.waAutoMedia.deleteMany.mockResolvedValue({ count: 0 });
  deleteFileFromR2Mock.mockResolvedValue(undefined);
});

describe('keys', () => {
  it('keeps the extension, and reads a preview id back to its key', () => {
    const k = newAutoMediaKey('Price list.final.PDF');
    expect(k).toMatch(/^whatsapp-auto-media\/[0-9a-f-]{36}\.PDF$/);
    expect(autoMediaKeyFromId(k.slice(AUTO_MEDIA_PREFIX.length))).toBe(k);
    expect(autoMediaKeyFromId('../secrets')).toBeNull();
  });
});

describe('assertAutoMediaUsable', () => {
  it('refuses a file that is not one of our uploads', async () => {
    await expect(assertAutoMediaUsable(photo(1), null)).rejects.toMatchObject({
      statusCode: 400,
      code: 'WA_AUTO_MEDIA_UNKNOWN',
    });
  });

  it("refuses another reply's file, and accepts the reply's own", async () => {
    prismaMock.waAutoMedia.findMany.mockResolvedValue([{ key: key(1), owner: 'faq:other' }]);
    await expect(assertAutoMediaUsable(photo(1), 'faq:mine')).rejects.toMatchObject({
      code: 'WA_AUTO_MEDIA_TAKEN',
    });
    prismaMock.waAutoMedia.findMany.mockResolvedValue([{ key: key(1), owner: 'faq:mine' }]);
    await expect(assertAutoMediaUsable(photo(1), 'faq:mine')).resolves.toBeUndefined();
  });
});

describe('syncAutoMediaOwner', () => {
  it('claims the new files and deletes the ones the old version dropped', async () => {
    await syncAutoMediaOwner('canned:1', photo(2), [photo(1), photo(2)]);

    expect(prismaMock.waAutoMedia.updateMany).toHaveBeenCalledWith({
      where: { key: { in: [key(2)] }, OR: [{ owner: null }, { owner: 'canned:1' }] },
      data: { owner: 'canned:1' },
    });
    expect(prismaMock.waAutoMedia.deleteMany).toHaveBeenCalledWith({
      where: { key: { in: [key(1)] } },
    });
    expect(deleteFileFromR2Mock).toHaveBeenCalledWith(key(1));
    expect(deleteFileFromR2Mock).not.toHaveBeenCalledWith(key(2));
  });
});

describe('releaseAutoMediaOwner', () => {
  it('deletes every file a deleted reply owned', async () => {
    prismaMock.waAutoMedia.findMany.mockResolvedValue([{ key: key(1) }, { key: key(3) }]);

    await releaseAutoMediaOwner('rule:9');

    expect(prismaMock.waAutoMedia.findMany).toHaveBeenCalledWith({
      where: { owner: 'rule:9' },
      select: { key: true },
    });
    expect(deleteFileFromR2Mock).toHaveBeenCalledWith(key(1));
    expect(deleteFileFromR2Mock).toHaveBeenCalledWith(key(3));
  });
});

describe('sweepAutoMedia', () => {
  it('deletes unclaimed uploads over a day old, and objects with no row', async () => {
    const old = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    prismaMock.waAutoMedia.findMany
      // unclaimed rows
      .mockResolvedValueOnce([{ key: key(1) }])
      // which listed objects have rows
      .mockResolvedValueOnce([{ key: key(2) }]);
    listObjectKeysMock.mockResolvedValue({
      objects: [
        { key: key(2), lastModified: old },
        { key: key(3), lastModified: old },
        { key: key(4), lastModified: new Date() },
      ],
      nextToken: undefined,
    });

    const result = await sweepAutoMedia(Date.now() + 60_000);

    expect(deleteFileFromR2Mock).toHaveBeenCalledWith(key(1));
    expect(deleteFileFromR2Mock).toHaveBeenCalledWith(key(3));
    // Claimed (has a row) and too new: kept
    expect(deleteFileFromR2Mock).not.toHaveBeenCalledWith(key(2));
    expect(deleteFileFromR2Mock).not.toHaveBeenCalledWith(key(4));
    expect(result).toEqual({ deleted: 2, budgetExhausted: false });
  });
});
