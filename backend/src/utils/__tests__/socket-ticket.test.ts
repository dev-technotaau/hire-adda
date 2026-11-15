import jwt from 'jsonwebtoken';
import { env } from '../../config/env';
import { issueSocketTicket, SOCKET_TICKET_TTL_SECONDS, verifySocketTicket } from '../socket-ticket';

describe('socket tickets', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('carries the user and the session', () => {
    const { ticket, expiresInSeconds } = issueSocketTicket({ userId: 'user-1', sessionId: 's-1' });
    expect(expiresInSeconds).toBe(SOCKET_TICKET_TTL_SECONDS);
    expect(verifySocketTicket(ticket)).toEqual({ userId: 'user-1', sessionId: 's-1' });
  });

  it('carries no session when the sign-in had none', () => {
    const { ticket } = issueSocketTicket({ userId: 'user-1' });
    expect(verifySocketTicket(ticket)).toEqual({ userId: 'user-1', sessionId: null });
  });

  it('is no access token: the key the API checks refuses it', () => {
    const { ticket } = issueSocketTicket({ userId: 'user-1', sessionId: 's-1' });
    expect(() => jwt.verify(ticket, env.JWT_SECRET)).toThrow();
  });

  it('refuses an access token', () => {
    const access = jwt.sign({ userId: 'user-1', sessionId: 's-1' }, env.JWT_SECRET, {
      expiresIn: 60,
    });
    expect(verifySocketTicket(access)).toBeNull();
  });

  it('expires after two minutes', () => {
    jest.useFakeTimers({ now: new Date('2026-11-13T10:00:00Z') });
    const { ticket } = issueSocketTicket({ userId: 'user-1' });
    jest.setSystemTime(new Date('2026-11-13T10:01:50Z'));
    expect(verifySocketTicket(ticket)).not.toBeNull();
    jest.setSystemTime(new Date('2026-11-13T10:02:01Z'));
    expect(verifySocketTicket(ticket)).toBeNull();
  });

  it('refuses anything else', () => {
    expect(verifySocketTicket('')).toBeNull();
    expect(verifySocketTicket('not.a.token')).toBeNull();
  });
});
