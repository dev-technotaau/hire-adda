import crypto from 'crypto';
import { env } from '../config/env';

/**
 * Signed links to one ticket
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Guests have no account, so every email about their ticket carries a link
 * that opens it: /support/ticket/TKT-000123?t=<token>. The token is an
 * HMAC over the ticket id and `accessTokenVersion`, under a key derived from
 * JWT_SECRET for this purpose only. Nothing is stored, any email can carry
 * the same link, and bumping the version on the ticket revokes every link
 * already sent. The survey page (/support/feedback) uses the same token.
 */

const KEY = crypto
  .createHmac('sha256', env.JWT_SECRET)
  .update('hire-adda:support-ticket-access:v1')
  .digest();

export function ticketAccessToken(ticketId: string, version: number): string {
  return crypto
    .createHmac('sha256', KEY)
    .update(`${ticketId}.${version}`)
    .digest('base64url')
    .slice(0, 32);
}

export function verifyTicketAccessToken(
  ticketId: string,
  version: number,
  token: string | null | undefined
): boolean {
  if (!token || typeof token !== 'string' || token.length !== 32) return false;
  const expected = Buffer.from(ticketAccessToken(ticketId, version));
  const given = Buffer.from(token);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

const frontendBase = () => env.FRONTEND_URL.replace(/\/+$/, '');

/** The guest view of a ticket (conversation, reply, rate). */
export function ticketPortalUrl(ticket: {
  id: string;
  ticketNumber: string;
  accessTokenVersion: number;
}): string {
  const t = ticketAccessToken(ticket.id, ticket.accessTokenVersion);
  return `${frontendBase()}/support/ticket/${encodeURIComponent(ticket.ticketNumber)}?t=${t}`;
}

/** The survey page, with the chosen rating preselected. */
export function ticketFeedbackUrl(
  ticket: { id: string; ticketNumber: string; accessTokenVersion: number },
  rating?: 'SATISFIED' | 'NEUTRAL' | 'NOT_SATISFIED'
): string {
  const t = ticketAccessToken(ticket.id, ticket.accessTokenVersion);
  const params = new URLSearchParams({ n: ticket.ticketNumber, t });
  if (rating) params.set('r', rating);
  return `${frontendBase()}/support/feedback?${params.toString()}`;
}

/** Where a requester reads their ticket: their help centre, or the guest view. */
export function requesterTicketUrl(ticket: {
  id: string;
  ticketNumber: string;
  accessTokenVersion: number;
  userId: string | null;
  userRole?: string | null;
}): string {
  if (ticket.userId) {
    if (ticket.userRole === 'ADMIN' || ticket.userRole === 'SUPER_ADMIN') {
      return `${frontendBase()}/admin/tickets/${ticket.id}`;
    }
    const path = ticket.userRole === 'EMPLOYER' ? 'employer' : 'candidate';
    return `${frontendBase()}/${path}/help/${ticket.id}`;
  }
  return ticketPortalUrl(ticket);
}
