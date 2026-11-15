import { prisma } from '../config/prisma';
import logger from '../config/logger';
import type { FailedSend } from './whatsapp-delivery-fallback.service';

/**
 * Hire Adda: when WhatsApp cannot deliver a message to a customer who is one of
 * our users, and the setting is on (WaSettings.fallbackEmailEnabled), the
 * message goes to their verified email instead. Messages an agent or the bot
 * sent, never campaign sends. At most one such email a day per person and
 * DAILY_CAP a day in all: mail leaves from our own server, whose host has
 * suspended it for bulk traffic before. (The WhatsApp Cloud Module sends no
 * email; it only flags the chat.)
 */

export const DAILY_CAP = 50;

export async function emailFallback(failed: FailedSend, reason: string): Promise<boolean> {
  try {
    const settings = await prisma.waSettings.findUnique({
      where: { id: 'default' },
      select: { fallbackEmailEnabled: true },
    });
    if (!settings?.fallbackEmailEnabled) return false;
    const [message, contact] = await Promise.all([
      prisma.waMessage.findUnique({
        where: { id: failed.messageId },
        select: { type: true, text: true, campaignId: true },
      }),
      prisma.waContact.findUnique({ where: { id: failed.contactId }, select: { userId: true } }),
    ]);
    if (!message || message.campaignId || !contact?.userId) return false;
    const user = await prisma.user.findUnique({
      where: { id: contact.userId },
      select: {
        id: true,
        email: true,
        firstName: true,
        isEmailVerified: true,
        isActive: true,
        isSuspended: true,
      },
    });
    if (!user?.email || !user.isEmailVerified || !user.isActive || user.isSuspended) return false;

    const { redis } = await import('../config/redis');
    const once = await redis
      .set(`wa:fallback-email:u:${user.id}`, '1', 'EX', 86_400, 'NX')
      .catch(() => null);
    if (once !== 'OK') return false;
    const dayKey = `wa:fallback-email:${new Date().toISOString().slice(0, 10)}`;
    const sentToday = await redis.incr(dayKey).catch(() => null);
    if (sentToday === null || sentToday > DAILY_CAP) return false;
    await redis.expire(dayKey, 2 * 86_400).catch(() => undefined);

    const { whatsappUndeliveredEmail } = await import('../templates/email/whatsapp-fallback');
    const email = whatsappUndeliveredEmail({
      name: user.firstName?.trim() || 'there',
      text: message.type === 'TEXT' ? message.text : null,
    });
    const { notificationService } = await import('./notification.service');
    await notificationService.send({
      userId: user.id,
      title: 'A message from Hire Adda',
      message: 'We tried to reach you on WhatsApp and could not, so we sent it by email.',
      type: 'INFO',
      category: 'account',
      metadata: { whatsappFallback: failed.messageId, reason },
      channels: ['in_app', 'email'],
      emailOptions: { to: user.email, subject: email.subject, html: email.html, text: email.text },
    });
    return true;
  } catch (err) {
    logger.warn(`WhatsApp fallback email not sent: ${(err as Error).message}`);
    return false;
  }
}
