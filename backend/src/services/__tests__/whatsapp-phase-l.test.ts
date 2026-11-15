/**
 * Large-broadcast approval (launch refused until someone else approves), the
 * follow-up flag a failed delivery leaves on its chat, and the media library's
 * files going out as messages.
 */
const mockPrisma = {
  waSettings: { findUnique: jest.fn() },
  waCampaign: { findUnique: jest.fn(), update: jest.fn() },
  waCampaignRecipient: { count: jest.fn() },
  waConversation: { update: jest.fn(), updateMany: jest.fn() },
  waMediaLibraryItem: { findUnique: jest.fn(), update: jest.fn(), create: jest.fn() },
};
const mockEmit = jest.fn();
const mockEmailFallback = jest.fn();
const mockSendReply = jest.fn();
const mockNotify = { requested: jest.fn(), decided: jest.fn() };
const mockAutoMedia = {
  assertAutoMediaUsable: jest.fn(),
  syncAutoMediaOwner: jest.fn(),
  releaseAutoMediaOwner: jest.fn(),
};
jest.mock('../../config/prisma', () => ({ prisma: mockPrisma }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { warn: jest.fn(), debug: jest.fn(), info: jest.fn(), error: jest.fn() },
}));
jest.mock('../../utils/whatsapp-realtime', () => ({
  emitWa: (...a: unknown[]) => mockEmit(...a),
}));
jest.mock('../whatsapp-fallback-email', () => ({
  emailFallback: (...a: unknown[]) => mockEmailFallback(...a),
}));
jest.mock('../whatsapp-reply-content.service', () => ({
  sendReplyContent: (...a: unknown[]) => mockSendReply(...a),
}));
jest.mock('../whatsapp-campaign-approval-alerts', () => ({
  notifyApprovalRequested: (...a: unknown[]) => mockNotify.requested(...a),
  notifyApprovalDecided: (...a: unknown[]) => mockNotify.decided(...a),
}));
jest.mock('../whatsapp-auto-media.service', () => mockAutoMedia);
jest.mock('../whatsapp-campaign.service', () => ({
  previewCampaignAudienceSize: jest.fn(async () => 12000),
}));

import { assertLaunchApproved, decideApproval } from '../whatsapp-campaign-approval.service';
import { clearFollowUp, handleDeliveryFailures } from '../whatsapp-delivery-fallback.service';
import { sendLibraryItem } from '../whatsapp-media-library.service';

const campaign = (over: Record<string, unknown> = {}) =>
  ({
    id: 'camp-1',
    name: 'Diwali offers',
    status: 'DRAFT',
    approvalStatus: null,
    approvalRequestedBy: null,
    approvalNote: null,
    templateId: 'tpl-1',
    ...over,
  }) as never;

beforeEach(() => {
  for (const model of Object.values(mockPrisma)) {
    for (const fn of Object.values(model)) (fn as jest.Mock).mockReset();
  }
  for (const fn of [
    mockEmit,
    mockEmailFallback,
    mockSendReply,
    mockNotify.requested,
    mockNotify.decided,
  ]) {
    fn.mockReset();
  }
  mockPrisma.waCampaignRecipient.count.mockResolvedValue(0);
});

describe('approval', () => {
  it('refuses to launch a broadcast bigger than the setting allows until approved', async () => {
    mockPrisma.waSettings.findUnique.mockResolvedValue({ campaignApprovalAbove: 5000 });
    await expect(assertLaunchApproved(campaign())).rejects.toMatchObject({
      statusCode: 409,
      code: 'WA_CAMPAIGN_NEEDS_APPROVAL',
    });
    await expect(
      assertLaunchApproved(campaign({ approvalStatus: 'approved' }))
    ).resolves.toBeUndefined();
  });

  it('lets a small broadcast, a resumed one, or any one with the setting off go', async () => {
    mockPrisma.waSettings.findUnique.mockResolvedValue({ campaignApprovalAbove: 50000 });
    await expect(assertLaunchApproved(campaign())).resolves.toBeUndefined();
    mockPrisma.waSettings.findUnique.mockResolvedValue({ campaignApprovalAbove: 5 });
    await expect(assertLaunchApproved(campaign({ status: 'PAUSED' }))).resolves.toBeUndefined();
    mockPrisma.waSettings.findUnique.mockResolvedValue({ campaignApprovalAbove: null });
    await expect(assertLaunchApproved(campaign())).resolves.toBeUndefined();
  });

  it('needs someone other than the person who asked', async () => {
    mockPrisma.waCampaign.findUnique.mockResolvedValue(
      campaign({ approvalStatus: 'pending', approvalRequestedBy: 'asha' })
    );
    await expect(decideApproval('camp-1', { approve: true }, 'asha')).rejects.toMatchObject({
      code: 'WA_APPROVAL_OWN',
    });
    mockPrisma.waCampaign.update.mockImplementation(async ({ data }: { data: object }) =>
      campaign({ ...data, approvalRequestedBy: 'asha' })
    );
    await decideApproval('camp-1', { approve: true }, 'ravi');
    expect(mockPrisma.waCampaign.update.mock.calls[0][0].data).toMatchObject({
      approvalStatus: 'approved',
      approvedBy: 'ravi',
    });
    expect(mockNotify.decided.mock.calls[0][1]).toBe(true);
  });
});

describe('delivery fallback', () => {
  it('flags each chat once, with the reason, and tries the email', async () => {
    mockPrisma.waConversation.update.mockResolvedValue({});
    mockEmailFallback.mockResolvedValue(false);
    await handleDeliveryFailures([
      {
        messageId: 'm-1',
        conversationId: 'conv-1',
        contactId: 'c-1',
        errorCode: '131026',
        errorTitle: null,
      },
      {
        messageId: 'm-2',
        conversationId: 'conv-1',
        contactId: 'c-1',
        errorCode: '131047',
        errorTitle: null,
      },
    ]);
    expect(mockPrisma.waConversation.update).toHaveBeenCalledTimes(1);
    expect(mockPrisma.waConversation.update.mock.calls[0][0].data.followUpReason).toContain(
      'only a template can reach them'
    );
    expect(mockEmailFallback).toHaveBeenCalledTimes(1);
  });

  it('clears the flag when there is one to clear', async () => {
    mockPrisma.waConversation.updateMany.mockResolvedValue({ count: 0 });
    expect(await clearFollowUp('conv-1')).toBe(false);
    expect(mockEmit).not.toHaveBeenCalled();
    mockPrisma.waConversation.updateMany.mockResolvedValue({ count: 1 });
    expect(await clearFollowUp('conv-1')).toBe(true);
    expect(mockEmit.mock.calls[0][1]).toEqual({ conversationId: 'conv-1', followUp: false });
  });
});

describe('media library', () => {
  it('sends a document with its name, and keeps captions off audio', async () => {
    const file = {
      key: 'whatsapp-auto-media/x.pdf',
      mime: 'application/pdf',
      filename: 'Price list.pdf',
      size: 900,
    };
    mockPrisma.waMediaLibraryItem.findUnique.mockResolvedValue({
      id: 'lib-1',
      kind: 'document',
      file,
      caption: 'Our prices',
    });
    mockPrisma.waMediaLibraryItem.update.mockResolvedValue({});
    mockSendReply.mockResolvedValue({ id: 'm-9' });
    await sendLibraryItem('conv-1', 'lib-1', { caption: null, actorUserId: 'asha' });
    expect(mockSendReply.mock.calls[0]).toEqual([
      'conv-1',
      { type: 'media', kind: 'document', file, caption: 'Our prices', filename: 'Price list.pdf' },
      { actorUserId: 'asha' },
    ]);

    mockPrisma.waMediaLibraryItem.findUnique.mockResolvedValue({
      id: 'lib-2',
      kind: 'audio',
      file: { ...file, mime: 'audio/ogg', filename: 'hello.ogg' },
      caption: null,
    });
    await sendLibraryItem('conv-1', 'lib-2', { caption: 'ignored', actorUserId: 'asha' });
    expect(mockSendReply.mock.calls[1][1]).toEqual({
      type: 'media',
      kind: 'audio',
      file: { ...file, mime: 'audio/ogg', filename: 'hello.ogg' },
    });
  });
});
