/**
 * Tests for the erasure step that removes our shared copies of template media
 * (eraseContactTemplateMediaCopies, services/whatsapp-contact.service.ts).
 *
 * A send keeps one copy of each uploaded header or card file however many
 * messages carry it, on a WaMediaArchive row no message names. Erasing a
 * contact must take the copies of files made for that person alone, and must
 * leave the ones other contacts' messages show (a campaign's banner).
 */
const prismaMock = {
  waMessage: { findMany: jest.fn(), findFirst: jest.fn() },
  waMediaArchive: { findMany: jest.fn(), deleteMany: jest.fn() },
};
jest.mock('../../config/prisma', () => ({ prisma: prismaMock }));

// Hire Adda: the realtime helper imports socket.ts (JWT, sessions, permissions,
// webmail IDLE); nothing here asserts on a broadcast.
jest.mock('../../utils/whatsapp-realtime', () => ({
  emitWa: jest.fn(),
  emitWaToOperator: jest.fn(),
}));

const loggerMock = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
jest.mock('../../config/logger', () => ({ __esModule: true, default: loggerMock }));

jest.mock('../../config/env', () => ({ env: { DEFAULT_COUNTRY_CODE: '91' } }));

jest.mock('../../utils/encryption', () => ({
  encryptJson: (v: unknown) => v,
  decryptJson: (v: unknown) => v,
}));

const deleteFileFromR2Mock = jest.fn();
jest.mock('../storage.service', () => ({ deleteFileFromR2: deleteFileFromR2Mock }));

import { eraseContactTemplateMediaCopies } from '../whatsapp-contact.service';

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.waMessage.findMany.mockResolvedValue([]);
  prismaMock.waMessage.findFirst.mockResolvedValue(null);
  prismaMock.waMediaArchive.findMany.mockResolvedValue([]);
  prismaMock.waMediaArchive.deleteMany.mockResolvedValue({ count: 1 });
  deleteFileFromR2Mock.mockResolvedValue(undefined);
});

describe('eraseContactTemplateMediaCopies', () => {
  it("deletes the copies only this contact's messages carried, header and card alike", async () => {
    prismaMock.waMessage.findMany.mockResolvedValueOnce([
      { id: 'm1', mediaId: 'HDR', payload: { values: { headerMediaId: 'HDR' } } },
      {
        id: 'm2',
        mediaId: null,
        payload: {
          values: {
            carouselCards: [
              { headerMediaId: 'CARD' },
              { headerMediaUrl: 'https://cdn.example/x.jpg' },
            ],
          },
        },
      },
    ]);
    prismaMock.waMediaArchive.findMany.mockResolvedValue([
      { mediaId: 'HDR', mediaUrl: 'whatsapp-media/HDR.pdf', mediaThumbUrl: null },
      {
        mediaId: 'CARD',
        mediaUrl: 'whatsapp-media/CARD.jpg',
        mediaThumbUrl: 'whatsapp-media/thumb/CARD.webp',
      },
    ]);

    await expect(eraseContactTemplateMediaCopies('c1')).resolves.toBe(3);

    expect(prismaMock.waMessage.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { contactId: 'c1', type: 'TEMPLATE' } })
    );
    expect(prismaMock.waMediaArchive.findMany).toHaveBeenCalledWith({
      where: { mediaId: { in: ['HDR', 'CARD'] } },
      select: { mediaId: true, mediaUrl: true, mediaThumbUrl: true },
    });
    expect(deleteFileFromR2Mock).toHaveBeenCalledWith('whatsapp-media/HDR.pdf');
    expect(deleteFileFromR2Mock).toHaveBeenCalledWith('whatsapp-media/CARD.jpg');
    expect(deleteFileFromR2Mock).toHaveBeenCalledWith('whatsapp-media/thumb/CARD.webp');
    expect(prismaMock.waMediaArchive.deleteMany).toHaveBeenCalledWith({
      where: { mediaId: 'HDR' },
    });
    expect(prismaMock.waMediaArchive.deleteMany).toHaveBeenCalledWith({
      where: { mediaId: 'CARD' },
    });
  });

  it("keeps a copy other contacts' messages carry, such as a campaign's banner", async () => {
    prismaMock.waMessage.findMany.mockResolvedValueOnce([
      { id: 'm1', mediaId: 'BANNER', payload: null },
    ]);
    prismaMock.waMediaArchive.findMany.mockResolvedValue([
      { mediaId: 'BANNER', mediaUrl: 'whatsapp-media/BANNER.jpg', mediaThumbUrl: null },
    ]);
    prismaMock.waMessage.findFirst.mockResolvedValueOnce({ id: 'other-contact-message' });

    await expect(eraseContactTemplateMediaCopies('c1')).resolves.toBe(0);

    expect(prismaMock.waMessage.findFirst).toHaveBeenCalledWith({
      where: { mediaId: 'BANNER', contactId: { not: 'c1' } },
      select: { id: true },
    });
    expect(deleteFileFromR2Mock).not.toHaveBeenCalled();
    expect(prismaMock.waMediaArchive.deleteMany).not.toHaveBeenCalled();
  });

  it("keeps a card's copy another contact's carousel carries", async () => {
    prismaMock.waMessage.findMany.mockResolvedValueOnce([
      {
        id: 'm1',
        mediaId: null,
        payload: { values: { carouselCards: [{ headerMediaId: 'CARD' }] } },
      },
    ]);
    prismaMock.waMediaArchive.findMany.mockResolvedValue([
      { mediaId: 'CARD', mediaUrl: 'whatsapp-media/CARD.jpg', mediaThumbUrl: null },
    ]);
    // On no other message's media column, but inside another contact's payload
    prismaMock.waMessage.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'other-contact-message' });

    await expect(eraseContactTemplateMediaCopies('c1')).resolves.toBe(0);

    expect(prismaMock.waMessage.findFirst).toHaveBeenLastCalledWith({
      where: {
        contactId: { not: 'c1' },
        type: 'TEMPLATE',
        payload: {
          path: ['values', 'carouselCards'],
          array_contains: [{ headerMediaId: 'CARD' }],
        },
      },
      select: { id: true },
    });
    expect(prismaMock.waMediaArchive.deleteMany).not.toHaveBeenCalled();
  });

  it('removes the row even when the bucket refuses the delete', async () => {
    prismaMock.waMessage.findMany.mockResolvedValueOnce([
      { id: 'm1', mediaId: 'HDR', payload: null },
    ]);
    prismaMock.waMediaArchive.findMany.mockResolvedValue([
      { mediaId: 'HDR', mediaUrl: 'whatsapp-media/HDR.pdf', mediaThumbUrl: null },
    ]);
    deleteFileFromR2Mock.mockRejectedValue(new Error('AccessDenied'));

    await expect(eraseContactTemplateMediaCopies('c1')).resolves.toBe(0);
    expect(prismaMock.waMediaArchive.deleteMany).toHaveBeenCalledWith({
      where: { mediaId: 'HDR' },
    });
  });

  it('asks nothing more of a contact with no template media', async () => {
    prismaMock.waMessage.findMany.mockResolvedValueOnce([
      { id: 'm1', mediaId: null, payload: { values: {} } },
    ]);

    await expect(eraseContactTemplateMediaCopies('c1')).resolves.toBe(0);
    expect(prismaMock.waMediaArchive.findMany).not.toHaveBeenCalled();
  });
});
