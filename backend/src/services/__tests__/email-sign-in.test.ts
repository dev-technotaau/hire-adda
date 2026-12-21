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
 *    neither by the pool nor by the live-update connection, nor for sending.
 *  - On our own mail server an SMTP sign-in (which names no one) only ever uses
 *    the IMAP sign-in, and only after IMAP accepted it.
 */
import type { Request, Response } from 'express';
import type { EmailAccount } from '@prisma/client';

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
const smtpSend = jest.fn();
/** buildMime compiles with a stream transport; anything else is an SMTP sign-in. */
const createTransport = jest.fn((opts: Record<string, unknown>) =>
  opts.streamTransport
    ? {
        sendMail: async () => ({
          message: Buffer.from('raw message'),
          envelope: { from: 'team@hireadda.in', to: ['someone@example.test'] },
          messageId: '<m1@hireadda.in>',
        }),
      }
    : { verify, sendMail: smtpSend, close: jest.fn() }
);
jest.mock('nodemailer', () => ({
  __esModule: true,
  default: {
    createTransport: (...a: unknown[]) => createTransport(...(a as [Record<string, unknown>])),
  },
}));
jest.mock('../../config/prisma', () => ({
  prisma: { emailAccount: { updateMany: jest.fn(() => Promise.resolve()) } },
}));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../storage.service', () => ({
  downloadFileFromR2: jest.fn(),
  putBufferToR2: jest.fn(),
}));
jest.mock('../../utils/encryption', () => ({
  encryptField: (v: string) => `enc:${v}`,
  decryptField: (v: string) => String(v).replace(/^enc:/, ''),
  isEncryptionEnabled: () => true,
}));

import { auditContext } from '../../audit/context';
import { testConnectivity } from '../email-account.service';
import { closeAllImap, evictImap, withImap } from '../email-imap-pool';
import { closeAllWatchers, watchMailbox } from '../email-idle.service';
import { sendMessage } from '../email-mailbox.service';
import {
  assertOneServerKind,
  clearSignInRefusal,
  isOwnMailServer,
  isSignInRefused,
  isSmtpSignInRefused,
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

/** Our own server: the separately typed SMTP user and password must never be used. */
const OWN_FORM = {
  ...FORM,
  email: 'team@hireadda.in',
  imapHost: 'mail.hireadda.in',
  imapUser: 'team@hireadda.in',
  imapPass: 'right',
  smtpHost: 'mail.hireadda.in',
  smtpUser: 'typo@hireadda.in',
  smtpPass: 'typed-differently',
};

const account = (id: string, host = 'mail.hireadda.in') =>
  ({
    id,
    userId: 'u1',
    name: 'Team',
    email: 'team@hireadda.in',
    imapHost: host,
    imapPort: 993,
    imapSecure: true,
    imapUser: 'team@hireadda.in',
    imapPassEnc: 'enc:right',
    smtpHost: host,
    smtpPort: 465,
    smtpSecure: true,
    smtpUser: 'typo@hireadda.in',
    smtpPassEnc: 'enc:typed-differently',
  }) as unknown as EmailAccount;

const MESSAGE = { to: ['someone@example.test'], subject: 'Hello', text: 'Hi' } as never;

/** SMTP sign-ins made (buildMime's stream transport doesn't count). */
const smtpSignIns = () =>
  createTransport.mock.calls.filter(([opts]) => !(opts as Record<string, unknown>).streamTransport)
    .length;

/** nodemailer's error for "535 5.7.8 Error: authentication failed". */
const smtpRefusal = (responseCode = 535) =>
  Object.assign(new Error(`Invalid login: ${responseCode} authentication failed`), {
    code: 'EAUTH',
    responseCode,
  });

beforeEach(() => {
  imap.made.length = 0;
  imap.script.length = 0;
  createTransport.mockClear();
  verify.mockReset();
  verify.mockResolvedValue(true);
  smtpSend.mockReset();
  smtpSend.mockResolvedValue({});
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

describe('our own mail server', () => {
  it('is known by the names an account can give it', () => {
    for (const host of [
      'mail.hireadda.in',
      ' MAIL.HIREADDA.IN. ',
      'mailserver-external',
      'mailserver-external.hire-adda.svc.cluster.local',
    ]) {
      expect(isOwnMailServer(host)).toBe(true);
    }
    for (const host of [
      'imap.example.test',
      '',
      'mail.hireadda.in.example.test',
      'other-mail.hireadda.in',
      'mailserver-externalx',
    ]) {
      expect(isOwnMailServer(host)).toBe(false);
    }
  });

  it('an account may not use it for only one of IMAP and SMTP', async () => {
    expect(() =>
      assertOneServerKind({ imapHost: 'mail.hireadda.in', smtpHost: 'smtp.example.test' })
    ).toThrow(expect.objectContaining({ statusCode: 400, code: 'EMAIL_ACCOUNT_SERVERS_SPLIT' }));
    expect(() =>
      assertOneServerKind({ imapHost: 'imap.example.test', smtpHost: 'smtp.example.test' })
    ).not.toThrow();

    await expect(
      asRequest('203.0.113.9', () =>
        testConnectivity('u1', { ...OWN_FORM, smtpHost: 'smtp.example.test' })
      )
    ).rejects.toMatchObject({ code: 'EMAIL_ACCOUNT_SERVERS_SPLIT' });
    expect(imap.made).toHaveLength(0);
    expect(smtpSignIns()).toBe(0);
  });

  it('the test signs in to SMTP only with the IMAP sign-in it just proved', async () => {
    imap.script.push(ok());
    const result = await asRequest('203.0.113.9', () => testConnectivity('u1', OWN_FORM));

    expect(result).toEqual({ imap: { ok: true }, smtp: { ok: true } });
    expect(createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'mail.hireadda.in',
        auth: { user: 'team@hireadda.in', pass: 'right' },
      })
    );
  });

  it('the test does not sign in to SMTP until IMAP has accepted the password', async () => {
    imap.script.push(async () => {
      throw new Error('Failed to establish connection in required time');
    });
    const result = await asRequest('203.0.113.9', () => testConnectivity('u1', OWN_FORM));

    expect(result.imap.ok).toBe(false);
    expect(result.smtp.error).toMatch(/^Not tried: on our mail server sending uses the IMAP/);
    expect(smtpSignIns()).toBe(0);
  });
});

describe('sending from a staff mailbox', () => {
  it('on our own server checks the password over IMAP first, naming the staff member', async () => {
    imap.script.push(refused());

    await expect(
      asRequest('203.0.113.9', () => sendMessage(account('acc-5'), MESSAGE))
    ).rejects.toMatchObject({ statusCode: 409, code: 'EMAIL_ACCOUNT_SIGN_IN_REFUSED' });
    expect(imap.made[0].options.clientInfo).toEqual({ 'x-originating-ip': '203.0.113.9' });
    expect(smtpSignIns()).toBe(0);
  });

  it('on our own server signs in to SMTP with the IMAP sign-in', async () => {
    imap.script.push(ok());

    await expect(
      asRequest('203.0.113.9', () => sendMessage(account('acc-6'), MESSAGE))
    ).resolves.toMatchObject({ messageId: '<m1@hireadda.in>' });
    expect(createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'mail.hireadda.in',
        auth: { user: 'team@hireadda.in', pass: 'right' },
      })
    );
    expect(smtpSend).toHaveBeenCalledTimes(1);
  });

  it('never repeats a refused SMTP password until the account is saved', async () => {
    const elsewhere = account('acc-7', 'mail.example.test');
    smtpSend.mockRejectedValueOnce(smtpRefusal());

    await expect(sendMessage(elsewhere, MESSAGE)).rejects.toMatchObject({
      statusCode: 409,
      code: 'EMAIL_ACCOUNT_SMTP_SIGN_IN_REFUSED',
    });
    expect(smtpSignIns()).toBe(1);

    // The next send does not sign in at all
    await expect(sendMessage(elsewhere, MESSAGE)).rejects.toMatchObject({
      code: 'EMAIL_ACCOUNT_SMTP_SIGN_IN_REFUSED',
    });
    expect(smtpSignIns()).toBe(1);

    // Saving the account (updateAccount → evictImap) allows one new try
    evictImap('acc-7');
    await expect(sendMessage(elsewhere, MESSAGE)).resolves.toMatchObject({
      messageId: '<m1@hireadda.in>',
    });
    expect(smtpSignIns()).toBe(2);
  });

  it('a "try again later" answer is not a refused password', () => {
    expect(isSmtpSignInRefused(smtpRefusal(535))).toBe(true);
    expect(
      isSmtpSignInRefused(Object.assign(new Error('Missing credentials'), { code: 'EAUTH' }))
    ).toBe(true);
    expect(isSmtpSignInRefused(smtpRefusal(454))).toBe(false);
    expect(isSmtpSignInRefused(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' }))).toBe(
      false
    );
    expect(isSmtpSignInRefused(null)).toBe(false);
  });
});
