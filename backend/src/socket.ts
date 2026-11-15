import type { Server as HttpServer } from 'http';
import type { Socket } from 'socket.io';
import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import { verifySocketTicket } from './utils/socket-ticket';
import { env } from './config/env';
import logger from './config/logger';
import { redis } from './config/redis';
import { createAdapter } from '@socket.io/redis-adapter';
import { markUserOnline, markUserOffline } from './utils/online-users';
import { getAccountRow, resolveImapCreds } from './services/email-account.service';
import { watchMailbox } from './services/email-idle.service';
import { prisma } from './config/prisma';
import { sessionService } from './services/session.service';
import { permissionService } from './services/permission.service';
import {
  markViewing,
  clearViewing,
  listViewers,
  markTyping,
  listTyping,
} from './utils/whatsapp-presence';

/** How long a staff name is reused for the viewers list (it is sent on every refresh). */
const VIEWER_NAME_TTL_MS = 5 * 60_000;
const viewerNameCache = new Map<string, { name: string; at: number }>();

/**
 * The viewers of a WhatsApp thread as people: presence is kept by user id
 * (utils/whatsapp-presence.ts) and the inbox shows names.
 */
async function viewerNames(ids: string[]): Promise<Array<{ id: string; name: string }>> {
  const now = Date.now();
  const missing = ids.filter((id) => {
    const hit = viewerNameCache.get(id);
    return !hit || now - hit.at > VIEWER_NAME_TTL_MS;
  });
  if (missing.length) {
    const users = await prisma.user
      .findMany({
        where: { id: { in: missing } },
        select: { id: true, firstName: true, lastName: true, email: true },
      })
      .catch(() => []);
    for (const u of users) {
      const name = [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || u.email;
      viewerNameCache.set(u.id, { name, at: now });
    }
  }
  return ids.map((id) => ({ id, name: viewerNameCache.get(id)?.name ?? 'A colleague' }));
}

let io: Server;

export const initSocket = (httpServer: HttpServer) => {
  io = new Server(httpServer, {
    cors: {
      origin: env.FRONTEND_URL || '*',
      methods: ['GET', 'POST'],
    },
  });

  // Multi-replica fan-out: route Socket.IO events through Redis pub/sub so an
  // event emitted on one backend pod (e.g. a wa:message from the inbound worker)
  // reaches clients connected to a different pod. The deployment runs 2+ replicas;
  // best-effort — falls back to in-process delivery if Redis can't be duplicated.
  try {
    const pubClient = redis.duplicate();
    const subClient = redis.duplicate();
    io.adapter(createAdapter(pubClient, subClient));
    logger.info('Socket.IO Redis adapter enabled (multi-replica fan-out)');
  } catch (e) {
    logger.warn(`Socket.IO Redis adapter not enabled: ${(e as Error).message}`);
  }

  // JWT Authentication middleware
  io.use(async (socket, next) => {
    // From the handshake payload only: a ?token= in the URL lands in access logs.
    const token = socket.handshake.auth?.token;
    if (!token || typeof token !== 'string') {
      return next(new Error('Authentication required'));
    }

    // A socket ticket (utils/socket-ticket.ts), what the BFF hands the page.
    // An access token still opens one too, for pages loaded before the ticket
    // existed (the frontend and backend roll out separately); nothing exposes
    // the access token to page JavaScript any more.
    let decoded: { userId: string; sessionId?: string };
    const ticket = verifySocketTicket(token);
    if (ticket) {
      decoded = {
        userId: ticket.userId,
        ...(ticket.sessionId ? { sessionId: ticket.sessionId } : {}),
      };
    } else {
      try {
        decoded = jwt.verify(token, env.JWT_SECRET) as typeof decoded;
      } catch {
        return next(new Error('Invalid or expired token'));
      }
    }

    // The same checks as `protect`: a token that's still unexpired doesn't
    // open a live connection for a revoked session or a deleted, suspended or
    // deactivated account. The role is read now, not taken from the token, so
    // a removed admin can't rejoin the admin rooms.
    try {
      if (decoded.sessionId && !(await sessionService.isSessionActive(decoded.sessionId))) {
        return next(new Error('Session has been revoked'));
      }
      const user = await prisma.user.findUnique({
        where: { id: decoded.userId },
        select: { role: true, isActive: true, isSuspended: true },
      });
      if (!user || !user.isActive || user.isSuspended) {
        return next(new Error('Account is not active'));
      }
      (socket as any).userId = decoded.userId;
      (socket as any).userRole = user.role;
      (socket as any).sessionId = decoded.sessionId || null;
      next();
    } catch {
      next(new Error('Authentication failed'));
    }
  });

  io.on('connection', (socket: Socket) => {
    const userId = (socket as any).userId;
    logger.info(`Client connected: ${socket.id} (user: ${userId})`);

    // Auto-join user-specific room
    if (userId) {
      socket.join(`user:${userId}`);
      markUserOnline(userId).catch(() => {});
    }
    // Per-session room, so revoking one session can reach just that browser.
    const sessionId = (socket as any).sessionId as string | null;
    if (sessionId) socket.join(`session:${sessionId}`);

    const userRole = (socket as any).userRole;
    const isStaff = userRole === 'SUPER_ADMIN' || userRole === 'ADMIN';
    if (isStaff) {
      // Email replies inbox — opening a thread joins a per-thread room for live
      // message/status updates.
      socket.join('email:inbox');
    }

    // ── WhatsApp inbox ──
    // The inbox room and the per-conversation rooms carry message content, so
    // they are for admins who may read the inbox (`whatsapp.inbox.view`, what
    // the REST inbox needs), not every admin — and never anyone else: a
    // conversation's room was joinable by any signed-in user who sent its id.
    const waAccess: Promise<boolean> = isStaff
      ? permissionService.can(userId, userRole, 'whatsapp.inbox.view').catch(() => false)
      : Promise.resolve(false);
    void (async () => {
      try {
        if ((await waAccess) && socket.connected) await socket.join('wa:inbox');
      } catch {
        // A live-update convenience: the inbox still loads over REST
      }
    })();

    /**
     * Which thread this connection has open, so a disconnect can clean up: a
     * closed laptop never sends `wa:close`, and the viewer would otherwise be
     * reported until the presence TTL lapsed. (Who else is viewing a thread is
     * from the WhatsApp Cloud Module: two agents answering one customer at once
     * sent them the same answer twice, or two different ones.)
     */
    let viewing: string | null = null;

    /** Mark or clear this viewer on a thread, then tell everyone in its room. */
    const updatePresence = async (conversationId: string, present: boolean): Promise<void> => {
      try {
        if (present) await markViewing(conversationId, userId);
        else await clearViewing(conversationId, userId);
        const viewers = await viewerNames(await listViewers(conversationId));
        const replying = await viewerNames(await listTyping(conversationId));
        io?.to(`wa:conv:${conversationId}`).emit('wa:viewers', {
          conversationId,
          viewers,
          replying,
        });
      } catch {
        // Presence is a courtesy: a Redis hiccup must not reach the socket
      }
    };

    socket.on('wa:open', (conversationId: string) => {
      if (typeof conversationId !== 'string' || !conversationId) return;
      void (async () => {
        try {
          if (!(await waAccess) || socket.disconnected) return;
          await socket.join(`wa:conv:${conversationId}`);
          viewing = conversationId;
          await updatePresence(conversationId, true);
        } catch (e) {
          logger.debug(`wa:open not joined: ${(e as Error).message}`);
        }
      })();
    });
    // Refreshes the presence entry without re-joining: it expires on its own so
    // a dead session cannot be reported as a live colleague, and a tab that is
    // still open says so periodically.
    socket.on('wa:viewing', (conversationId: string) => {
      if (typeof conversationId !== 'string' || !conversationId) return;
      if (conversationId !== viewing) return;
      void updatePresence(conversationId, true);
    });
    // Typing a reply in the thread this connection has open (refreshed while typing)
    socket.on('wa:typing', (conversationId: string) => {
      if (typeof conversationId !== 'string' || !conversationId) return;
      if (conversationId !== viewing) return;
      void markTyping(conversationId, userId).then(() => updatePresence(conversationId, true));
    });
    socket.on('wa:close', (conversationId: string) => {
      if (typeof conversationId !== 'string' || !conversationId) return;
      void socket.leave(`wa:conv:${conversationId}`);
      if (viewing !== conversationId) return;
      viewing = null;
      void updatePresence(conversationId, false);
    });
    socket.on('email:open', (threadId: string) => {
      if (typeof threadId === 'string' && threadId) socket.join(`email:thread:${threadId}`);
    });
    socket.on('email:close', (threadId: string) => {
      if (typeof threadId === 'string' && threadId) socket.leave(`email:thread:${threadId}`);
    });

    // ── Admin soft locks / presence ──
    // An admin opening a shared record joins that record's room so lock and
    // presence changes arrive without polling. Joining a room only receives
    // lock STATE (who is here) — never the record itself — so this needs no
    // permission check beyond "is an admin"; the record's own endpoint still
    // decides whether they can read it.
    if (userRole === 'SUPER_ADMIN' || userRole === 'ADMIN') {
      socket.on('lock:watch', (payload: { resourceType?: string; resourceId?: string }) => {
        const { resourceType, resourceId } = payload ?? {};
        if (typeof resourceType !== 'string' || typeof resourceId !== 'string') return;
        if (!resourceType || !resourceId) return;
        socket.join(`lock:${resourceType}:${resourceId}`);
      });
      socket.on('lock:unwatch', (payload: { resourceType?: string; resourceId?: string }) => {
        const { resourceType, resourceId } = payload ?? {};
        if (typeof resourceType !== 'string' || typeof resourceId !== 'string') return;
        if (!resourceType || !resourceId) return;
        socket.leave(`lock:${resourceType}:${resourceId}`);
      });
    }

    // ── One-on-one webmail: live IMAP IDLE push ──
    // Subscribe to real-time updates for a personal mailbox folder. Ownership is
    // enforced (getAccountRow throws unless the account belongs to this user);
    // the pooled idle watcher relays new-mail/expunge/flag changes to this socket.
    const mailboxUnsubs = new Map<string, () => void>();
    socket.on('mailbox:subscribe', async (payload: { accountId?: string; folder?: string }) => {
      const accountId = payload?.accountId;
      const folder = payload?.folder;
      if (typeof accountId !== 'string' || typeof folder !== 'string' || !accountId || !folder) {
        return;
      }
      if (userRole !== 'SUPER_ADMIN') return;
      const key = `${accountId}::${folder}`;
      if (mailboxUnsubs.has(key)) return;
      mailboxUnsubs.set(key, () => {}); // reserve synchronously against concurrent subscribes
      try {
        const account = await getAccountRow(userId, accountId);
        const unwatch = await watchMailbox(resolveImapCreds(account), folder, (update) => {
          socket.emit('mailbox:update', { accountId, ...update });
        });
        // Unsubscribed/disconnected during connect → the reservation was removed.
        if (!mailboxUnsubs.has(key) || socket.disconnected) {
          unwatch();
          mailboxUnsubs.delete(key);
          return;
        }
        mailboxUnsubs.set(key, unwatch);
      } catch {
        // not owned / connect failed — drop the reservation; UI keeps its poll fallback
        mailboxUnsubs.delete(key);
      }
    });
    socket.on('mailbox:unsubscribe', (payload: { accountId?: string; folder?: string }) => {
      const key = `${payload?.accountId}::${payload?.folder}`;
      const unwatch = mailboxUnsubs.get(key);
      if (unwatch) {
        unwatch();
        mailboxUnsubs.delete(key);
      }
    });

    socket.on('disconnect', () => {
      logger.info(`Client disconnected: ${socket.id}`);
      for (const unwatch of mailboxUnsubs.values()) unwatch();
      mailboxUnsubs.clear();
      // Announce the departure now rather than leaving colleagues to wait out
      // the TTL looking at a warning about somebody who has gone.
      if (viewing) {
        const left = viewing;
        viewing = null;
        void updatePresence(left, false);
      }
      if (userId) {
        markUserOffline(userId).catch(() => {});
      }
      // Their last console closed: they take no new chats until they say so
      // (a minute's grace, so a reload or a dropped connection does not count)
      if (userId) {
        const who = userId;
        setTimeout(() => {
          void (async () => {
            try {
              const still = await io?.in(`user:${who}`).fetchSockets();
              if (!still || still.length === 0) {
                const { markAgentOffline } = await import('./services/whatsapp-routing.service');
                await markAgentOffline(who);
              }
            } catch {
              // A convenience: an agent can always set their own status
            }
          })();
        }, 60_000);
      }
    });

    // Keep backward compat for manual room joining
    socket.on('join_user', (requestedUserId: string) => {
      if (requestedUserId === userId) {
        socket.join(`user:${requestedUserId}`);
      }
    });
  });

  return io;
};

export const getIO = () => {
  if (!io) {
    throw new Error('Socket.io not initialized!');
  }
  return io;
};

/**
 * Disconnect every client and release the server's grip on the HTTP listener.
 * Called during graceful shutdown: Socket.IO holds upgraded connections open
 * for good, so without it `server.close()` never finishes while a tab is open.
 */
export const closeSocket = async (): Promise<void> => {
  if (!io) return;
  await new Promise<void>((resolve) => {
    void io.close(() => resolve());
    // Socket.IO's close callback waits on the underlying engine; don't let a
    // wedged client turn shutdown into a hang.
    setTimeout(resolve, 5000).unref();
  });
  logger.info('Socket.IO closed');
};
