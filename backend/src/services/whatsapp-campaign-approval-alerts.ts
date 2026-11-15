import type { WaCampaign } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';

/**
 * Campaign approval news (whatsapp-campaign-approval.service), Hire Adda's way:
 * the bell and push. Those who may approve (whatsapp.campaigns.approve, and
 * every super admin) hear of a request; the person who asked hears the
 * decision. The WhatsApp Cloud Module sends `wa:alert` socket frames instead.
 * Fire-and-forget: an alert never fails the request or the decision.
 */

const link = (campaignId: string) => `/super-admin/whatsapp/campaigns/${campaignId}`;

async function send(userId: string, title: string, message: string, campaignId: string) {
  const { notificationService } = await import('./notification.service');
  await notificationService.send({
    userId,
    title,
    message,
    type: 'INFO',
    category: 'admin',
    link: link(campaignId),
    metadata: { whatsappCampaignId: campaignId, whatsappEvent: 'campaign_approval' },
    channels: ['in_app', 'fcm', 'web_push'],
  });
}

export function notifyApprovalRequested(campaign: WaCampaign, by: string | null): void {
  void (async () => {
    try {
      const { getHolders } = await import('./permission.service');
      const [holders, superAdmins] = await Promise.all([
        getHolders('whatsapp.campaigns.approve'),
        prisma.user.findMany({
          where: { role: 'SUPER_ADMIN', isActive: true, isSuspended: false },
          select: { id: true },
        }),
      ]);
      const ids = new Set<string>([
        ...holders.filter((h) => h.admin.isActive && !h.admin.isSuspended).map((h) => h.admin.id),
        ...superAdmins.map((u) => u.id),
      ]);
      if (by) ids.delete(by);
      const reach = campaign.approvalAudience?.toLocaleString('en-IN') ?? 'many';
      for (const id of ids) {
        await send(
          id,
          'A WhatsApp campaign is waiting for approval',
          `“${campaign.name}” would reach ${reach} people. Approve it or turn it down on its page.`,
          campaign.id
        );
      }
    } catch (err) {
      logger.warn(`WhatsApp campaign approval alert not sent: ${(err as Error).message}`);
    }
  })();
}

export function notifyApprovalDecided(campaign: WaCampaign, approved: boolean): void {
  const asker = campaign.approvalRequestedBy;
  if (!asker) return;
  void send(
    asker,
    approved ? 'Your WhatsApp campaign was approved' : 'Your WhatsApp campaign was not approved',
    approved
      ? `“${campaign.name}” can be launched now${campaign.scheduledAt ? ', and goes out at its scheduled time' : ''}.`
      : `“${campaign.name}” was turned down${campaign.approvalNote ? `: ${campaign.approvalNote}` : '.'}`,
    campaign.id
  ).catch((err) =>
    logger.warn(`WhatsApp campaign approval decision not told: ${(err as Error).message}`)
  );
}
