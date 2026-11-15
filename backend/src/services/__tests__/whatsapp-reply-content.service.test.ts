/**
 * Tests for sending rich automatic replies
 * (src/services/whatsapp-reply-content.service.ts): each kind of message goes
 * through the send path an agent's message of that kind takes, contact tokens
 * and a bot's slots are filled in, and our files are uploaded to Meta under the
 * conversation's own number, the media id then reused for 25 days.
 */

const prismaMock = {
  waAutoMedia: { findUnique: jest.fn() },
  waConversation: { findUnique: jest.fn() },
  $executeRaw: jest.fn(),
};
jest.mock('../../config/prisma', () => ({ prisma: prismaMock }));

jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

const getConversationSenderPhoneIdMock = jest.fn();
jest.mock('../whatsapp-conversation.service', () => ({
  getConversationSenderPhoneId: getConversationSenderPhoneIdMock,
}));

const uploadMediaToMetaMock = jest.fn();
jest.mock('../whatsapp.service', () => ({ uploadMediaToMeta: uploadMediaToMetaMock }));

const readR2ObjectAsBlobMock = jest.fn();
jest.mock('../storage.service', () => ({ readR2ObjectAsBlob: readR2ObjectAsBlobMock }));

const sendMock = {
  sendSessionMessage: jest.fn(),
  sendMediaMessage: jest.fn(),
  sendInteractiveMessage: jest.fn(),
  sendLocation: jest.fn(),
  sendContacts: jest.fn(),
  sendTemplateToConversation: jest.fn(),
};
jest.mock('../whatsapp-send.service', () => sendMock);

const archiveMock = jest.fn();
jest.mock('../whatsapp-media.service', () => ({ archiveSentTemplateMedia: archiveMock }));

const resolveTemplateVarsMock = jest.fn();
jest.mock('../whatsapp-campaign.service', () => ({ resolveTemplateVars: resolveTemplateVarsMock }));

import { sendOptOutConfirmationContent, sendReplyContent } from '../whatsapp-reply-content.service';

const FILE = {
  key: 'whatsapp-auto-media/00000000-0000-4000-8000-000000000001.jpg',
  mime: 'image/jpeg',
  filename: 'welcome.jpg',
  size: 2048,
};
const sent = { id: 'm1', status: 'SENT' };

beforeEach(() => {
  jest.clearAllMocks();
  for (const fn of Object.values(sendMock)) fn.mockResolvedValue(sent);
  prismaMock.waConversation.findUnique.mockResolvedValue({
    contact: { name: 'Asha', profileName: null, phone: '919800000000', attributes: {} },
  });
  prismaMock.waAutoMedia.findUnique.mockResolvedValue({ ...FILE, metaIds: null });
  prismaMock.$executeRaw.mockResolvedValue(1);
  getConversationSenderPhoneIdMock.mockResolvedValue('PHONE1');
  readR2ObjectAsBlobMock.mockResolvedValue(new Blob(['x']));
  uploadMediaToMetaMock.mockResolvedValue('MEDIA1');
});

describe('sendReplyContent', () => {
  it('sends text with the contact and the slots filled in', async () => {
    await sendReplyContent(
      'c1',
      { type: 'text', text: 'Hi {{name}}, your slot is {{slot}}' },
      { transform: (t) => t.replace('{{slot}}', '10am') }
    );

    expect(sendMock.sendSessionMessage).toHaveBeenCalledWith('c1', null, {
      type: 'text',
      text: 'Hi Asha, your slot is 10am',
    });
  });

  it('uploads our file to Meta under the conversation number and keeps the media id', async () => {
    await sendReplyContent('c1', { type: 'media', kind: 'image', file: FILE, caption: 'Welcome' });

    expect(readR2ObjectAsBlobMock).toHaveBeenCalledWith(FILE.key, 'image/jpeg');
    expect(uploadMediaToMetaMock).toHaveBeenCalledWith(
      expect.any(Blob),
      'image/jpeg',
      'welcome.jpg',
      'PHONE1'
    );
    expect(sendMock.sendMediaMessage).toHaveBeenCalledWith('c1', null, {
      kind: 'image',
      mediaId: 'MEDIA1',
      mime: 'image/jpeg',
      size: 2048,
      caption: 'Welcome',
      contextWamid: null,
    });
    // Kept for the next send, and archived for the inbox
    expect(prismaMock.$executeRaw).toHaveBeenCalled();
    expect(archiveMock).toHaveBeenCalledWith([{ mediaId: 'MEDIA1', format: 'image' }]);
  });

  it('reuses a media id uploaded under the same number within 25 days', async () => {
    prismaMock.waAutoMedia.findUnique.mockResolvedValue({
      ...FILE,
      metaIds: { PHONE1: { id: 'CACHED', at: new Date().toISOString() } },
    });

    await sendReplyContent('c1', { type: 'media', kind: 'image', file: FILE });

    expect(uploadMediaToMetaMock).not.toHaveBeenCalled();
    expect(sendMock.sendMediaMessage.mock.calls[0][2]).toMatchObject({ mediaId: 'CACHED' });
  });

  it('uploads again for another number, or once the id is too old to trust', async () => {
    prismaMock.waAutoMedia.findUnique.mockResolvedValue({
      ...FILE,
      metaIds: {
        PHONE2: { id: 'OTHER', at: new Date().toISOString() },
        PHONE1: { id: 'OLD', at: new Date(Date.now() - 26 * 24 * 3600_000).toISOString() },
      },
    });

    await sendReplyContent('c1', { type: 'media', kind: 'image', file: FILE });

    expect(uploadMediaToMetaMock).toHaveBeenCalledTimes(1);
    expect(sendMock.sendMediaMessage.mock.calls[0][2]).toMatchObject({ mediaId: 'MEDIA1' });
  });

  it('drops a caption WhatsApp would refuse on audio', async () => {
    await sendReplyContent('c1', {
      type: 'media',
      kind: 'audio',
      link: 'https://x/a.ogg',
      caption: 'Hi',
    });

    expect(sendMock.sendMediaMessage.mock.calls[0][2]).not.toHaveProperty('caption');
  });

  it("sends an interactive message with its media header and cards' files uploaded", async () => {
    await sendReplyContent(
      'c1',
      {
        type: 'interactive',
        interactive: {
          kind: 'button',
          bodyText: 'Hi {{name}}',
          header: { type: 'image', file: FILE },
          footerText: 'Reply any time',
          buttons: [{ id: 'b1', title: 'Yes' }],
        },
      },
      { contextWamid: 'wamid.Q' }
    );

    expect(sendMock.sendInteractiveMessage).toHaveBeenCalledWith('c1', null, {
      kind: 'button',
      bodyText: 'Hi Asha',
      header: { type: 'image', id: 'MEDIA1' },
      footerText: 'Reply any time',
      buttons: [{ id: 'b1', title: 'Yes' }],
      contextWamid: 'wamid.Q',
    });
  });

  it('refuses a file that is gone', async () => {
    prismaMock.waAutoMedia.findUnique.mockResolvedValue(null);

    await expect(
      sendReplyContent('c1', { type: 'media', kind: 'image', file: FILE })
    ).rejects.toMatchObject({ statusCode: 409, code: 'WA_AUTO_MEDIA_MISSING' });
    expect(sendMock.sendMediaMessage).not.toHaveBeenCalled();
  });

  it('sends a location, contact cards and a template through their own paths', async () => {
    resolveTemplateVarsMock.mockReturnValue(['Asha']);

    await sendReplyContent('c1', {
      type: 'location',
      latitude: 12.9,
      longitude: 77.6,
      name: 'Office',
    });
    await sendReplyContent('c1', {
      type: 'contacts',
      contacts: [{ name: { formatted_name: 'Desk' }, phones: [{ phone: '+911234567890' }] }],
    });
    await sendReplyContent('c1', { type: 'template', templateId: 't1', variables: ['name'] });

    expect(sendMock.sendLocation).toHaveBeenCalledWith('c1', null, {
      latitude: 12.9,
      longitude: 77.6,
      name: 'Office',
      contextWamid: null,
    });
    expect(sendMock.sendContacts.mock.calls[0][2].contacts[0].name.formatted_name).toBe('Desk');
    expect(resolveTemplateVarsMock).toHaveBeenCalledWith(
      ['name'],
      expect.objectContaining({ name: 'Asha' })
    );
    expect(sendMock.sendTemplateToConversation).toHaveBeenCalledWith('c1', null, {
      templateId: 't1',
      bodyParams: ['Asha'],
    });
  });
});

describe('the opt-out confirmation', () => {
  it('goes past the do-not-contact list, and nothing else does', async () => {
    await sendReplyContent('c1', { type: 'location', latitude: 1, longitude: 2 });
    // Every other reply calls the send exactly as before: no policy at all
    expect(sendMock.sendLocation.mock.calls[0]).toHaveLength(3);

    await sendOptOutConfirmationContent('c1', {
      type: 'interactive',
      interactive: {
        kind: 'button',
        bodyText: 'You are unsubscribed.',
        buttons: [{ id: 'START', title: 'Subscribe again' }],
      },
    });
    expect(sendMock.sendInteractiveMessage).toHaveBeenCalledWith(
      'c1',
      null,
      expect.objectContaining({ bodyText: 'You are unsubscribed.' }),
      { bypassSuppression: true }
    );
  });

  it('is never a template, and is nothing when no whole message is stored', async () => {
    await expect(
      sendReplyContent(
        'c1',
        { type: 'template', templateId: 't1', variables: [] },
        { bypassSuppression: true }
      )
    ).rejects.toThrow('A template cannot be sent past the do-not-contact list');
    expect(sendMock.sendTemplateToConversation).not.toHaveBeenCalled();
    expect(await sendOptOutConfirmationContent('c1', null)).toBeNull();
  });
});
