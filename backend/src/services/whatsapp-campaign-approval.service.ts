import type { WaCampaign } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { emitWa } from '../utils/whatsapp-realtime';
import {
  notifyApprovalDecided,
  notifyApprovalRequested,
} from './whatsapp-campaign-approval-alerts';

/**
 * Broadcast approval: a campaign that reaches more people than the setting
 * allows (WaSettings.campaignApprovalAbove) is launched only after someone
 * other than the person who asked approves it. A scheduled one waits at its
 * time until it is approved (its approval is asked for on its own).
 *
 * approvalStatus: null (not asked) | pending | approved | rejected. Changing what
 * the campaign sends or to whom takes an approval back (updateCampaign).
 */

export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

/** The audience size above which approval is needed (null = off) */
async function threshold(): Promise<number | null> {
  const settings = await prisma.waSettings.findUnique({
    where: { id: 'default' },
    select: { campaignApprovalAbove: true },
  });
  return settings?.campaignApprovalAbove ?? null;
}

/** How many people the campaign would reach, as its launch would count them */
async function audienceOf(campaign: WaCampaign): Promise<number> {
  const existing = await prisma.waCampaignRecipient.count({ where: { campaignId: campaign.id } });
  if (existing > 0) return existing;
  const { previewCampaignAudienceSize } = await import('./whatsapp-campaign.service');
  return previewCampaignAudienceSize(campaign);
}

/** Whether this campaign needs approval now, and the numbers behind it */
export async function approvalNeed(campaign: WaCampaign): Promise<{
  needed: boolean;
  audience: number | null;
  threshold: number | null;
}> {
  const limit = await threshold();
  if (limit === null || campaign.approvalStatus === 'approved') {
    return { needed: false, audience: null, threshold: limit };
  }
  const audience = await audienceOf(campaign);
  return { needed: audience > limit, audience, threshold: limit };
}

/**
 * Before a launch: refuse one that needs approval and has not got it. A
 * resumed campaign was already launched, so it never asks again.
 */
export async function assertLaunchApproved(campaign: WaCampaign): Promise<void> {
  if (campaign.status === 'PAUSED') return;
  const need = await approvalNeed(campaign);
  if (!need.needed) return;
  const who = need.audience?.toLocaleString('en-IN') ?? 'more';
  const limit = need.threshold?.toLocaleString('en-IN') ?? '';
  throw new AppError(
    campaign.approvalStatus === 'pending'
      ? `This campaign reaches ${who} people and is waiting for approval.`
      : campaign.approvalStatus === 'rejected'
        ? `This campaign was not approved${campaign.approvalNote ? `: ${campaign.approvalNote}` : ''}. Change it and ask again.`
        : `This campaign reaches ${who} people, more than the ${limit} that need approval. Ask for approval on the campaign page.`,
    409,
    'WA_CAMPAIGN_NEEDS_APPROVAL'
  );
}

/** Ask for approval: the people who may approve are told */
export async function requestApproval(id: string, by: string | null, note?: string | null) {
  const campaign = await prisma.waCampaign.findUnique({ where: { id } });
  if (!campaign) throw new AppError('Campaign not found', 404, 'WA_CAMPAIGN_NOT_FOUND');
  if (!['DRAFT', 'SCHEDULED'].includes(campaign.status)) {
    throw new AppError(
      'Only a campaign not yet launched can be sent for approval',
      409,
      'WA_APPROVAL_STATE'
    );
  }
  if (campaign.approvalStatus === 'pending') return campaign;
  const need = await approvalNeed(campaign);
  const updated = await prisma.waCampaign.update({
    where: { id },
    data: {
      approvalStatus: 'pending',
      approvalRequestedBy: by,
      approvalRequestedAt: new Date(),
      approvalAudience: need.audience,
      approvalNote: note?.trim() || null,
      approvedBy: null,
      approvedAt: null,
    },
  });
  emitWa('wa:campaign', { campaignId: id });
  notifyApprovalRequested(updated, by);
  return updated;
}

/** For a scheduled campaign that reached its time unapproved: ask once, on its maker's behalf */
export async function requestApprovalIfNone(id: string, by: string | null): Promise<void> {
  try {
    const campaign = await prisma.waCampaign.findUnique({
      where: { id },
      select: { approvalStatus: true },
    });
    if (campaign && !campaign.approvalStatus) await requestApproval(id, by);
  } catch (err) {
    logger.warn(`WhatsApp campaign ${id}: approval not asked for: ${(err as Error).message}`);
  }
}

/**
 * Approve or turn down. Someone other than the person who asked decides;
 * `mayApproveOwn` lets a role with the last word (Hire Adda's super admin)
 * approve their own.
 */
export async function decideApproval(
  id: string,
  input: { approve: boolean; note?: string | null },
  by: string | null,
  opts: { mayApproveOwn?: boolean } = {}
) {
  const campaign = await prisma.waCampaign.findUnique({ where: { id } });
  if (!campaign) throw new AppError('Campaign not found', 404, 'WA_CAMPAIGN_NOT_FOUND');
  if (campaign.approvalStatus !== 'pending') {
    throw new AppError('This campaign is not waiting for approval', 409, 'WA_APPROVAL_STATE');
  }
  if (!opts.mayApproveOwn && by && campaign.approvalRequestedBy === by) {
    throw new AppError(
      'Someone other than the person who asked has to approve it',
      403,
      'WA_APPROVAL_OWN'
    );
  }
  const updated = await prisma.waCampaign.update({
    where: { id },
    data: {
      approvalStatus: input.approve ? 'approved' : 'rejected',
      approvedBy: by,
      approvedAt: new Date(),
      approvalNote: input.note?.trim() || campaign.approvalNote,
    },
  });
  emitWa('wa:campaign', { campaignId: id });
  notifyApprovalDecided(updated, input.approve);
  return updated;
}

/** What to clear when a campaign's message or audience changes */
export const APPROVAL_RESET = {
  approvalStatus: null,
  approvedBy: null,
  approvedAt: null,
} as const;
