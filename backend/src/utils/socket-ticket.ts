import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';

/**
 * Socket.IO handshake tickets (13 Nov 2026, from the WhatsApp Cloud Module).
 *
 * A socket needs a credential in `handshake.auth`, and the access token lives in
 * an httpOnly cookie precisely so page JavaScript can't hold it. The BFF's
 * `/api/auth/socket-token` used to read that cookie and hand its exact value to
 * the page, so any script on it could take the full API bearer token. Now the
 * BFF trades the cookie for one of these: it opens a socket and nothing else,
 * and it lasts two minutes (use-socket fetches a fresh one when a reconnect
 * needs it).
 *
 * Signed with its own key, derived from JWT_SECRET, so no API route's token
 * check (`protect` verifies with JWT_SECRET itself) can ever accept a ticket.
 * It carries the session, so a revoked session still can't open a socket.
 */

export const SOCKET_TICKET_TTL_SECONDS = 120;

const AUDIENCE = 'hireadda:socket';

function ticketKey(): Buffer {
  return crypto.createHmac('sha256', env.JWT_SECRET).update('socket-ticket:v1').digest();
}

export interface SocketTicket {
  userId: string;
  sessionId: string | null;
}

/** A ticket for this user and session. */
export function issueSocketTicket(claims: { userId: string; sessionId?: string | null }): {
  ticket: string;
  expiresInSeconds: number;
} {
  const ticket = jwt.sign(
    {
      typ: 'socket',
      userId: claims.userId,
      ...(claims.sessionId ? { sessionId: claims.sessionId } : {}),
    },
    ticketKey(),
    { algorithm: 'HS256', expiresIn: SOCKET_TICKET_TTL_SECONDS, audience: AUDIENCE }
  );
  return { ticket, expiresInSeconds: SOCKET_TICKET_TTL_SECONDS };
}

/** Whom a still-valid ticket is for; null for anything else (an access token included). */
export function verifySocketTicket(token: string): SocketTicket | null {
  try {
    const decoded = jwt.verify(token, ticketKey(), {
      algorithms: ['HS256'],
      audience: AUDIENCE,
    }) as jwt.JwtPayload;
    if (decoded.typ !== 'socket' || typeof decoded.userId !== 'string') return null;
    return {
      userId: decoded.userId,
      sessionId: typeof decoded.sessionId === 'string' ? decoded.sessionId : null,
    };
  } catch {
    return null;
  }
}
