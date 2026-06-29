import type { Server as HttpServer } from 'http';
import type { Socket } from 'socket.io';
import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import { env } from './config/env';
import logger from './config/logger';
import { redis } from './config/redis';
import { createAdapter } from '@socket.io/redis-adapter';
import { markUserOnline, markUserOffline } from './utils/online-users';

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
  io.use((socket, next) => {
    const token = socket.handshake.auth?.token || socket.handshake.query?.token;
    if (!token || typeof token !== 'string') {
      return next(new Error('Authentication required'));
    }

    try {
      const decoded = jwt.verify(token, env.JWT_SECRET) as {
        userId: string;
        email: string;
        role: string;
      };
      (socket as any).userId = decoded.userId;
      (socket as any).userRole = decoded.role;
      next();
    } catch {
      next(new Error('Invalid or expired token'));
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

    // Super-admins / admins auto-join the WhatsApp inbox room for live updates;
    // opening a thread additionally joins a per-conversation room.
    const userRole = (socket as any).userRole;
    if (userRole === 'SUPER_ADMIN' || userRole === 'ADMIN') {
      socket.join('wa:inbox');
    }
    socket.on('wa:open', (conversationId: string) => {
      if (typeof conversationId === 'string' && conversationId) {
        socket.join(`wa:conv:${conversationId}`);
      }
    });
    socket.on('wa:close', (conversationId: string) => {
      if (typeof conversationId === 'string' && conversationId) {
        socket.leave(`wa:conv:${conversationId}`);
      }
    });

    socket.on('disconnect', () => {
      logger.info(`Client disconnected: ${socket.id}`);
      if (userId) {
        markUserOffline(userId).catch(() => {});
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
