/**
 * Tests for send-later TEMPLATE messages carrying every value a template takes
 * (src/services/whatsapp-scheduled-message.service.ts).
 *
 * A scheduled row used to hold a template id and its body values and nothing
 * else, so every template needing a header, a link value, a coupon or an offer
 * expiry was refused for send-later. Now the row carries every value, and its
 * files (the header's, each carousel card's) wait in our own bucket until the
 * dispatch tick uploads them to Meta: a Meta media id expires after 30 days.
 * What can go wrong is expensive and silent — a row refused only when it is
 * sent, a file uploaded under the wrong number, a customer's file left in the
 * bucket for good — so each is pinned here.
 *
 * Prisma and every sibling service are mocked; the logic under test is this
 * module's own.
 */

const prismaMock = {
  waConversation: { findUnique: jest.fn(), findMany: jest.fn() },
  waScheduledMessage: {
    create: jest.fn(),
    findMany: jest.fn(),
    findUnique: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
  },
};
jest.mock('../../config/prisma', () => ({ prisma: prismaMock }));

jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../config/env', () => ({ env: { WHATSAPP_DEFAULT_THROTTLE_PER_SEC: '15' } }));
// The tick's cluster lock, run straight through.
jest.mock('../../utils/distributed-lock', () => ({
  withLock: (_key: string, _ttl: number, fn: () => Promise<unknown>) => fn(),
}));
jest.mock('../../jobs/whatsapp-campaign.worker', () => ({ acquireChannelSendSlot: jest.fn() }));

const sendTemplateMock = jest.fn();
const sendMediaMock = jest.fn();
const assertHeaderUrlMock = jest.fn();
jest.mock('../whatsapp-send.service', () => ({
  sendSessionMessage: jest.fn(),
  sendTemplateToConversation: sendTemplateMock,
  sendMediaMessage: sendMediaMock,
  assertHeaderMediaUrlUsable: assertHeaderUrlMock,
}));
const senderPhoneMock = jest.fn();
jest.mock('../whatsapp-conversation.service', () => ({
  getConversationSenderPhoneId: senderPhoneMock,
}));
const catalogMock = jest.fn();
jest.mock('../whatsapp-channel.service', () => ({ getChannelCatalogId: catalogMock }));
const uploadMock = jest.fn();
jest.mock('../whatsapp.service', () => ({ uploadMediaToMeta: uploadMock }));
const readBlobMock = jest.fn();
const deleteFileMock = jest.fn();
jest.mock('../storage.service', () => ({
  readR2ObjectAsBlob: readBlobMock,
  deleteFileFromR2: deleteFileMock,
}));

const getTemplateMock = jest.fn();
const analyzeMock = jest.fn();
const missingMock = jest.fn();
jest.mock('../whatsapp-template.service', () => ({
  getTemplate: getTemplateMock,
  analyzeTemplateSpec: analyzeMock,
  missingTemplateSendParams: missingMock,
  // Pure carousel helpers, with their real behaviour
  isProductCarousel: (cards: Array<{ headerFormat: string }>) =>
    cards.length > 0 && cards.every((c) => c.headerFormat === 'PRODUCT'),
  carouselCardSpecAt: (cards: Array<{ headerFormat: string }>, index: number) =>
    cards[index] ??
    (cards.length > 0 && cards.every((c) => c.headerFormat === 'PRODUCT')
      ? cards[cards.length - 1]
      : undefined),
}));

import {
  cancelScheduled,
  dispatchDueScheduledMessages,
  scheduleMessage,
} from '../whatsapp-scheduled-message.service';

const CONV = 'conv-1';
const TEMPLATE = 'tpl-1';
const SEND_AT = new Date('2030-01-10T09:00:00Z');

/** A spec that asks for nothing, overridden per case. */
function spec(over: Record<string, unknown> = {}) {
  return {
    headerFormat: 'NONE',
    headerHasTextVar: false,
    headerNeedsMedia: false,
    bodyPositional: 0,
    bodyNamed: [],
    buttonUrlVar: false,
    buttonUrlVarIndexes: [],
    needsOtpCode: false,
    headerNeedsLocation: false,
    needsCouponCode: false,
    needsLtoExpiration: false,
    needsCatalogThumbnail: false,
    needsProductSections: false,
    needsProduct: false,
    hasFlowButton: false,
    carouselCards: [],
    ...over,
  };
}

const approved = (over: Record<string, unknown> = {}) => ({
  id: TEMPLATE,
  name: 'spring_offer',
  status: 'APPROVED',
  category: 'MARKETING',
  components: [],
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.waConversation.findUnique.mockResolvedValue({
    channelId: 'ch-1',
    windowExpiresAt: null,
  });
  prismaMock.waConversation.findMany.mockResolvedValue([{ id: CONV, channelId: 'ch-1' }]);
  prismaMock.waScheduledMessage.create.mockImplementation(({ data }) => ({ id: 'row-1', ...data }));
  prismaMock.waScheduledMessage.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.waScheduledMessage.update.mockResolvedValue({});
  getTemplateMock.mockResolvedValue(approved());
  analyzeMock.mockReturnValue(spec());
  missingMock.mockReturnValue([]);
  catalogMock.mockResolvedValue('catalog-1');
  senderPhoneMock.mockResolvedValue('phone-id-1');
  readBlobMock.mockImplementation(
    async (_key: string, mime: string) => new Blob(['x'], { type: mime })
  );
  deleteFileMock.mockResolvedValue(undefined);
});

describe('scheduleMessage — templates', () => {
  it('stores every value, holding the header file in mediaKey', async () => {
    analyzeMock.mockReturnValue(
      spec({
        headerFormat: 'DOCUMENT',
        headerNeedsMedia: true,
        needsCouponCode: true,
        needsLtoExpiration: true,
      })
    );
    const lto = SEND_AT.getTime() + 86_400_000;

    await scheduleMessage({
      conversationId: CONV,
      kind: 'template',
      templateId: TEMPLATE,
      bodyParams: ['Asha'],
      templateParams: {
        couponCode: 'SAVE20',
        ltoExpirationMs: lto,
        headerMediaFilename: 'Offer.pdf',
      },
      headerFile: {
        key: 'whatsapp-scheduled/a.pdf',
        mime: 'application/pdf',
        filename: 'Offer.pdf',
      },
      sendAt: SEND_AT,
      createdBy: 'user-1',
    });

    // The held file counts as the header for the completeness check: it becomes
    // a media id seconds before the send
    expect(missingMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        bodyParams: ['Asha'],
        couponCode: 'SAVE20',
        headerImageId: expect.any(String),
      })
    );
    const { data } = prismaMock.waScheduledMessage.create.mock.calls[0][0];
    expect(data).toMatchObject({
      kind: 'template',
      templateId: TEMPLATE,
      bodyParams: ['Asha'],
      templateParams: { couponCode: 'SAVE20', ltoExpirationMs: lto },
      mediaKey: 'whatsapp-scheduled/a.pdf',
      mediaMime: 'application/pdf',
      mediaFilename: 'Offer.pdf',
      status: 'PENDING',
    });
    expect(data.fileKeys).toBeUndefined();
  });

  it("lists a carousel's card files in fileKeys", async () => {
    analyzeMock.mockReturnValue(
      spec({ carouselCards: [{ headerFormat: 'IMAGE' }, { headerFormat: 'IMAGE' }] })
    );

    await scheduleMessage({
      conversationId: CONV,
      kind: 'template',
      templateId: TEMPLATE,
      templateParams: {
        carouselCards: [
          { file: { key: 'whatsapp-scheduled/1.png', mime: 'image/png', filename: '1.png' } },
          { headerMediaUrl: 'https://cdn.example.com/2.jpg' },
        ],
      },
      sendAt: SEND_AT,
    });

    // The file card counts as having its image; the link card keeps its link
    const supplied = missingMock.mock.calls[0][1];
    expect(supplied.carouselCards[0].headerMediaId).toEqual(expect.any(String));
    expect(supplied.carouselCards[1].headerMediaUrl).toBe('https://cdn.example.com/2.jpg');
    const { data } = prismaMock.waScheduledMessage.create.mock.calls[0][0];
    expect(data.fileKeys).toEqual(['whatsapp-scheduled/1.png']);
    expect(data.mediaKey).toBeUndefined();
  });

  it('refuses a one-time code template, whose code would expire before it arrived', async () => {
    getTemplateMock.mockResolvedValue(approved({ category: 'AUTHENTICATION' }));

    await expect(
      scheduleMessage({
        conversationId: CONV,
        kind: 'template',
        templateId: TEMPLATE,
        sendAt: SEND_AT,
      })
    ).rejects.toMatchObject({ code: 'WA_TEMPLATE_OTP_NOT_SCHEDULABLE' });
    expect(prismaMock.waScheduledMessage.create).not.toHaveBeenCalled();
  });

  it('refuses a template still missing a value, naming it', async () => {
    missingMock.mockReturnValue(['a coupon code']);

    await expect(
      scheduleMessage({
        conversationId: CONV,
        kind: 'template',
        templateId: TEMPLATE,
        sendAt: SEND_AT,
      })
    ).rejects.toMatchObject({
      code: 'WA_TEMPLATE_PARAMS_MISSING',
      message: expect.stringContaining('a coupon code'),
    });
    expect(prismaMock.waScheduledMessage.create).not.toHaveBeenCalled();
  });

  it('refuses a header file Meta would refuse for this header', async () => {
    analyzeMock.mockReturnValue(spec({ headerFormat: 'IMAGE', headerNeedsMedia: true }));

    // A WebP is a sticker to Meta, never an image header
    await expect(
      scheduleMessage({
        conversationId: CONV,
        kind: 'template',
        templateId: TEMPLATE,
        headerFile: {
          key: 'whatsapp-scheduled/logo.webp',
          mime: 'image/webp',
          filename: 'logo.webp',
        },
        sendAt: SEND_AT,
      })
    ).rejects.toMatchObject({ code: 'WA_TEMPLATE_HEADER_FILE_WRONG_TYPE' });
  });

  it('refuses an offer that would expire before the message goes out', async () => {
    analyzeMock.mockReturnValue(spec({ needsLtoExpiration: true }));

    await expect(
      scheduleMessage({
        conversationId: CONV,
        kind: 'template',
        templateId: TEMPLATE,
        templateParams: { ltoExpirationMs: SEND_AT.getTime() - 60_000 },
        sendAt: SEND_AT,
      })
    ).rejects.toMatchObject({ code: 'WA_TEMPLATE_OFFER_EXPIRED_AT_SEND_TIME' });
  });

  it('refuses a product template on a number with no catalogue', async () => {
    analyzeMock.mockReturnValue(spec({ headerFormat: 'PRODUCT', needsProduct: true }));
    catalogMock.mockResolvedValue(null);

    await expect(
      scheduleMessage({
        conversationId: CONV,
        kind: 'template',
        templateId: TEMPLATE,
        templateParams: { productRetailerId: 'SKU-1' },
        sendAt: SEND_AT,
      })
    ).rejects.toMatchObject({ code: 'WA_NO_CATALOG' });
    expect(catalogMock).toHaveBeenCalledWith('ch-1');
  });
});

/** A due template row, as the dispatcher reads it. */
function dueRow(over: Record<string, unknown> = {}) {
  return {
    id: 'row-1',
    conversationId: CONV,
    kind: 'template',
    text: null,
    templateId: TEMPLATE,
    bodyParams: ['Asha'],
    templateParams: null,
    mediaKey: null,
    mediaMime: null,
    mediaFilename: null,
    caption: null,
    fileKeys: [],
    createdBy: 'user-1',
    sendAt: SEND_AT,
    status: 'PENDING',
    ...over,
  };
}

describe('dispatchDueScheduledMessages — templates', () => {
  it("uploads the header file under the thread's own number, sends every value, then deletes the file", async () => {
    prismaMock.waScheduledMessage.findMany.mockResolvedValue([
      dueRow({
        templateParams: { couponCode: 'SAVE20', ltoExpirationMs: 1_900_000_000_000 },
        mediaKey: 'whatsapp-scheduled/a.pdf',
        mediaMime: 'application/pdf',
        mediaFilename: 'Offer.pdf',
      }),
    ]);
    uploadMock.mockResolvedValue('meta-media-1');

    await dispatchDueScheduledMessages();

    // A media id is scoped to the number that uploaded it
    expect(uploadMock).toHaveBeenCalledWith(
      expect.any(Blob),
      'application/pdf',
      'Offer.pdf',
      'phone-id-1'
    );
    expect(sendTemplateMock).toHaveBeenCalledWith(CONV, 'user-1', {
      templateId: TEMPLATE,
      bodyParams: ['Asha'],
      couponCode: 'SAVE20',
      ltoExpirationMs: 1_900_000_000_000,
      headerImageId: 'meta-media-1',
      headerMediaFilename: 'Offer.pdf',
    });
    expect(deleteFileMock).toHaveBeenCalledWith('whatsapp-scheduled/a.pdf');
    expect(prismaMock.waScheduledMessage.update).toHaveBeenCalledWith({
      where: { id: 'row-1' },
      data: { error: null, mediaKey: null, fileKeys: [] },
    });
  });

  it("uploads each card's file and sends it as that card's media id", async () => {
    prismaMock.waScheduledMessage.findMany.mockResolvedValue([
      dueRow({
        bodyParams: null,
        templateParams: {
          carouselCards: [
            {
              file: { key: 'whatsapp-scheduled/1.png', mime: 'image/png', filename: '1.png' },
              bodyParams: ['First'],
            },
            { headerMediaUrl: 'https://cdn.example.com/2.jpg', bodyParams: ['Second'] },
          ],
        },
        fileKeys: ['whatsapp-scheduled/1.png'],
      }),
    ]);
    uploadMock.mockResolvedValue('meta-card-1');

    await dispatchDueScheduledMessages();

    expect(uploadMock).toHaveBeenCalledTimes(1);
    expect(sendTemplateMock).toHaveBeenCalledWith(CONV, 'user-1', {
      templateId: TEMPLATE,
      bodyParams: undefined,
      carouselCards: [
        { headerMediaId: 'meta-card-1', bodyParams: ['First'] },
        { headerMediaUrl: 'https://cdn.example.com/2.jpg', bodyParams: ['Second'] },
      ],
    });
    expect(deleteFileMock).toHaveBeenCalledWith('whatsapp-scheduled/1.png');
  });

  it('marks a refused send FAILED and deletes its files: nothing retries it', async () => {
    prismaMock.waScheduledMessage.findMany.mockResolvedValue([
      dueRow({
        mediaKey: 'whatsapp-scheduled/h.jpg',
        mediaMime: 'image/jpeg',
        mediaFilename: 'h.jpg',
        fileKeys: ['whatsapp-scheduled/c.jpg'],
      }),
    ]);
    uploadMock.mockResolvedValue('meta-media-1');
    sendTemplateMock.mockRejectedValueOnce(
      Object.assign(new Error('Template is not approved'), { code: 'WA_TEMPLATE_NOT_APPROVED' })
    );

    await dispatchDueScheduledMessages();

    expect(prismaMock.waScheduledMessage.update).toHaveBeenCalledWith({
      where: { id: 'row-1' },
      data: expect.objectContaining({ status: 'FAILED', mediaKey: null, fileKeys: [] }),
    });
    expect(deleteFileMock).toHaveBeenCalledWith('whatsapp-scheduled/h.jpg');
    expect(deleteFileMock).toHaveBeenCalledWith('whatsapp-scheduled/c.jpg');
  });

  it('keeps the files of a throttled send for the next tick', async () => {
    prismaMock.waScheduledMessage.findMany.mockResolvedValue([
      dueRow({
        mediaKey: 'whatsapp-scheduled/h.jpg',
        mediaMime: 'image/jpeg',
        mediaFilename: 'h.jpg',
      }),
    ]);
    uploadMock.mockResolvedValue('meta-media-1');
    sendTemplateMock.mockRejectedValueOnce(
      Object.assign(new Error('Throttled'), { code: '130429' })
    );

    await dispatchDueScheduledMessages();

    expect(prismaMock.waScheduledMessage.update).toHaveBeenCalledWith({
      where: { id: 'row-1' },
      data: { status: 'PENDING', sentAt: null },
    });
    expect(deleteFileMock).not.toHaveBeenCalled();
  });
});

describe('cancelScheduled', () => {
  it("deletes a template's header file and its cards' files", async () => {
    prismaMock.waScheduledMessage.findUnique.mockResolvedValue({
      id: 'row-1',
      conversationId: CONV,
      status: 'PENDING',
      mediaKey: 'whatsapp-scheduled/h.jpg',
      fileKeys: ['whatsapp-scheduled/1.png', 'whatsapp-scheduled/2.png'],
    });

    const res = await cancelScheduled('row-1', CONV);

    expect(deleteFileMock).toHaveBeenCalledTimes(3);
    expect(deleteFileMock).toHaveBeenCalledWith('whatsapp-scheduled/h.jpg');
    expect(deleteFileMock).toHaveBeenCalledWith('whatsapp-scheduled/1.png');
    expect(deleteFileMock).toHaveBeenCalledWith('whatsapp-scheduled/2.png');
    expect(res).toMatchObject({ status: 'CANCELLED', mediaKey: null, fileKeys: [] });
  });
});
