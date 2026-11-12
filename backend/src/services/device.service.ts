import { prisma } from '../config/prisma';
import { AppError } from '../middleware/error';
import logger from '../config/logger';

class DeviceService {
  /**
   * Register FCM device token
   */
  async registerFcmToken(
    userId: string,
    token: string,
    platform?: string,
    deviceName?: string,
    /** The sign-in it registers under: ending that session deletes the token */
    sessionId?: string | null
  ) {
    const deviceToken = await prisma.deviceToken.upsert({
      where: { token },
      create: {
        userId,
        token,
        platform,
        deviceName,
        sessionId: sessionId ?? null,
      },
      update: {
        userId, // Re-assign to current user if token was previously registered by another
        platform,
        deviceName,
        sessionId: sessionId ?? null,
        updatedAt: new Date(),
      },
    });

    logger.info(`FCM token registered for user ${userId}`);
    return deviceToken;
  }

  /**
   * Remove FCM device token
   */
  async removeFcmToken(userId: string, tokenId: string): Promise<void> {
    const token = await prisma.deviceToken.findFirst({
      where: { id: tokenId, userId },
    });

    if (!token) {
      throw new AppError('Device token not found', 404);
    }

    await prisma.deviceToken.delete({ where: { id: tokenId } });
    logger.info(`FCM token removed for user ${userId}`);
  }

  /**
   * Get user's FCM tokens
   */
  async getUserFcmTokens(userId: string) {
    return prisma.deviceToken.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
    });
  }

  /**
   * Register web push subscription
   */
  async registerPushSubscription(
    userId: string,
    endpoint: string,
    p256dh: string,
    auth: string,
    userAgent?: string,
    /**
     * The sign-in the browser subscribes under: ending that session deletes
     * the subscription (session.service endSessions). A browser that signs
     * in again re-registers, which moves it to the new session (and account).
     */
    sessionId?: string | null
  ) {
    const subscription = await prisma.pushSubscription.upsert({
      where: { endpoint },
      create: {
        userId,
        endpoint,
        p256dh,
        auth,
        userAgent,
        sessionId: sessionId ?? null,
      },
      update: {
        userId,
        p256dh,
        auth,
        userAgent,
        sessionId: sessionId ?? null,
      },
    });

    logger.info(`Push subscription registered for user ${userId}`);
    return subscription;
  }

  /**
   * Remove web push subscription
   */
  async removePushSubscription(userId: string, subscriptionId: string): Promise<void> {
    const sub = await prisma.pushSubscription.findFirst({
      where: { id: subscriptionId, userId },
    });

    if (!sub) {
      throw new AppError('Push subscription not found', 404);
    }

    await prisma.pushSubscription.delete({ where: { id: subscriptionId } });
    logger.info(`Push subscription removed for user ${userId}`);
  }

  /**
   * Remove push subscription by endpoint (for expired subscriptions)
   */
  async removePushSubscriptionByEndpoint(endpoint: string): Promise<void> {
    await prisma.pushSubscription.deleteMany({ where: { endpoint } });
  }

  /**
   * Sessions ended (sign-out, revoked, expired, account suspended…): delete
   * the push subscriptions and device tokens made under them, so those
   * browsers stop receiving the account's notifications. Rows from before
   * 11 Nov 2026 name no session, so they can't be told apart: the accounts'
   * unbound rows go too (a browser still signed in registers again, bound,
   * on its next page load). Never throws: the sessions have already ended.
   */
  async forgetPushTargetsOf(sessionIds: string[]): Promise<void> {
    if (sessionIds.length === 0) return;
    try {
      const owners = await prisma.session.findMany({
        where: { id: { in: sessionIds } },
        select: { userId: true },
      });
      const userIds = [...new Set(owners.map((s) => s.userId))];
      const where = {
        OR: [
          { sessionId: { in: sessionIds } },
          ...(userIds.length ? [{ userId: { in: userIds }, sessionId: null }] : []),
        ],
      };
      const [subs, tokens] = await Promise.all([
        prisma.pushSubscription.deleteMany({ where }),
        prisma.deviceToken.deleteMany({ where }),
      ]);
      if (subs.count || tokens.count) {
        logger.info(
          `Signed-out sessions: removed ${subs.count} push subscription(s), ${tokens.count} device token(s)`
        );
      }
    } catch (err) {
      logger.warn('Push targets of ended sessions not removed', {
        err: err instanceof Error ? err.message : err,
      });
    }
  }
}

export const deviceService = new DeviceService();
