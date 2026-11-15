/**
 * WhatsApp groups: group traffic is taken out of the 1:1 path, its messages and
 * receipts land on the group's own thread, Meta's webhooks confirm creates and
 * track members, and sends name the group as the recipient.
 */
const mockPrisma = {
  waGroup: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    upsert: jest.fn(),
  },
  waGroupMessage: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn(),
    createMany: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
  },
  waAgent: { findMany: jest.fn() },
  waContact: { findMany: jest.fn() },
};
const mockGraph = jest.fn();
const mockEmit = jest.fn();
const mockArchive = jest.fn();
const mockNotify = jest.fn();
jest.mock('../../config/prisma', () => ({ prisma: mockPrisma }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { warn: jest.fn(), debug: jest.fn(), info: jest.fn(), error: jest.fn() },
}));
jest.mock('../../utils/whatsapp-realtime', () => ({
  emitWa: (...a: unknown[]) => mockEmit(...a),
}));
jest.mock('../whatsapp-graph', () => ({
  graphRequest: (...a: unknown[]) => mockGraph(...a),
}));
jest.mock('../whatsapp-channel.service', () => ({
  channelWithToken: jest.fn(async () => ({
    channel: { id: 'chan-1', phoneNumberId: 'PHONE' },
    token: 'tok',
  })),
  getDefaultChannel: jest.fn(async () => ({ id: 'chan-1', obaStatus: 'APPROVED' })),
  getOrCreateChannel: jest.fn(async () => ({ id: 'chan-1' })),
}));
jest.mock('../whatsapp-media.service', () => ({
  archiveFlowFiles: (...a: unknown[]) => mockArchive(...a),
}));
jest.mock('../whatsapp-group-alerts', () => ({
  notifyGroupStaff: (...a: unknown[]) => mockNotify(...a),
}));

import {
  applyGroupWebhook,
  recordGroupTraffic,
  removeGroupParticipants,
  sendGroupMessage,
  splitGroupTraffic,
  withParticipants,
  withoutParticipants,
} from '../whatsapp-groups.service';

const group = (over: Record<string, unknown> = {}) => ({
  id: 'g-1',
  channelId: 'chan-1',
  metaGroupId: 'META-G',
  requestId: null,
  subject: 'Pune drivers',
  description: null,
  joinApprovalMode: 'approval_required',
  inviteLink: null,
  participants: [],
  participantCount: 0,
  pendingJoinRequests: 0,
  suspended: false,
  status: 'active',
  error: null,
  createdBy: 'admin-1',
  lastMessageAt: null,
  unreadCount: 0,
  refreshedAt: null,
  deletedAt: null,
  createdAt: new Date('2026-11-15T10:00:00Z'),
  updatedAt: new Date('2026-11-15T10:00:00Z'),
  ...over,
});

beforeEach(() => {
  for (const model of Object.values(mockPrisma)) {
    for (const fn of Object.values(model)) (fn as jest.Mock).mockReset();
  }
  mockGraph.mockReset();
  mockEmit.mockReset();
  mockArchive.mockReset();
  mockNotify.mockReset();
  mockPrisma.waGroup.update.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) => group(data)
  );
  mockPrisma.waContact.findMany.mockResolvedValue([]);
});

describe('splitGroupTraffic', () => {
  it('takes group messages and group receipts out of a batch', () => {
    const value = {
      metadata: { phone_number_id: 'PHONE' },
      messages: [
        { id: 'w1', from: '919800000001', group_id: 'META-G', type: 'text' },
        { id: 'w2', from: '919800000002', type: 'text' },
      ],
      statuses: [
        { id: 's1', status: 'read', recipient_type: 'group', recipient_id: 'META-G' },
        { id: 's2', status: 'read', recipient_id: '919800000002' },
        { id: 's3', status: 'sent', biz_opaque_callback_data: 'grp:m-9' },
      ],
    };
    const split = splitGroupTraffic(value);
    expect(split.messages.map((m) => m.id)).toEqual(['w1']);
    expect(split.statuses.map((s) => s.id)).toEqual(['s1', 's3']);
    expect(split.rest.messages.map((m: { id: string }) => m.id)).toEqual(['w2']);
    expect(split.rest.statuses.map((s: { id: string }) => s.id)).toEqual(['s2']);
    expect(split.rest.metadata).toEqual({ phone_number_id: 'PHONE' });
  });

  it('leaves a batch with no group traffic exactly as it was', () => {
    const value = { messages: [{ id: 'w2', from: '1', type: 'text' }] };
    expect(splitGroupTraffic(value).rest).toBe(value);
  });
});

describe('recordGroupTraffic', () => {
  it("stores a member's message on the group's thread with their name", async () => {
    mockPrisma.waGroup.findUnique.mockResolvedValue(group());
    mockPrisma.waGroupMessage.createMany.mockResolvedValue({ count: 1 });
    const value = {
      metadata: { phone_number_id: 'PHONE' },
      contacts: [{ wa_id: '919800000001', user_id: 'IN.111', profile: { name: 'Asha' } }],
    };
    const msg = {
      id: 'wamid.G1',
      from: '919800000001',
      from_user_id: 'IN.111',
      group_id: 'META-G',
      timestamp: '1763200000',
      type: 'image',
      image: { id: 'MEDIA-1', mime_type: 'image/jpeg', caption: 'Shift list' },
    };
    await recordGroupTraffic(value, [msg], []);
    const rows = mockPrisma.waGroupMessage.createMany.mock.calls[0][0].data;
    expect(rows).toEqual([
      expect.objectContaining({
        groupId: 'g-1',
        wamid: 'wamid.G1',
        direction: 'in',
        type: 'image',
        text: 'Shift list',
        mediaId: 'MEDIA-1',
        fromPhone: '919800000001',
        fromUserId: 'IN.111',
        fromName: 'Asha',
      }),
    ]);
    expect(mockPrisma.waGroup.update.mock.calls[0][0].data).toMatchObject({
      unreadCount: { increment: 1 },
    });
    expect(mockArchive).toHaveBeenCalled();
    expect(mockEmit.mock.calls[0][0]).toBe('wa:group-message');
  });

  it('brings in a group it never knew when a message arrives from it', async () => {
    mockPrisma.waGroup.findUnique.mockResolvedValue(null);
    mockPrisma.waGroup.create.mockResolvedValue(group({ id: 'g-new', subject: 'WhatsApp group' }));
    mockPrisma.waGroupMessage.createMany.mockResolvedValue({ count: 1 });
    mockGraph.mockRejectedValue(new Error('offline'));
    await recordGroupTraffic(
      { metadata: { phone_number_id: 'PHONE' } },
      [{ id: 'wamid.G2', group_id: 'META-NEW', type: 'text', text: { body: 'Hi' } }],
      []
    );
    expect(mockPrisma.waGroup.create.mock.calls[0][0].data).toMatchObject({
      metaGroupId: 'META-NEW',
      status: 'active',
    });
    expect(mockPrisma.waGroupMessage.createMany.mock.calls[0][0].data[0]).toMatchObject({
      groupId: 'g-new',
      text: 'Hi',
    });
  });

  it('moves receipts forward only, and one member failing after delivery is a note', async () => {
    mockPrisma.waGroupMessage.findUnique.mockImplementation(
      async ({ where }: { where: { id?: string } }) =>
        where.id === 'm-1'
          ? { id: 'm-1', groupId: 'g-1', wamid: 'wamid.O1', status: 'delivered' }
          : null
    );
    mockPrisma.waGroupMessage.update.mockResolvedValue({});
    await recordGroupTraffic(
      {},
      [],
      [
        {
          id: 'wamid.O1',
          status: 'sent',
          biz_opaque_callback_data: 'grp:m-1',
          recipient_type: 'group',
        },
        {
          id: 'wamid.O1',
          status: 'failed',
          biz_opaque_callback_data: 'grp:m-1',
          recipient_type: 'group',
          errors: [{ code: 131026, title: 'Message undeliverable' }],
        },
        {
          id: 'wamid.O1',
          status: 'read',
          biz_opaque_callback_data: 'grp:m-1',
          recipient_type: 'group',
        },
      ]
    );
    const updates = mockPrisma.waGroupMessage.update.mock.calls.map((c) => c[0].data);
    expect(updates).toEqual([
      { error: 'Not delivered to everyone: Message undeliverable' },
      { status: 'read' },
    ]);
  });
});

describe('applyGroupWebhook', () => {
  it('confirms the group we asked for, with its id and invite link', async () => {
    mockPrisma.waGroup.findUnique.mockImplementation(
      async ({ where }: { where: { requestId?: string; metaGroupId?: string } }) =>
        where.requestId === 'REQ-1'
          ? group({ metaGroupId: null, status: 'creating', requestId: 'REQ-1' })
          : null
    );
    await applyGroupWebhook('group_lifecycle_update', {
      metadata: { phone_number_id: 'PHONE' },
      groups: [
        {
          type: 'group_create',
          group_id: 'META-G',
          request_id: 'REQ-1',
          subject: 'Pune drivers',
          invite_link: 'https://chat.whatsapp.com/ABC',
          join_approval_mode: 'approval_required',
        },
      ],
    });
    expect(mockPrisma.waGroup.update.mock.calls[0][0]).toMatchObject({
      where: { id: 'g-1' },
      data: {
        metaGroupId: 'META-G',
        status: 'active',
        inviteLink: 'https://chat.whatsapp.com/ABC',
      },
    });
  });

  it('marks a refused create as failed and tells whoever made it', async () => {
    mockPrisma.waGroup.findUnique.mockResolvedValue(
      group({ metaGroupId: null, status: 'creating', requestId: 'REQ-2' })
    );
    await applyGroupWebhook('group_lifecycle_update', {
      groups: [
        {
          type: 'group_create',
          request_id: 'REQ-2',
          subject: 'Pune drivers',
          errors: [{ code: 131000, message: 'Number not eligible for groups' }],
        },
      ],
    });
    expect(mockPrisma.waGroup.update.mock.calls[0][0].data).toEqual({
      status: 'failed',
      error: 'Number not eligible for groups',
    });
    expect(mockNotify.mock.calls[0][0]).toEqual(['admin-1']);
  });

  it('keeps the member list as people join and leave', async () => {
    mockPrisma.waGroup.findUnique.mockResolvedValue(
      group({
        participants: [{ waId: '919800000001', userId: 'IN.111', username: null }],
        participantCount: 1,
      })
    );
    await applyGroupWebhook('group_participants_update', {
      groups: [
        {
          type: 'group_participants_add',
          group_id: 'META-G',
          reason: 'invite_link',
          added_participants: [{ wa_id: '919800000002', user_id: 'IN.222' }],
        },
      ],
    });
    expect(mockPrisma.waGroup.update.mock.calls[0][0].data).toMatchObject({
      participantCount: 2,
      participants: [
        { waId: '919800000001', userId: 'IN.111', username: null },
        { waId: '919800000002', userId: 'IN.222', username: null },
      ],
    });
  });

  it('counts a join request and tells the group maker', async () => {
    mockPrisma.waGroup.findUnique.mockResolvedValue(group());
    await applyGroupWebhook('group_participants_update', {
      groups: [
        {
          type: 'group_join_request_created',
          group_id: 'META-G',
          join_request_id: 'JR-1',
          wa_id: '919800000003',
          user_id: 'IN.333',
        },
      ],
    });
    expect(mockPrisma.waGroup.update.mock.calls[0][0].data).toEqual({
      pendingJoinRequests: { increment: 1 },
    });
    expect(mockNotify.mock.calls[0][1].message).toContain('+919800000003 asked to join');
  });
});

describe('sending', () => {
  it('names the group as the recipient and marks our send for its receipts', async () => {
    mockPrisma.waGroup.findUnique.mockResolvedValue(group());
    mockPrisma.waGroupMessage.create.mockResolvedValue({ id: 'm-5', createdAt: new Date() });
    mockPrisma.waGroupMessage.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.waGroupMessage.update.mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'm-5',
        groupId: 'g-1',
        status: 'sent',
        createdAt: new Date(),
        ...data,
      })
    );
    mockGraph.mockResolvedValue({ messages: [{ id: 'wamid.OUT' }] });
    const sent = await sendGroupMessage('g-1', { text: 'Shift starts 9am' }, 'admin-1');
    expect(mockGraph.mock.calls[0][0]).toMatchObject({
      method: 'POST',
      path: 'PHONE/messages',
      body: {
        recipient_type: 'group',
        to: 'META-G',
        biz_opaque_callback_data: 'grp:m-5',
        type: 'text',
        text: { body: 'Shift starts 9am', preview_url: false },
      },
    });
    expect(mockPrisma.waGroupMessage.update.mock.calls[0][0].data).toEqual({ wamid: 'wamid.OUT' });
    expect(sent).toMatchObject({ id: 'm-5', status: 'sent' });
  });

  it('keeps a refused send as failed, with why', async () => {
    mockPrisma.waGroup.findUnique.mockResolvedValue(group());
    mockPrisma.waGroupMessage.create.mockResolvedValue({ id: 'm-6', createdAt: new Date() });
    mockPrisma.waGroupMessage.update.mockResolvedValue({});
    mockGraph.mockRejectedValue(new Error('Group is suspended'));
    await expect(sendGroupMessage('g-1', { text: 'Hello' }, 'admin-1')).rejects.toThrow(
      'Group is suspended'
    );
    expect(mockPrisma.waGroupMessage.update.mock.calls[0][0].data).toEqual({
      status: 'failed',
      error: 'Group is suspended',
    });
  });

  it('removes by number or by BSUID, never a BSUID as a number', async () => {
    mockPrisma.waGroup.findUnique.mockResolvedValue(
      group({
        participants: [
          { waId: '919800000001', userId: 'IN.111', username: null },
          { waId: null, userId: 'IN.222', username: null },
        ],
        participantCount: 2,
      })
    );
    mockGraph.mockResolvedValue({});
    await removeGroupParticipants('g-1', ['+919800000001', 'IN.222']);
    expect(mockGraph.mock.calls[0][0].body.participants).toEqual([
      { user: '919800000001' },
      { user_id: 'IN.222' },
    ]);
    expect(mockPrisma.waGroup.update.mock.calls[0][0].data).toMatchObject({
      participants: [],
      participantCount: 0,
    });
  });
});

describe('member lists', () => {
  it('adds without duplicates and removes by either id', () => {
    const a = { waId: '91980', userId: 'IN.1', username: null };
    const b = { waId: null, userId: 'IN.2', username: 'ravi' };
    expect(withParticipants([a], [{ ...a, username: 'asha' }, b])).toEqual([
      { ...a, username: 'asha' },
      b,
    ]);
    expect(withoutParticipants([a, b], [{ waId: '91980', userId: null, username: null }])).toEqual([
      b,
    ]);
  });
});
