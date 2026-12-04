import logger from '../config/logger';
import { staffMember, staffWith } from '../services/assisted-hiring-notify';
import type { CommunityKey } from './access';

/**
 * Notices to staff (PLAN.md 6.11). All four are in the panel only: no email
 * and no WhatsApp (D18). None says anything a post keeps private.
 */

export const COMMUNITY_NOTICES = 'community';

export interface Notice {
  title: string;
  message: string;
  type?: 'INFO' | 'SUCCESS' | 'WARNING' | 'ERROR';
  link: string;
  metadata?: Record<string, unknown>;
}

async function send(userIds: string[], notice: Notice): Promise<void> {
  const { notificationService } = await import('../services/notification.service');
  for (const userId of new Set(userIds)) {
    await notificationService
      .send({
        userId,
        title: notice.title,
        message: notice.message,
        type: notice.type ?? 'INFO',
        category: COMMUNITY_NOTICES,
        link: notice.link,
        metadata: notice.metadata,
        channels: ['in_app'],
      })
      .catch((err: unknown) =>
        logger.warn('Community feed: a notice was not sent', {
          err: err instanceof Error ? err.message : err,
        })
      );
  }
}

/** Tell everyone who can act on something. Never throws. */
export async function tellStaffWith(key: CommunityKey, notice: Notice): Promise<void> {
  try {
    await send(
      (await staffWith(key)).map((p) => p.id),
      notice
    );
  } catch (err) {
    logger.warn('Community feed: staff were not told', {
      err: err instanceof Error ? err.message : err,
    });
  }
}

/**
 * Tell the person who started something how it went. If they've left, the
 * people who can act on it are told instead. Never throws.
 */
export async function tellPerson(
  userId: string | null,
  otherwise: CommunityKey,
  notice: Notice
): Promise<void> {
  const person = await staffMember(userId);
  if (!person) return tellStaffWith(otherwise, notice);
  await send([person.id], notice).catch(() => {});
}
