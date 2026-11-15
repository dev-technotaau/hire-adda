/**
 * Tests for tracked links (src/services/whatsapp-shortlink.service.ts).
 *
 * The recipient token is what turns a click from an anonymous counter
 * increment into an attributed one, and it travels in a query string the
 * visitor can edit. Two things therefore have to hold: a genuine token
 * round-trips to the right contact, and ANY tampered or borrowed token degrades
 * to an anonymous click rather than crediting somebody else's contact record.
 * Then: every outbound message carries the token (not only a campaign's), a
 * link button's bare code gets it too, only a person counts as a click, and a
 * link can be put right or switched off after it was sent.
 */

import crypto from 'crypto';

const prismaMock = {
  waShortLink: {
    findUnique: jest.fn(),
    findMany: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
    create: jest.fn(),
    delete: jest.fn(),
    count: jest.fn(),
  },
  waLinkKey: { findMany: jest.fn(), create: jest.fn() },
  waLinkClick: { create: jest.fn(), groupBy: jest.fn() },
  waLinkClickDaily: { groupBy: jest.fn() },
  waCampaignRecipient: { updateMany: jest.fn() },
  waCampaign: { findUnique: jest.fn() },
  // Read by the reporting-timezone helper the click series buckets on; a null
  // settings row means UTC, which keeps the day keys below deterministic.
  waSettings: { findUnique: jest.fn().mockResolvedValue(null) },
  $queryRaw: jest.fn(),
  $transaction: jest.fn().mockResolvedValue([]),
};
jest.mock('../../config/prisma', () => ({ prisma: prismaMock }));

const redisMock = { set: jest.fn(), incr: jest.fn(), expire: jest.fn() };
const publishAppEventMock = jest.fn();
jest.mock('../../config/redis', () => ({
  redis: redisMock,
  publishAppEvent: publishAppEventMock,
  subscribeAppEvent: jest.fn(),
}));

// The key ring's secret, stored as it is (encryption is its own module's concern)
jest.mock('../../utils/encryption', () => ({
  encryptField: (s: string) => s,
  tryDecryptField: (s: string) => ({ ok: true, value: s }),
}));

// Hire Adda: the realtime helper imports socket.ts (JWT, sessions, permissions,
// webmail IDLE); nothing here asserts on a broadcast.
jest.mock('../../utils/whatsapp-realtime', () => ({
  emitWa: jest.fn(),
  emitWaToOperator: jest.fn(),
}));

jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

jest.mock('../../config/env', () => ({
  env: { CSRF_SECRET: 'x'.repeat(32), PUBLIC_SHORT_LINK_BASE: 'https://api.test' },
}));

import {
  appendRecipientToken,
  attachCampaignLinks,
  createShortLink,
  deleteShortLink,
  getClickSeries,
  getLinkKeys,
  isHumanClick,
  lookupShortLink,
  readRecipientToken,
  recipientToken,
  recordClick,
  resolveRecipientToken,
  shortLinkUrl,
  shouldRecordClick,
  tokeniseOutboundLinks,
  updateShortLink,
} from '../whatsapp-shortlink.service';

/** The ring's one key, as the service decodes it */
const KEY = Buffer.alloc(32, 7);
/** The key tokens were signed with before the ring: derived from the CSRF secret */
const LEGACY = crypto
  .createHmac('sha256', 'x'.repeat(32))
  .update('wa-shortlink-recipient-v1')
  .digest();
const ALL = [KEY, LEGACY];

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.$transaction.mockResolvedValue([]);
  prismaMock.waSettings.findUnique.mockResolvedValue(null);
  prismaMock.waLinkClickDaily.groupBy.mockResolvedValue([]);
  prismaMock.$queryRaw.mockResolvedValue([]);
  prismaMock.waLinkKey.findMany.mockResolvedValue([
    { id: 'k1', secretEnc: KEY.toString('base64'), createdAt: new Date() },
  ]);
  redisMock.set.mockResolvedValue('OK');
  redisMock.incr.mockResolvedValue(1);
});

/** A link row as lookupShortLink reads it (a code of its own per test: lookups are cached) */
const linkRow = (code: string, extra: Record<string, unknown> = {}) => ({
  id: 'link1',
  code,
  campaignId: 'camp-1',
  targetUrl: 'https://shop.test/sale',
  disabledAt: null,
  ...extra,
});

describe('recipientToken / resolveRecipientToken', () => {
  it('round-trips the contact id', () => {
    const token = recipientToken('link1', 'contact-1', KEY);
    expect(resolveRecipientToken('link1', token, ALL)).toBe('contact-1');
  });

  it('still accepts a token signed before the key ring existed', () => {
    // Links already in customers' chats were signed with the CSRF-derived key
    const old = recipientToken('link1', 'contact-1', LEGACY);
    expect(resolveRecipientToken('link1', old, ALL)).toBe('contact-1');
  });

  it('rejects a token whose signature was edited', () => {
    const token = recipientToken('link1', 'contact-1', KEY);
    const tampered = token.slice(0, -1) + (token.endsWith('a') ? 'b' : 'a');
    expect(resolveRecipientToken('link1', tampered, ALL)).toBeNull();
  });

  it('rejects a token whose contact id was swapped for another', () => {
    // The whole point: an unsigned id would let a visitor attribute their click
    // to any contact in the database simply by editing ?r=.
    const token = recipientToken('link1', 'contact-1', KEY);
    const forged =
      Buffer.from('contact-2', 'utf8').toString('base64url') + token.slice(token.indexOf('.'));
    expect(resolveRecipientToken('link1', forged, ALL)).toBeNull();
  });

  it('rejects a token minted for a different link', () => {
    const token = recipientToken('link1', 'contact-1', KEY);
    expect(resolveRecipientToken('link2', token, ALL)).toBeNull();
  });

  it('treats a missing or malformed token as an anonymous click', () => {
    expect(resolveRecipientToken('link1', undefined, ALL)).toBeNull();
    expect(resolveRecipientToken('link1', '', ALL)).toBeNull();
    expect(resolveRecipientToken('link1', 'no-dot', ALL)).toBeNull();
    expect(resolveRecipientToken('link1', '.abc', ALL)).toBeNull();
  });
});

describe('getLinkKeys', () => {
  it('signs with the ring, and still verifies with the CSRF-derived key', async () => {
    const keys = await getLinkKeys({ refresh: true });
    expect(keys.current.equals(KEY)).toBe(true);
    expect(keys.all.some((k) => k.equals(LEGACY))).toBe(true);
  });

  it('makes the first key when the ring is empty', async () => {
    prismaMock.waLinkKey.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'k2', secretEnc: KEY.toString('base64') }]);

    await getLinkKeys({ refresh: true });

    expect(prismaMock.waLinkKey.create).toHaveBeenCalledWith({
      data: { secretEnc: expect.any(String) },
    });
  });
});

describe('appendRecipientToken', () => {
  const codes = new Map([['abc12345', 'link1']]);
  const token = () => recipientToken('link1', 'contact-1', KEY);

  it('stamps the token onto a campaign short link', () => {
    const out = appendRecipientToken(
      'Order here: https://api.test/l/abc12345',
      'contact-1',
      codes,
      KEY
    );
    expect(out).toBe(`Order here: https://api.test/l/abc12345?r=${token()}`);
  });

  it('keeps a query string the link already has', () => {
    const out = appendRecipientToken('https://api.test/l/abc12345?utm=wa', 'contact-1', codes, KEY);
    expect(out).toBe(`https://api.test/l/abc12345?r=${token()}&utm=wa`);
  });

  it('leaves a link that already carries a token alone', () => {
    const once = appendRecipientToken('https://api.test/l/abc12345', 'contact-1', codes, KEY);
    expect(appendRecipientToken(once, 'contact-1', codes, KEY)).toBe(once);
  });

  it('stamps a link button whose value is the bare code', () => {
    // A template approved as https://<api>/l/{{1}} takes the code alone, so the
    // token used to be left off every button click
    expect(appendRecipientToken('abc12345', 'contact-1', codes, KEY, { button: true })).toBe(
      `abc12345?r=${token()}`
    );
    expect(appendRecipientToken('l/abc12345', 'contact-1', codes, KEY, { button: true })).toBe(
      `l/abc12345?r=${token()}`
    );
    // A body value that happens to be a word is never taken for a code
    expect(appendRecipientToken('abc12345', 'contact-1', codes, KEY)).toBe('abc12345');
  });

  it('leaves a link that belongs to another campaign untouched', () => {
    const out = appendRecipientToken('https://api.test/l/zzzzzzzz', 'contact-1', codes, KEY);
    expect(out).toBe('https://api.test/l/zzzzzzzz');
  });

  it('is a no-op when the campaign has no short links', () => {
    expect(appendRecipientToken('https://api.test/l/abc12345', 'c1', new Map(), KEY)).toBe(
      'https://api.test/l/abc12345'
    );
  });
});

describe('tokeniseOutboundLinks', () => {
  it('stamps a tracked link in any message: text, buttons, template link buttons', async () => {
    prismaMock.waShortLink.findMany.mockResolvedValue([
      { id: 'L1', code: 'aaaa1111' },
      { id: 'L2', code: 'bbbb2222' },
    ]);
    const message = {
      type: 'template',
      template: {
        components: [
          {
            type: 'body',
            parameters: [{ type: 'text', text: 'See https://api.test/l/aaaa1111 now' }],
          },
          {
            type: 'button',
            sub_type: 'url',
            index: '0',
            parameters: [{ type: 'text', text: 'bbbb2222' }],
          },
        ],
      },
    };

    const out = await tokeniseOutboundLinks(message, 'contact-1');

    const t1 = recipientToken('L1', 'contact-1', KEY);
    const t2 = recipientToken('L2', 'contact-1', KEY);
    expect(out.template.components[0].parameters[0].text).toBe(
      `See https://api.test/l/aaaa1111?r=${t1} now`
    );
    expect(out.template.components[1].parameters[0].text).toBe(`bbbb2222?r=${t2}`);
    // What was written is not changed: the token goes only to Meta
    expect(message.template.components[0].parameters[0].text).toBe(
      'See https://api.test/l/aaaa1111 now'
    );
  });

  it('asks only for switched-on links, and leaves a message without links untouched', async () => {
    prismaMock.waShortLink.findMany.mockResolvedValue([]);
    const message = { type: 'text', text: { body: 'https://api.test/l/cccc3333' } };
    expect(await tokeniseOutboundLinks(message, 'contact-1')).toEqual(message);
    expect(prismaMock.waShortLink.findMany.mock.calls[0][0].where).toEqual({
      code: { in: ['cccc3333'] },
      disabledAt: null,
    });

    prismaMock.waShortLink.findMany.mockClear();
    await tokeniseOutboundLinks({ type: 'text', text: { body: 'Hello' } }, 'contact-1');
    expect(prismaMock.waShortLink.findMany).not.toHaveBeenCalled();
  });

  it('skips a link the campaign worker already tokenised', async () => {
    const message = { text: { body: 'https://api.test/l/dddd4444?r=abc.123' } };
    expect(await tokeniseOutboundLinks(message, 'contact-1')).toEqual(message);
    expect(prismaMock.waShortLink.findMany).not.toHaveBeenCalled();
  });

  it('sends the message as written when the lookup fails', async () => {
    prismaMock.waShortLink.findMany.mockRejectedValue(new Error('db down'));
    const message = { text: { body: 'https://api.test/l/eeee5555' } };
    expect(await tokeniseOutboundLinks(message, 'contact-1')).toBe(message);
  });

  it('looks up only the value of a link button as a bare code, not its other fields', async () => {
    prismaMock.waShortLink.findMany.mockResolvedValue([]);
    await tokeniseOutboundLinks(
      {
        type: 'template',
        template: {
          components: [
            {
              type: 'button',
              sub_type: 'url',
              index: '0',
              parameters: [{ type: 'text', text: 'hhhh8888' }],
            },
          ],
        },
      },
      'contact-1'
    );
    expect(prismaMock.waShortLink.findMany.mock.calls[0][0].where.code.in).toEqual(['hhhh8888']);
  });

  it('leaves the token off rather than push a caption past what Meta takes', async () => {
    prismaMock.waShortLink.findMany.mockResolvedValue([{ id: 'L3', code: 'iiii9999' }]);
    // 1,018 characters: fits the 1,024 a caption may have, but not with a token
    const long = `${'x'.repeat(990)} https://api.test/l/iiii9999`;
    const image = { type: 'image', image: { link: 'https://cdn.test/a.jpg', caption: long } };
    expect((await tokeniseOutboundLinks(image, 'contact-1')).image.caption).toBe(long);

    const text = { type: 'text', text: { body: 'Shop https://api.test/l/iiii9999' } };
    expect((await tokeniseOutboundLinks(text, 'contact-1')).text.body).toBe(
      `Shop https://api.test/l/iiii9999?r=${recipientToken('L3', 'contact-1', KEY)}`
    );
  });
});

describe('readRecipientToken', () => {
  it('takes a token, and nothing that is too long or not text', () => {
    expect(readRecipientToken('abc.0123456789')).toBe('abc.0123456789');
    expect(readRecipientToken('x'.repeat(129))).toBeNull();
    expect(readRecipientToken(['a', 'b'])).toBeNull();
    expect(readRecipientToken('')).toBeNull();
  });
});

describe('attachCampaignLinks', () => {
  it('takes in the links a campaign uses that report under no campaign yet', async () => {
    prismaMock.waShortLink.updateMany.mockResolvedValue({ count: 2 });

    await attachCampaignLinks('camp-9', [
      ['{{name}}', 'Shop: https://api.test/l/ffff6666'],
      { buttonUrlParams: ['gggg7777'] },
    ]);

    const [args] = prismaMock.waShortLink.updateMany.mock.calls[0];
    expect(args.where.campaignId).toBeNull();
    expect(args.where.code.in).toEqual(expect.arrayContaining(['ffff6666', 'gggg7777']));
    expect(args.data).toEqual({ campaignId: 'camp-9' });
  });
});

describe('isHumanClick', () => {
  const browser =
    'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Mobile Safari/537.36';

  it('counts a person in a browser', () => {
    expect(isHumanClick('GET', browser)).toBe(true);
  });

  it('does not count link previews, scanners, scripts or HEAD probes', () => {
    // WhatsApp's preview fetcher reads the link with the recipient's token on it
    expect(isHumanClick('GET', 'WhatsApp/2.24.20.79 A')).toBe(false);
    expect(isHumanClick('GET', 'facebookexternalhit/1.1')).toBe(false);
    expect(isHumanClick('GET', 'Mozilla/5.0 (compatible; Googlebot/2.1)')).toBe(false);
    expect(isHumanClick('GET', 'curl/8.4.0')).toBe(false);
    expect(isHumanClick('GET', '')).toBe(false);
    expect(isHumanClick('HEAD', browser)).toBe(false);
  });

  it('counts people whose browser happens to name a bot-like word', () => {
    // A CUBOT phone, and Telegram's in-app browser (a link forwarded there)
    expect(
      isHumanClick(
        'GET',
        'Mozilla/5.0 (Linux; Android 12; CUBOT P60) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36'
      )
    ).toBe(true);
    expect(isHumanClick('GET', `${browser} Telegram-Android/10.14.5 (Samsung SM-A515F)`)).toBe(
      true
    );
    expect(isHumanClick('GET', 'TelegramBot (like TwitterBot)')).toBe(false);
    expect(isHumanClick('GET', 'Mozilla/5.0 (compatible; Discordbot/2.0)')).toBe(false);
  });
});

describe('shouldRecordClick', () => {
  it('records a first click', async () => {
    expect(await shouldRecordClick('1.2.3.4', 'abc12345', 'tok')).toBe('record');
  });

  it('counts a double tap once', async () => {
    redisMock.set.mockResolvedValue(null);
    expect(await shouldRecordClick('1.2.3.4', 'abc12345', 'tok')).toBe('repeat');
  });

  it('stops writing a burst from one address (the redirect still happens)', async () => {
    redisMock.incr.mockResolvedValue(121);
    expect(await shouldRecordClick('1.2.3.4', 'abc12345', null)).toBe('throttled');
  });

  it('records when Redis is down', async () => {
    redisMock.set.mockRejectedValue(new Error('down'));
    expect(await shouldRecordClick('1.2.3.4', 'abc12345', null)).toBe('record');
  });
});

describe('lookupShortLink', () => {
  it('never reads the database for something that is not a code', async () => {
    expect(await lookupShortLink('../../etc')).toBeNull();
    expect(prismaMock.waShortLink.findUnique).not.toHaveBeenCalled();
  });

  it('says when a link is switched off', async () => {
    prismaMock.waShortLink.findUnique.mockResolvedValue(
      linkRow('off11111', { disabledAt: new Date() })
    );
    expect(await lookupShortLink('off11111')).toMatchObject({ disabled: true });
    // …and a switched-off link is followed nowhere and counts nothing
    expect(await recordClick('off11111', {})).toBeNull();
    expect(prismaMock.waLinkClick.create).not.toHaveBeenCalled();
  });
});

describe('shortLinkUrl', () => {
  it('appends the recipient token when one is supplied', () => {
    expect(shortLinkUrl('abc12345', null, 'tok')).toBe('https://api.test/l/abc12345?r=tok');
  });

  it('omits the query string entirely when there is no token', () => {
    expect(shortLinkUrl('abc12345')).toBe('https://api.test/l/abc12345');
  });
});

describe('recordClick', () => {
  it('persists the contact resolved from the recipient token', async () => {
    prismaMock.waShortLink.findUnique.mockResolvedValue(linkRow('rc000001'));

    const url = await recordClick('rc000001', {
      recipientToken: recipientToken('link1', 'contact-1', KEY),
      ip: '1.2.3.4',
      userAgent: 'ua',
    });

    expect(url).toBe('https://shop.test/sale');
    expect(prismaMock.waLinkClick.create).toHaveBeenCalledWith({
      data: { shortLinkId: 'link1', contactId: 'contact-1', ip: '1.2.3.4', userAgent: 'ua' },
    });
  });

  it('stamps the campaign recipient so the clickers are listable', async () => {
    prismaMock.waShortLink.findUnique.mockResolvedValue(linkRow('rc000002'));

    await recordClick('rc000002', { recipientToken: recipientToken('link1', 'contact-1', KEY) });

    // `clickedAt: null` in the WHERE keeps it FIRST-click: five opens is one
    // clicker with one timestamp, not a moving one.
    expect(prismaMock.waCampaignRecipient.updateMany).toHaveBeenCalledWith({
      where: { campaignId: 'camp-1', contactId: 'contact-1', clickedAt: null },
      data: { clickedAt: expect.any(Date) },
    });
  });

  it('records an anonymous click when the token was tampered with', async () => {
    prismaMock.waShortLink.findUnique.mockResolvedValue(linkRow('rc000003'));

    await recordClick('rc000003', { recipientToken: 'garbage.0000000000', ip: null });

    expect(prismaMock.waLinkClick.create).toHaveBeenCalledWith({
      data: { shortLinkId: 'link1', contactId: null, ip: null, userAgent: null },
    });
    // Nobody to attribute it to, so no recipient is marked as having clicked.
    expect(prismaMock.waCampaignRecipient.updateMany).not.toHaveBeenCalled();
  });

  it('does not touch recipients for a link that belongs to no campaign', async () => {
    prismaMock.waShortLink.findUnique.mockResolvedValue(linkRow('rc000004', { campaignId: null }));

    await recordClick('rc000004', { recipientToken: recipientToken('link1', 'contact-1', KEY) });

    expect(prismaMock.waCampaignRecipient.updateMany).not.toHaveBeenCalled();
  });

  it('returns null for an unknown code without writing a click', async () => {
    prismaMock.waShortLink.findUnique.mockResolvedValue(null);

    expect(await recordClick('nope', {})).toBeNull();
    expect(prismaMock.waLinkClick.create).not.toHaveBeenCalled();
  });
});

describe('managing links', () => {
  it('makes codes of 8 characters drawn evenly from [0-9a-z]', async () => {
    prismaMock.waShortLink.create.mockImplementation(async ({ data }) => data);
    const seen = new Set<string>();
    for (let i = 0; i < 200; i += 1) {
      const link = await createShortLink({ targetUrl: 'https://shop.test' });
      expect(link.code).toMatch(/^[0-9a-z]{8}$/);
      seen.add(link.code[0]);
    }
    // The first character used to be "1" or "2" almost every time
    expect(seen.size).toBeGreaterThan(20);
  });

  it('switches a link off, and tells every server at once', async () => {
    prismaMock.waShortLink.findUnique.mockResolvedValue(linkRow('mg000001', { disabledAt: null }));
    prismaMock.waShortLink.update.mockImplementation(async ({ data }) => data);

    await updateShortLink('link1', { disabled: true });

    expect(prismaMock.waShortLink.update.mock.calls[0][0].data.disabledAt).toBeInstanceOf(Date);
    expect(publishAppEventMock).toHaveBeenCalledWith('wa:shortlink:changed', 'mg000001');
  });

  it('refuses to delete a link with clicks (switch it off instead)', async () => {
    prismaMock.waShortLink.findUnique.mockResolvedValue(linkRow('mg000002', { clickCount: 3 }));
    await expect(deleteShortLink('link1')).rejects.toMatchObject({ code: 'WA_LINK_HAS_CLICKS' });
    expect(prismaMock.waShortLink.delete).not.toHaveBeenCalled();

    prismaMock.waShortLink.findUnique.mockResolvedValue(linkRow('mg000003', { clickCount: 0 }));
    prismaMock.waShortLink.delete.mockResolvedValue({ id: 'link1' });
    await deleteShortLink('link1');
    expect(prismaMock.waShortLink.delete).toHaveBeenCalledWith({ where: { id: 'link1' } });
  });
});

/**
 * The click series is what the analytics dashboard and the campaign detail page
 * both plot, and it is stitched from two sources with different shapes: raw
 * click rows for the last 178 days (LINK_CLICK_TTL_DAYS - 2) and the daily
 * rollup for everything older. Which half wins on an overlapping day, and
 * whether the counts survive the bigint crossing, are both invisible failures -
 * the chart still draws, it just draws the wrong number.
 */
describe('getClickSeries', () => {
  it('prefers the raw clicks over the rollup for a day both of them cover', async () => {
    prismaMock.waLinkClickDaily.groupBy.mockResolvedValue([
      { date: new Date('2025-12-01T00:00:00.000Z'), _sum: { clicks: 4, uniqueClickers: 2 } },
      { date: new Date('2026-02-19T00:00:00.000Z'), _sum: { clicks: 99, uniqueClickers: 99 } },
    ]);
    prismaMock.$queryRaw.mockResolvedValue([
      { date: new Date('2026-03-01T00:00:00.000Z'), clicks: BigInt(7), uniques: BigInt(4) },
      { date: new Date('2026-02-19T00:00:00.000Z'), clicks: BigInt(5), uniques: BigInt(3) },
    ]);

    const series = await getClickSeries(365);

    // The rollup deliberately re-rolls the CURRENT day, so the moment one click
    // lands before the nightly run there is a rolled row for a day the raw rows
    // still own in full. Preferring the rolled figure there lost every click for
    // the rest of that day. Sorted by date whatever order the two halves arrive in.
    expect(series).toEqual([
      { date: '2025-12-01', clicks: 4, uniqueClickers: 2 },
      { date: '2026-02-19', clicks: 5, uniqueClickers: 3 },
      { date: '2026-03-01', clicks: 7, uniqueClickers: 4 },
    ]);
    // bigint would reach the chart as a value JSON.stringify refuses to serialize.
    expect(() => JSON.stringify(series)).not.toThrow();
  });

  it('leaves the rollup table alone for a window the raw clicks still cover', async () => {
    prismaMock.$queryRaw.mockResolvedValue([
      { date: new Date('2026-03-01T00:00:00.000Z'), clicks: BigInt(2), uniques: BigInt(2) },
    ]);

    const series = await getClickSeries(30);

    // Raw rows are authoritative for the whole window, so reading the rollup as
    // well would only risk double-labelling a day it already re-rolled.
    expect(prismaMock.waLinkClickDaily.groupBy).not.toHaveBeenCalled();
    expect(series).toEqual([{ date: '2026-03-01', clicks: 2, uniqueClickers: 2 }]);
  });

  it('scopes the deep history to one campaign when asked', async () => {
    await getClickSeries(365, 'camp-1');

    const [args] = prismaMock.waLinkClickDaily.groupBy.mock.calls[0];
    expect(args.where.campaignId).toBe('camp-1');
    expect(args.where.date).toEqual({ gte: expect.any(Date), lt: expect.any(Date) });
  });

  it('reads a rollup row that recorded nothing as a zero day, not a gap', async () => {
    prismaMock.waLinkClickDaily.groupBy.mockResolvedValue([
      { date: new Date('2025-12-01T00:00:00.000Z'), _sum: { clicks: null, uniqueClickers: null } },
    ]);

    expect(await getClickSeries(365)).toEqual([
      { date: '2025-12-01', clicks: 0, uniqueClickers: 0 },
    ]);
  });
});
