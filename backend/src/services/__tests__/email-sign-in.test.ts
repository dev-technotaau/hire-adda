/**
 * The staff mailbox must never get the cluster banned by the mail server
 * (21 Dec 2026). Everything in the cluster reaches the mail server from one
 * address, and fail2ban bans it after 6 failed sign-ins in a week: app email,
 * the support inbox, webmail and the alerts then all stop.
 *
 *  - A sign-in names the staff member (IMAP ID x-originating-ip), so their
 *    mistakes count against their own address.
 *  - The connection test stops after the IMAP sign-in is refused: no SMTP try.
 *  - A refused password is never tried again until the account is saved,
 *    neither by the pool nor by the live-update connection.
 */
import type { Request, Response } from 'express';

jest.mock('imapflow', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { EventEmitter } = require('events');
  const made: unknown[] = [];
  const script: Array<() => Promise<void>> = [];
  class ImapFlow extends EventEmitter {
    options: Record<string, unknown>;
    usable = false;
    constructor(options: Record<string, unknown>) {
      super();
      this.options = options;
      made.push(this);
    }
    async connect(): Promise<void> {
      const step = script.shift() ?? (async () => undefined);
      try {
        await step();
        this.usable = true;
      } catch (err) {
        // imapflow closes the socket before the failed connect() rejects
        this.emit('close');
        throw err;
      }
    }
    async logout(): Promise<void> {
      this.usable = false;
    }
    async mailboxOpen(): Promise<void> {}
  }
  return { ImapFlow, made, script };
});

const verify = jest.fn();
const createTransport = jest.fn(() => ({ verify, close: jest.fn() }));
jest.mock('nodemailer', () => ({
  __esModule: true,
  default: { createTransport: (...a: unknown[]) => createTransport(...(a as [])) },
}));
jest.mock('../../config/prisma', () => ({
  prisma: { emailAccount: { updateMany: jest.fn(() => Promise.resolve()) } },
}));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { auditContext } from '../../audit/context';
import { testConnectivity } from '../email-account.service';
import { closeAllImap, evictImap, withImap } from '../email-imap-pool';
import { closeAllWatchers, watchMailbox } from '../email-idle.service';
import {
  clearSignInRefusal,
  isSignInRefused,
  originatingClientInfo,
  signInRefused,
} from '../email-sign-in';

interface FakeImap {
  options: Record<string, unknown>;
  emit(event: string): void;
}
const imap = jest.requireMock('imapflow') as {
  made: FakeImap[];
  script: Array<() => Promise<void>>;
};

/** imapflow's error for "NO [AUTHENTICATIONFAILED] Authentication failed." */
function refusal(code = 'AUTHENTICATIONFAILED'): Error {
  return Object.assign(new Error('Authentication failed'), {
    authenticationFailed: true,
    serverResponseCode: code,
  });
}
const ok = () => async () => undefined;
const refused = () => async () => {
  throw refusal();
};

/** Run `fn` as a staff request from `ip`. */
function asRequest<T>(ip: string, fn: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    auditContext()(
      {
        originalUrl: '/api/v1/super-admin/email/mail/accounts/test',
        id: 'req-1',
        ip,
      } as unknown as Request,
      { once: jest.fn() } as unknown as Response,
      () => {
        fn().then(resolve).catch(reject);
      }
    );
  });
}

const FORM = {
  name: 'Team',
  email: 'team@example.test',
  imapHost: 'mail.example.test',
  imapUser: 'team@example.test',
  imapPass: 'wrong',
  smtpHost: 'mail.example.test',
  smtpUser: 'team@example.test',
  smtpPass: 'wrong',
};

const creds = (id: string) => ({
  id,
  host: 'mail.example.test',
  port: 993,
  secure: true,
  user: 'team@example.test',
  pass: 'secret',
});

beforeEach(() => {
  imap.made.length = 0;
  imap.script.length = 0;
  createTransport.mockClear();
  verify.mockReset();
  verify.mockResolvedValue(true);
});

afterEach(async () => {
  jest.useRealTimers();
  await closeAllWatchers();
  await closeAllImap();
});

describe('what counts as a refused sign-in', () => {
  it('a wrong user name or password', () => {
    expect(isSignInRefused(refusal())).toBe(true);
    expect(isSignInRefused(Object.assign(new Error('x'), { authenticationFailed: true }))).toBe(
      true
    );
  });

  it('never a busy server, a network fault or a timeout', () => {
    expect(isSignInRefused(refusal('UNAVAILABLE'))).toBe(false);
    expect(isSignInRefused(new Error('Failed to establish connection in required time'))).toBe(
      false
    );
    expect(isSignInRefused(Object.assign(new Error('x'), { code: 'ECONNREFUSED' }))).toBe(false);
    expect(isSignInRefused(null)).toBe(false);
    expect(isSignInRefused('Authentication failed')).toBe(false);
  });
});

describe('who is signing in', () => {
  it("names the staff member's address within a request", async () => {
    await expect(
      asRequest('::ffff:203.0.113.9', async () => originatingClientInfo())
    ).resolves.toEqual({ 'x-originating-ip': '203.0.113.9' });
    await expect(asRequest('2001:db8::7', async () => originatingClientInfo())).resolves.toEqual({
      'x-originating-ip': '2001:db8::7',
    });
  });

  it('names no one outside a request, or when the address is not one', async () => {
    expect(originatingClientInfo()).toBeUndefined();
    await expect(
      asRequest('unknown', async () => originatingClientInfo())
    ).resolves.toBeUndefined();
  });

  it('never names a private address: above all, never the cluster itself', async () => {
    for (const ip of [
      '172.16.1.1',
      '::ffff:172.16.1.1',
      '10.42.0.1',
      '192.168.1.5',
      '127.0.0.1',
      '::1',
      'fd00::5',
      'fe80::1',
      '100.64.3.4',
    ]) {
      await expect(asRequest(ip, async () => originatingClientInfo())).resolves.toBeUndefined();
    }
  });
});

describe('the connection test', () => {
  it('stops after the IMAP sign-in is refused: no SMTP sign-in', async () => {
    imap.script.push(refused());
    const result = await asRequest('203.0.113.9', () => testConnectivity('u1', FORM));

    expect(result.imap.ok).toBe(false);
    expect(result.smtp).toEqual({
      ok: false,
      error: 'Not tried: the mail server refused the IMAP sign-in. Fix that first.',
    });
    expect(createTransport).not.toHaveBeenCalled();
    expect(imap.made[0].options.clientInfo).toEqual({ 'x-originating-ip': '203.0.113.9' });
  });

  it('still checks SMTP when IMAP signed in, or failed for another reason', async () => {
    imap.script.push(ok());
    const good = await asRequest('203.0.113.9', () => testConnectivity('u1', FORM));
    expect(good).toEqual({ imap: { ok: true }, smtp: { ok: true } });

    imap.script.push(async () => {
      throw new Error('Failed to establish connection in required time');
    });
    const down = await asRequest('203.0.113.9', () => testConnectivity('u1', FORM));
    expect(down.imap.ok).toBe(false);
    expect(down.smtp.ok).toBe(true);
    expect(createTransport).toHaveBeenCalledTimes(2);
  });
});

describe('the mailbox connection pool', () => {
  it('never tries a refused password again until the account is saved', async () => {
    imap.script.push(refused());
    const fn = jest.fn(async () => 'listed');

    await expect(
      asRequest('203.0.113.9', () => withImap(creds('acc-1'), fn))
    ).rejects.toMatchObject({ statusCode: 409, code: 'EMAIL_ACCOUNT_SIGN_IN_REFUSED' });
    expect(imap.made).toHaveLength(1);
    expect(imap.made[0].options.clientInfo).toEqual({ 'x-originating-ip': '203.0.113.9' });

    // The next page load does not sign in at all
    await expect(
      asRequest('203.0.113.9', () => withImap(creds('acc-1'), fn))
    ).rejects.toMatchObject({ code: 'EMAIL_ACCOUNT_SIGN_IN_REFUSED' });
    expect(imap.made).toHaveLength(1);
    expect(fn).not.toHaveBeenCalled();

    // Saving the account (updateAccount → evictImap) allows one new try
    evictImap('acc-1');
    imap.script.push(ok());
    await expect(asRequest('203.0.113.9', () => withImap(creds('acc-1'), fn))).resolves.toBe(
      'listed'
    );
    expect(imap.made).toHaveLength(2);
  });

  it('keeps retrying faults that are not a refusal', async () => {
    imap.script.push(async () => {
      throw new Error('Connection timed out');
    });
    await expect(withImap(creds('acc-2'), async () => 1)).rejects.toThrow('Connection timed out');
    expect(signInRefused('acc-2')).toBe(false);

    imap.script.push(ok());
    await expect(withImap(creds('acc-2'), async () => 2)).resolves.toBe(2);
  });
});

describe('the live-update connection', () => {
  it('stops reconnecting once the mail server refuses the password', async () => {
    jest.useFakeTimers();
    clearSignInRefusal('acc-3');
    imap.script.push(ok());
    const unwatch = await watchMailbox(creds('acc-3'), 'INBOX', jest.fn());
    expect(imap.made).toHaveLength(1);

    // The connection drops; meanwhile the password was changed on the mail server
    imap.script.push(refused());
    imap.made[0].emit('close');
    await jest.advanceTimersByTimeAsync(5_000);
    expect(imap.made).toHaveLength(2);
    expect(signInRefused('acc-3')).toBe(true);

    // No more sign-ins, however long the page stays open
    await jest.advanceTimersByTimeAsync(10 * 60_000);
    expect(imap.made).toHaveLength(2);
    unwatch();
  });

  it('does not start for an account whose password was refused', async () => {
    imap.script.push(refused());
    await expect(withImap(creds('acc-4'), async () => 1)).rejects.toMatchObject({
      code: 'EMAIL_ACCOUNT_SIGN_IN_REFUSED',
    });
    const unwatch = await watchMailbox(creds('acc-4'), 'INBOX', jest.fn());
    expect(imap.made).toHaveLength(1);
    unwatch();
  });
});
