import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { emitWa } from '../utils/whatsapp-realtime';
import { emailFallback } from './whatsapp-fallback-email';
import { AppError } from '../middleware/error';
import { isRetryableErrorCode, isSkipErrorCode } from './whatsapp-error-codes';

/**
 * When WhatsApp cannot deliver a message we sent (Meta's `failed` receipt, or a
 * send Meta refused outright, from whatsapp-send dispatchOutbound), the
 * chat is flagged for follow-up with the reason, so someone reaches the
 * customer another way; Hire Adda can also email the message to a customer who
 * is one of its users (whatsapp-fallback-email, a setting). The flag clears
 * when the customer writes again, or when an agent marks it done.
 *
 * Not campaign sends: a campaign's failures are its page's to report, and an
 * email per failed broadcast message would be a mass mailing.
 */

export interface FailedSend {
  messageId: string;
  conversationId: string;
  contactId: string;
  errorCode: string | null;
  errorTitle: string | null;
}

const REASONS: Record<string, string> = {
  '131026':
    'WhatsApp could not deliver it: the number may not be on WhatsApp, or their app is out of date',
  '131047': 'It is more than 24 hours since they last wrote, so only a template can reach them now',
  '131049': 'WhatsApp held it back to protect their experience (too many marketing messages)',
  '131050': 'They have turned off marketing messages from you',
  '131051': 'WhatsApp does not support that kind of message for them',
  '131053': 'The file could not be sent',
  '131030': "Their number is not on the test number's list of allowed recipients",
  '131008': 'Something the message needs was missing',
  '131009': 'Something in the message was not valid',
  '100': 'Something in the message was not valid',
  '132000': "The template's variables did not match what was filled in",
  '132001': 'The template does not exist in this language, or is not approved yet',
  '132005': 'The template, once filled in, was too long',
  '132007': "The template's content breaks WhatsApp's rules",
  '132012': 'A template variable was in the wrong format',
  '132015': 'The template is paused for low quality',
  '132016': 'The template has been disabled',
};

/**
 * Failures of our own making (the template, the message's parameters, the
 * file, a test number's allow list): the chat is flagged so someone puts it
 * right, but the customer is not emailed about a message that was never theirs
 * to miss.
 */
const OUR_SIDE = new Set([
  '100',
  '131008',
  '131009',
  '131030',
  '131053',
  '132000',
  '132001',
  '132005',
  '132007',
  '132012',
  '132015',
  '132016',
]);

/** Why it failed, in words an agent can act on */
export function failureReason(code: string | null, title: string | null): string {
  return (code && REASONS[code]) || title || 'WhatsApp could not deliver it';
}

/** Failed receipts from one webhook batch (the inbound worker's status pass) */
export async function handleDeliveryFailures(failed: FailedSend[]): Promise<void> {
  // One flag per chat: the latest failure in the batch says it
  const byConversation = new Map<string, FailedSend>();
  for (const f of failed) byConversation.set(f.conversationId, f);
  for (const f of byConversation.values()) {
    try {
      const reason = failureReason(f.errorCode, f.errorTitle);
      await prisma.waConversation.update({
        where: { id: f.conversationId },
        data: { followUpAt: new Date(), followUpReason: reason.slice(0, 300) },
      });
      emitWa(
        'wa:conversation',
        { conversationId: f.conversationId, followUp: true },
        f.conversationId
      );
      if (!f.errorCode || !OUR_SIDE.has(f.errorCode)) await emailFallback(f, reason);
    } catch (err) {
      logger.warn(
        `WhatsApp: follow-up not flagged for ${f.conversationId}: ${(err as Error).message}`
      );
    }
  }
}

/**
 * The people a campaign could not reach (not on WhatsApp, an old app, a file
 * that would not go...), flagged for follow-up in the inbox with the reason, so
 * someone reaches them another way. Only when asked on the campaign page: a
 * campaign's failures never flag chats by themselves, since a broadcast's could
 * be thousands. Not a failure "Retry failed" may get past, and never anyone
 * held back on purpose (opted out, capped: those are SKIPPED, not FAILED).
 * Paged, as retryFailedRecipients is.
 */
export async function flagCampaignFailures(campaignId: string): Promise<{ flagged: number }> {
  const campaign = await prisma.waCampaign.findUnique({
    where: { id: campaignId },
    select: { channelId: true },
  });
  if (!campaign) throw new AppError('Campaign not found', 404, 'WA_CAMPAIGN_NOT_FOUND');
  const PAGE = 2000;
  const now = new Date();
  let cursor: string | undefined;
  let flagged = 0;
  for (;;) {
    const page = await prisma.waCampaignRecipient.findMany({
      where: { campaignId, status: 'FAILED' },
      select: { id: true, contactId: true, errorCode: true },
      orderBy: { id: 'asc' },
      take: PAGE,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
    });
    if (page.length === 0) break;
    cursor = page[page.length - 1].id;
    const byReason = new Map<string, string[]>();
    for (const r of page) {
      const code = r.errorCode;
      if (!code || isRetryableErrorCode(code) || isSkipErrorCode(code)) continue;
      const reason = failureReason(code, null).slice(0, 300);
      const ids = byReason.get(reason) ?? [];
      ids.push(r.contactId);
      byReason.set(reason, ids);
    }
    for (const [reason, contactIds] of byReason) {
      const { count } = await prisma.waConversation.updateMany({
        where: { channelId: campaign.channelId, contactId: { in: contactIds } },
        data: { followUpAt: now, followUpReason: reason },
      });
      flagged += count;
    }
    if (page.length < PAGE) break;
  }
  return { flagged };
}

/** Nothing to chase any more: the customer wrote again, or an agent reached them */
export async function clearFollowUp(conversationId: string): Promise<boolean> {
  const { count } = await prisma.waConversation.updateMany({
    where: { id: conversationId, followUpAt: { not: null } },
    data: { followUpAt: null, followUpReason: null },
  });
  if (count) emitWa('wa:conversation', { conversationId, followUp: false }, conversationId);
  return count > 0;
}
