import { redis } from '../config/redis';
import logger from '../config/logger';

/**
 * Who else is looking at this thread, right now.
 *
 * Two operators could open the same conversation and each type a reply with no
 * sign of the other, so the customer received the same answer twice in different
 * words — or, worse, two different answers. Nothing in the product said a
 * colleague was already there, and nothing said who the thread belonged to.
 *
 * Redis with a TTL, deliberately NOT a Prisma column: a pod that dies never runs
 * the leave path, and a database row would then record a viewer who left hours
 * ago as permanently present. A key that expires on its own cannot lie for
 * longer than the TTL.
 */

/**
 * One hash per thread: field = the viewer's user id, value = expiry epoch ms.
 * (The WhatsApp Cloud Module keys by operator label; Hire Adda has real users,
 * and the API resolves these ids to names before showing them.)
 */
const key = (conversationId: string) => `wa:viewing:${conversationId}`;

/**
 * How long a heartbeat vouches for a viewer.
 *
 * The client refreshes well inside this. The window matters because a closed
 * laptop, a crashed tab or a killed pod never announces its departure — the TTL
 * is the only thing that stops a dead session being reported as a live colleague
 * forever, and "Ravi is also viewing" that is not true is worse than nothing.
 */
const VIEWER_TTL_MS = 45_000;

/** Record (or refresh) this user as viewing the thread. */
export async function markViewing(conversationId: string, userId: string): Promise<void> {
  try {
    const k = key(conversationId);
    await redis.hset(k, userId, String(Date.now() + VIEWER_TTL_MS));
    // Refreshed on every heartbeat so an abandoned thread's hash disappears
    // entirely rather than lingering as an empty key.
    await redis.pexpire(k, VIEWER_TTL_MS);
  } catch (e) {
    logger.debug(`WhatsApp presence: markViewing failed: ${(e as Error).message}`);
  }
}

/** Drop this user from the thread — a close, a switch, or a disconnect. */
export async function clearViewing(conversationId: string, userId: string): Promise<void> {
  try {
    await redis.hdel(key(conversationId), userId);
  } catch (e) {
    logger.debug(`WhatsApp presence: clearViewing failed: ${(e as Error).message}`);
  }
}

/**
 * Everyone currently viewing (user ids, sorted for a stable render; the API
 * resolves them to names).
 *
 * Expired fields are dropped from the answer AND deleted, so a thread nobody
 * returns to cleans itself up instead of accumulating dead labels until the
 * key's own TTL catches up.
 *
 * Returns `[]` on any Redis failure rather than throwing: presence is an
 * enhancement, and an inbox that will not load because a cache is down is a far
 * worse outcome than an inbox that does not mention a colleague.
 */
export async function listViewers(conversationId: string): Promise<string[]> {
  try {
    const k = key(conversationId);
    const raw = (await redis.hgetall(k)) as Record<string, string>;
    const now = Date.now();
    const live: string[] = [];
    const stale: string[] = [];
    for (const [viewer, expiry] of Object.entries(raw ?? {})) {
      if (Number(expiry) > now) live.push(viewer);
      else stale.push(viewer);
    }
    if (stale.length) await redis.hdel(k, ...stale).catch(() => {});
    return live.sort();
  } catch (e) {
    logger.debug(`WhatsApp presence: listViewers failed: ${(e as Error).message}`);
    return [];
  }
}

/**
 * Who is typing a reply in the thread right now, so a colleague viewing it sees
 * "Asha is replying" before both answer the customer. A hash like the
 * viewers', with a short life: typing refreshes it every few seconds, and an
 * entry nobody refreshes is gone within TYPING_TTL_MS.
 */
const typingKey = (conversationId: string) => `wa:typing:${conversationId}`;
const TYPING_TTL_MS = 8_000;

export async function markTyping(conversationId: string, who: string): Promise<void> {
  try {
    const k = typingKey(conversationId);
    await redis.hset(k, who, String(Date.now() + TYPING_TTL_MS));
    await redis.pexpire(k, TYPING_TTL_MS * 2);
  } catch (e) {
    logger.debug(`WhatsApp presence: markTyping failed: ${(e as Error).message}`);
  }
}

/** Everyone typing a reply in the thread now (sorted). Empty on any Redis failure. */
export async function listTyping(conversationId: string): Promise<string[]> {
  try {
    const raw = (await redis.hgetall(typingKey(conversationId))) as Record<string, string>;
    const now = Date.now();
    return Object.entries(raw ?? {})
      .filter(([, expiry]) => Number(expiry) > now)
      .map(([who]) => who)
      .sort();
  } catch {
    return [];
  }
}
