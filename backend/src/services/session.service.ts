import { Role } from '@prisma/client';
import { prisma } from '../config/prisma';
import redis from '../config/redis';
import logger from '../config/logger';
import {
  getAdminSessionMaxAge,
  getAdminSessionTimeout,
  getMaxSessionsPerUser,
  getSessionMaxAge,
  getSessionTimeout,
} from '../config/env';
import { AppError } from '../middleware/error';
import { publishEvent } from '../kafka/producer';
import { KafkaTopics } from '../kafka/topics';
import { revokeAllUserTokens } from './token.service';

/** Why a session ended, as sent to the browser (`auth:session-ended`). */
export type SessionEndReason =
  | 'revoked'
  | 'expired'
  | 'idle'
  | 'account_suspended'
  | 'account_deactivated'
  | 'account_deleted'
  | 'role_changed'
  // A verified company claim took the account over (company-claim.service).
  | 'account_claimed';

const SESSION_CACHE_TTL = 60; // 1 minute
const FULL_SESSION_TTL = 86400; // 24 hours
const sessionCacheKey = (id: string) => `session:active:${id}`;
const fullSessionKey = (id: string) => `session:full:${id}`;
const tokenCacheKey = (hashedToken: string) => `token:valid:${hashedToken}`;

/**
 * Cached for an ended session in place of its data, so a lookup that read the
 * row just before it ended can't re-cache it as active (lookups only fill an
 * empty key).
 */
const ENDED_SESSION = JSON.stringify({ isActive: false });

const HOUR_MS = 3_600_000;
const ADMIN_ROLES: Role[] = [Role.ADMIN, Role.SUPER_ADMIN];
const EXPIRY_BATCH = 500;

/**
 * How long a session may last: in all, and unused (NIST SP 800-63B-4).
 * Admin accounts sign in with two-factor, so they get the AAL2 limits.
 */
export function sessionLimits(role: string): { maxAgeMs: number; idleMs: number } {
  return (ADMIN_ROLES as string[]).includes(role)
    ? { maxAgeMs: getAdminSessionMaxAge() * HOUR_MS, idleMs: getAdminSessionTimeout() * 60_000 }
    : { maxAgeMs: getSessionMaxAge() * HOUR_MS, idleMs: getSessionTimeout() * HOUR_MS };
}

/** Why a session can't be used any more (past its total limit, or unused too long), or null. */
export function sessionLapse(
  session: { createdAt: Date; lastSeenAt: Date },
  role: string,
  now = Date.now()
): 'expired' | 'idle' | null {
  const { maxAgeMs, idleMs } = sessionLimits(role);
  if (now - session.createdAt.getTime() > maxAgeMs) return 'expired';
  if (now - session.lastSeenAt.getTime() > idleMs) return 'idle';
  return null;
}

interface CachedSessionData {
  userId: string;
  userAgent?: string;
  ipAddress?: string;
  isActive: boolean;
  createdAt: string;
  lastSeenAt: string;
}

class SessionService {
  async createSession(userId: string, userAgent?: string, ipAddress?: string) {
    const session = await prisma.session.create({
      data: { userId, userAgent, ipAddress },
    });

    // Cache full session in Redis (fire-and-forget)
    const sessionData: CachedSessionData = {
      userId,
      userAgent,
      ipAddress,
      isActive: true,
      createdAt: session.createdAt.toISOString(),
      lastSeenAt: session.lastSeenAt.toISOString(),
    };
    redis
      .set(fullSessionKey(session.id), JSON.stringify(sessionData), 'EX', FULL_SESSION_TTL)
      .catch(() => {});

    await this.enforceSessionCap(userId, session.id).catch((err) =>
      logger.warn('Could not apply the session cap', {
        userId,
        err: err instanceof Error ? err.message : err,
      })
    );

    return session;
  }

  /**
   * The sessions that can still be used, most recently used first: active,
   * within their limits, and holding a usable refresh token (one without, such
   * as a session signed out before sign-out ended sessions, can't come back).
   */
  async listActiveSessions(userId: string) {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
    if (!user) return [];
    const { maxAgeMs, idleMs } = sessionLimits(user.role);
    const now = Date.now();
    return prisma.session.findMany({
      where: {
        userId,
        isActive: true,
        createdAt: { gt: new Date(now - maxAgeMs) },
        lastSeenAt: { gt: new Date(now - idleMs) },
        refreshTokens: { some: { isRevoked: false, expiresAt: { gt: new Date(now) } } },
      },
      orderBy: { lastSeenAt: 'desc' },
    });
  }

  /**
   * Check if a session is still active (Redis-cached for performance).
   * Uses full session cache first, then falls back to simple active cache, then DB.
   */
  async isSessionActive(sessionId: string): Promise<boolean> {
    // Try full session cache first (richer data, longer TTL)
    try {
      const fullCached = await redis.get(fullSessionKey(sessionId));
      if (fullCached) {
        const data = JSON.parse(fullCached) as CachedSessionData;
        return data.isActive;
      }
    } catch {
      // Redis down — fall through
    }

    // Try simple active cache
    try {
      const cached = await redis.get(sessionCacheKey(sessionId));
      if (cached === '1') return true;
      if (cached === '0') return false;
    } catch {
      // Redis down — fall through to DB
    }

    const session = await prisma.session.findUnique({
      where: { id: sessionId },
      select: {
        isActive: true,
        userId: true,
        userAgent: true,
        ipAddress: true,
        createdAt: true,
        lastSeenAt: true,
      },
    });
    const active = !!session?.isActive;

    // Cache the results (fire-and-forget). NX: never overwrite what
    // `endSessions` left if the session ended after the read above.
    redis
      .set(sessionCacheKey(sessionId), active ? '1' : '0', 'EX', SESSION_CACHE_TTL, 'NX')
      .catch(() => {});
    if (session) {
      const sessionData: CachedSessionData = {
        userId: session.userId,
        userAgent: session.userAgent || undefined,
        ipAddress: session.ipAddress || undefined,
        isActive: session.isActive,
        createdAt: session.createdAt.toISOString(),
        lastSeenAt: session.lastSeenAt.toISOString(),
      };
      redis
        .set(fullSessionKey(sessionId), JSON.stringify(sessionData), 'EX', FULL_SESSION_TTL, 'NX')
        .catch(() => {});
    }

    return active;
  }

  /**
   * Revoke a specific session by userId + sessionId.
   * Also revokes all linked refresh tokens and invalidates Redis caches.
   */
  async revokeSession(userId: string, sessionId: string) {
    const session = await prisma.session.findFirst({
      where: { id: sessionId, userId },
      select: { id: true },
    });
    if (!session) throw new AppError('Session not found', 404);

    await this.endSessions([sessionId]);

    // Publish Kafka event
    publishEvent(KafkaTopics.SESSION_REVOKED, userId, { userId, sessionId }).catch(() => {});
  }

  /**
   * Revoke a session by sessionId only (for super admin — no userId ownership check).
   */
  async revokeSessionById(sessionId: string) {
    const session = await prisma.session.findUnique({
      where: { id: sessionId },
      select: { id: true },
    });
    if (!session) throw new AppError('Session not found', 404);

    await this.endSessions([sessionId]);
  }

  async updateLastSeen(sessionId: string) {
    await prisma.session
      .update({
        where: { id: sessionId },
        data: { lastSeenAt: new Date() },
      })
      .catch(() => {}); // Non-critical, don't throw
  }

  /** Revoke every active session (but `excludeSessionId`); returns the revoked ids. */
  async revokeAllSessions(userId: string, excludeSessionId?: string): Promise<string[]> {
    const sessions = await prisma.session.findMany({
      where: {
        userId,
        isActive: true,
        ...(excludeSessionId ? { id: { not: excludeSessionId } } : {}),
      },
      select: { id: true },
    });
    const ids = sessions.map((s) => s.id);
    await this.endSessions(ids);
    return ids;
  }

  /**
   * End sessions: mark them inactive, replace their cached state and revoke
   * their refresh tokens. No ownership check — the caller decides which.
   */
  async endSessions(sessionIds: string[]): Promise<void> {
    if (sessionIds.length === 0) return;
    await prisma.session.updateMany({
      where: { id: { in: sessionIds }, isActive: true },
      data: { isActive: false },
    });

    const cache = redis.pipeline();
    for (const id of sessionIds) {
      cache.set(sessionCacheKey(id), '0', 'EX', SESSION_CACHE_TTL);
      cache.set(fullSessionKey(id), ENDED_SESSION, 'EX', FULL_SESSION_TTL);
    }
    await cache.exec().catch(() => {});

    await this.revokeLinkedTokens(sessionIds);
    // A signed-out browser must stop showing the account's notifications
    const { deviceService } = await import('./device.service');
    await deviceService.forgetPushTargetsOf(sessionIds);
  }

  /**
   * Tell the browsers on these sessions they were signed out (an open tab
   * would otherwise only notice on its next request), then drop their live
   * connections. Sockets join `user:<id>` and `session:<id>` on connect.
   * Best-effort: the revocation itself has already happened.
   */
  async announceEnded(
    target: { userId: string } | { sessionIds: string[] },
    reason: SessionEndReason
  ): Promise<void> {
    const rooms =
      'userId' in target
        ? [`user:${target.userId}`]
        : target.sessionIds.map((id) => `session:${id}`);
    if (rooms.length === 0) return;
    try {
      const { getIO } = await import('../socket');
      const io = getIO();
      io.to(rooms).emit('auth:session-ended', { reason });
      // A moment for the message to arrive before the connection closes.
      setTimeout(() => io.in(rooms).disconnectSockets(true), 1500);
    } catch (err) {
      logger.warn('Could not announce ended sessions', {
        reason,
        err: err instanceof Error ? err.message : err,
      });
    }
  }

  /**
   * Close these sessions' live connections without a message: for a normal
   * sign-out, whose own tabs are already leaving. A copy of the session
   * elsewhere loses its connection and its next request is refused.
   */
  async disconnectSessions(sessionIds: string[]): Promise<void> {
    if (sessionIds.length === 0) return;
    try {
      const { getIO } = await import('../socket');
      getIO()
        .in(sessionIds.map((id) => `session:${id}`))
        .disconnectSockets(true);
    } catch (err) {
      logger.warn('Could not close signed-out sessions', {
        err: err instanceof Error ? err.message : err,
      });
    }
  }

  /**
   * Sign a user out everywhere because their account changed (suspended,
   * deactivated, deleted, role changed): every refresh token and session is
   * revoked and their open tabs are told why.
   */
  async endAllForAccount(userId: string, reason: SessionEndReason): Promise<void> {
    await revokeAllUserTokens(userId);
    await this.revokeAllSessions(userId);
    await this.announceEnded({ userId }, reason);
  }

  /**
   * End every session past its total limit or unused too long, and sign out
   * any tab still open on one. A refresh refuses a lapsed session anyway;
   * this keeps Active Sessions accurate and closes tabs left open.
   */
  async expireLapsedSessions(): Promise<number> {
    const now = Date.now();
    const groups = [
      { role: { in: ADMIN_ROLES }, ...sessionLimits(Role.ADMIN) },
      { role: { notIn: ADMIN_ROLES }, ...sessionLimits(Role.CANDIDATE) },
    ];

    let ended = 0;
    for (const { role, maxAgeMs, idleMs } of groups) {
      const maxAgeCutoff = new Date(now - maxAgeMs);
      // Bounded so a failing update can't spin forever (200 × 500 per run).
      for (let round = 0; round < 200; round++) {
        const batch = await prisma.session.findMany({
          where: {
            isActive: true,
            user: { role },
            OR: [
              { createdAt: { lte: maxAgeCutoff } },
              { lastSeenAt: { lte: new Date(now - idleMs) } },
            ],
          },
          select: { id: true, createdAt: true },
          take: EXPIRY_BATCH,
        });
        if (batch.length === 0) break;

        await this.endSessions(batch.map((s) => s.id));
        const pastLimit = batch.filter((s) => s.createdAt <= maxAgeCutoff);
        const unused = batch.filter((s) => s.createdAt > maxAgeCutoff);
        void this.announceEnded({ sessionIds: pastLimit.map((s) => s.id) }, 'expired');
        void this.announceEnded({ sessionIds: unused.map((s) => s.id) }, 'idle');
        ended += batch.length;
        if (batch.length < EXPIRY_BATCH) break;
      }
    }
    return ended;
  }

  /**
   * Keep at most MAX_SESSIONS_PER_USER sessions: signing in again ends the
   * least recently used. (Capping refresh tokens instead left the evicted
   * sessions listed as active.)
   */
  private async enforceSessionCap(userId: string, newSessionId: string): Promise<void> {
    const others = await prisma.session.findMany({
      where: { userId, isActive: true, id: { not: newSessionId } },
      orderBy: { lastSeenAt: 'desc' },
      select: { id: true },
    });
    const evicted = others.slice(Math.max(getMaxSessionsPerUser() - 1, 0)).map((s) => s.id);
    if (evicted.length === 0) return;
    await this.endSessions(evicted);
    void this.announceEnded({ sessionIds: evicted }, 'revoked');
  }

  /**
   * Revoke all refresh tokens linked to these sessions and invalidate their Redis caches.
   */
  private async revokeLinkedTokens(sessionIds: string[]) {
    const where = { sessionId: { in: sessionIds }, isRevoked: false };
    // Get hashed tokens before revoking so we can invalidate their caches
    const tokens = await prisma.refreshToken.findMany({ where, select: { token: true } });
    if (tokens.length === 0) return;

    await prisma.refreshToken.updateMany({ where, data: { isRevoked: true } });

    // Invalidate token cache keys
    redis.del(...tokens.map((t) => tokenCacheKey(t.token))).catch(() => {});

    logger.debug(`Revoked ${tokens.length} refresh tokens for ${sessionIds.length} session(s)`);
  }
}

export const sessionService = new SessionService();
