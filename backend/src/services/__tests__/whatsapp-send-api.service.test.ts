/**
 * The send API: a retry with the same idempotency key gets the first send's
 * result (no second message), each key has a limit a minute, and a template is
 * found by its name among the approved ones.
 */
const mockPrisma = {
  waApiSend: { findUnique: jest.fn(), create: jest.fn() },
  waMessage: { findUnique: jest.fn() },
  waTemplate: { findFirst: jest.fn() },
};
const mockRedis = { incr: jest.fn(), expire: jest.fn() };
const mockSendTemplate = jest.fn();
const mockSendText = jest.fn();
jest.mock('../../config/prisma', () => ({ prisma: mockPrisma }));
jest.mock('../../config/redis', () => ({ redis: mockRedis }));
jest.mock('../whatsapp-contact.service', () => ({
  upsertContactByPhone: jest.fn(async () => ({ id: 'contact-1' })),
}));
jest.mock('../whatsapp-conversation.service', () => ({
  getConversationForOutbound: jest.fn(async () => ({ id: 'conv-1' })),
}));
jest.mock('../whatsapp-channel.service', () => ({
  getDefaultChannel: jest.fn(async () => ({ id: 'chan-1' })),
}));
jest.mock('../whatsapp-send.service', () => ({
  sendTemplateToConversation: (...a: unknown[]) => mockSendTemplate(...a),
  sendSessionMessage: (...a: unknown[]) => mockSendText(...a),
}));

import { apiSend } from '../whatsapp-send-api.service';

beforeEach(() => {
  mockPrisma.waApiSend.findUnique.mockReset();
  mockPrisma.waApiSend.create.mockReset();
  mockPrisma.waTemplate.findFirst.mockReset();
  mockSendTemplate.mockReset();
  mockSendText.mockReset();
  mockRedis.incr.mockReset();
  mockRedis.incr.mockResolvedValue(1);
  mockPrisma.waApiSend.create.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) => ({
      id: 'send-1',
      ...data,
    })
  );
});

describe('apiSend', () => {
  it('answers a retry from the first send, sending nothing', async () => {
    mockPrisma.waApiSend.findUnique.mockResolvedValue({
      id: 'send-0',
      status: 'sent',
      messageId: 'm-0',
      conversationId: 'conv-1',
      contactId: 'contact-1',
    });
    mockPrisma.waMessage.findUnique.mockResolvedValue({ wamid: 'wamid.0' });
    const result = await apiSend('key-1', null, {
      to: '+919800000000',
      text: 'Hi',
      idempotencyKey: 'x',
    });
    expect(result).toEqual({
      id: 'send-0',
      status: 'sent',
      messageId: 'm-0',
      wamid: 'wamid.0',
      conversationId: 'conv-1',
      contactId: 'contact-1',
      duplicate: true,
    });
    expect(mockSendText).not.toHaveBeenCalled();
  });

  it("refuses past the key's limit a minute", async () => {
    mockPrisma.waApiSend.findUnique.mockResolvedValue(null);
    mockRedis.incr.mockResolvedValue(11);
    await expect(apiSend('key-1', 10, { to: '+919800000000', text: 'Hi' })).rejects.toThrow(
      'This key may send 10 messages a minute'
    );
  });

  it('sends an approved template found by name, with its variables', async () => {
    mockPrisma.waTemplate.findFirst.mockResolvedValue({ id: 'tpl-1' });
    mockSendTemplate.mockResolvedValue({ id: 'm-1', wamid: 'wamid.1', status: 'SENT' });
    const result = await apiSend('key-1', null, {
      to: '+91 98000 00000',
      template: { name: 'order_update', language: 'en', variables: ['Asha', '#1001'] },
    });
    expect(mockSendTemplate.mock.calls[0]).toEqual([
      'conv-1',
      null,
      { templateId: 'tpl-1', bodyParams: ['Asha', '#1001'] },
    ]);
    expect(result).toMatchObject({ status: 'sent', messageId: 'm-1', wamid: 'wamid.1' });
  });

  it('says so when no approved template has that name', async () => {
    mockPrisma.waTemplate.findFirst.mockResolvedValue(null);
    await expect(
      apiSend('key-1', null, { to: '+919800000000', template: { name: 'nope' } })
    ).rejects.toThrow('No approved template "nope"');
  });
});
