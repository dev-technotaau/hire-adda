/**
 * Tests for the WhatsApp account tools beside messaging: the Conversions API
 * sender, the Flows encryption key ring, Meta's display-name verdicts, marketing
 * click events, the messaging-limit webhook and the creative-feature parser.
 *
 * Each of these fails quietly when it breaks: a conversion sent twice inflates
 * an ad's results (Meta does not de-duplicate them), a key ring that forgets the
 * previous key breaks every form already open on a phone, and a verdict matched
 * to the wrong number tells an operator their name was rejected when it was not.
 *
 * Graph, Prisma and the settings row are mocked; the rules are the modules' own.
 */
import crypto from 'crypto';

const prismaMock = {
  waConversion: {
    updateMany: jest.fn(),
    findUnique: jest.fn(),
    findMany: jest.fn(),
    update: jest.fn(),
  },
  waTemplate: { findUnique: jest.fn(), update: jest.fn() },
  waFlowKey: { findMany: jest.fn() },
  waChannel: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
  },
  waChannelHealthSnapshot: { findFirst: jest.fn(), create: jest.fn() },
  waMarketingEvent: { createMany: jest.fn() },
  waConversation: { findFirst: jest.fn() },
};
jest.mock('../../config/prisma', () => ({ prisma: prismaMock }));
jest.mock('../../config/env', () => ({
  env: {
    META_WHATSAPP_API_VERSION: 'v21.0',
    DEFAULT_COUNTRY_CODE: '91',
  },
}));
jest.mock('../../config/redis', () => ({
  redis: { get: jest.fn(), set: jest.fn() },
  publishAppEvent: jest.fn(),
}));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../utils/whatsapp-realtime', () => ({
  emitWa: jest.fn(),
  emitWaToOperator: jest.fn(),
}));
const auditLogMock = jest.fn().mockResolvedValue(undefined);
jest.mock('../audit.service', () => ({ AuditService: { log: auditLogMock } }));

const graphRequestMock = jest.fn();
jest.mock('../whatsapp-graph', () => ({
  graphRequest: graphRequestMock,
  graphVersionAtLeast: () => 'v24.0',
}));
const getWaSettingsMock = jest.fn();
jest.mock('../whatsapp-settings.service', () => ({ getWaSettings: getWaSettingsMock }));
// Encryption at rest is its own module's concern; a visible marker is enough here
jest.mock('../../utils/encryption', () => ({
  encryptField: (s: string) => `enc:${s}`,
  tryDecryptField: (s: string) =>
    s.startsWith('enc:') ? { ok: true, value: s.slice(4) } : { ok: false, error: new Error('bad') },
  warnIfEncryptionDisabled: jest.fn(),
}));
const channelWithTokenMock = jest.fn();
jest.mock('../whatsapp-channel.service', () => ({
  ...jest.requireActual('../whatsapp-channel.service'),
  channelWithToken: channelWithTokenMock,
}));
// The contact service drags in R2 and ESM-only modules; nothing here needs it
jest.mock('../whatsapp-contact.service', () => ({ normalizeWaPhone: (s: string) => s }));

import {
  dispatchConversion,
  dispatchPendingConversions,
  dueConversionsWhere,
} from '../whatsapp-capi.service';
import {
  decryptFlowRequestWithRing,
  invalidateFlowKeyRing,
  publicKeyFingerprint,
} from '../whatsapp-flow-keys.service';
import { applyNameDecision } from '../whatsapp-number-identity.service';
import {
  invalidateMarketingRouteCache,
  parseCreativeFeatures,
  pointFigures,
  recordMarketingUserActions,
  sendWithMarketingRouting,
  setCloudApiMarketingDisabled,
  updateTemplateOptimization,
} from '../whatsapp-marketing-messages.service';
import { applyCapabilityUpdate } from '../whatsapp-channel.service';

beforeEach(() => {
  jest.clearAllMocks();
  invalidateFlowKeyRing();
});

// ── Conversions API ──────────────────────────────────────────────────────────

describe('dispatchConversion', () => {
  const settings = {
    capiEnabled: true,
    capiDatasetId: 'DS1',
    capiPageId: null as string | null,
    capiCurrency: 'INR',
    capiDefaultEvent: 'Purchase',
  };
  const row = (over: Record<string, unknown> = {}) => ({
    id: 'cv1',
    metaAttempts: 0,
    metaEventName: 'Purchase',
    occurredAt: new Date(Date.now() - 60 * 60_000),
    createdAt: new Date(),
    valuePaise: 123450,
    contact: { id: 'c1', phone: '+91 98000 00000', ctwaClid: 'CLID-1' },
    ...over,
  });

  beforeEach(() => {
    getWaSettingsMock.mockResolvedValue({ ...settings });
    prismaMock.waConversion.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.waConversion.update.mockResolvedValue({});
    prismaMock.waConversation.findFirst.mockResolvedValue({ channelId: 'ch1' });
    channelWithTokenMock.mockResolvedValue({
      channel: { id: 'ch1', wabaId: 'WABA1', phoneNumberId: 'P1' },
      token: 'tok',
    });
    graphRequestMock.mockImplementation(async (req: { path: string }) =>
      req.path.endsWith('/dataset') ? { data: [{ id: 'DS1' }] } : { events_received: 1 }
    );
  });

  const eventsCall = () =>
    graphRequestMock.mock.calls.map((c) => c[0]).find((r) => r.path === 'DS1/events');

  it('sends a click-to-WhatsApp conversion with the click id and the value', async () => {
    prismaMock.waConversion.findUnique.mockResolvedValue(row());

    await expect(dispatchConversion('cv1')).resolves.toBe('SENT');

    const event = eventsCall().body.data[0];
    expect(event).toMatchObject({
      event_name: 'Purchase',
      action_source: 'business_messaging',
      messaging_channel: 'whatsapp',
      user_data: { whatsapp_business_account_id: 'WABA1', ctwa_clid: 'CLID-1' },
      custom_data: { currency: 'INR', value: 1234.5 },
    });
    expect(prismaMock.waConversion.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ metaStatus: 'SENT' }) })
    );
  });

  it('matches by the hashed number when a Page is set and there is no click id', async () => {
    getWaSettingsMock.mockResolvedValue({ ...settings, capiPageId: '123456789' });
    prismaMock.waConversion.findUnique.mockResolvedValue(
      row({ contact: { id: 'c1', phone: '+91 98000 00000', ctwaClid: null } })
    );

    await dispatchConversion('cv1');

    const user = eventsCall().body.data[0].user_data;
    expect(user.page_id).toBe('123456789');
    expect(user.ph).toEqual([crypto.createHash('sha256').update('919800000000').digest('hex')]);
    expect(user.ctwa_clid).toBeUndefined();
  });

  it('skips a conversion Meta could not match, without calling Meta', async () => {
    prismaMock.waConversion.findUnique.mockResolvedValue(
      row({ contact: { id: 'c1', phone: '+919800000000', ctwaClid: null } })
    );

    await expect(dispatchConversion('cv1')).resolves.toBe('SKIPPED');
    expect(graphRequestMock).not.toHaveBeenCalled();
  });

  it('skips an event older than Meta accepts (seven days)', async () => {
    prismaMock.waConversion.findUnique.mockResolvedValue(
      row({ occurredAt: new Date(Date.now() - 8 * 86_400_000) })
    );

    await expect(dispatchConversion('cv1')).resolves.toBe('SKIPPED');
    expect(graphRequestMock).not.toHaveBeenCalled();
  });

  it('never sends a row another process has claimed (Meta does not de-duplicate)', async () => {
    prismaMock.waConversion.updateMany.mockResolvedValue({ count: 0 });

    await expect(dispatchConversion('cv1')).resolves.toBeNull();
    expect(prismaMock.waConversion.findUnique).not.toHaveBeenCalled();
    expect(graphRequestMock).not.toHaveBeenCalled();
  });

  it('gives up on a refusal Meta will repeat, and retries one that may pass', async () => {
    prismaMock.waConversion.findUnique.mockResolvedValue(row());
    graphRequestMock.mockImplementation(async (req: { path: string }) => {
      if (req.path.endsWith('/dataset')) return { data: [{ id: 'DS1' }] };
      throw Object.assign(new Error('Invalid parameter'), { statusCode: 400 });
    });
    await expect(dispatchConversion('cv1')).resolves.toBe('FAILED');

    graphRequestMock.mockImplementation(async (req: { path: string }) => {
      if (req.path.endsWith('/dataset')) return { data: [{ id: 'DS1' }] };
      throw Object.assign(new Error('Meta did not answer in time'), { statusCode: 502 });
    });
    await expect(dispatchConversion('cv1')).resolves.toBe('PENDING');
  });

  it('keeps retrying a throttled conversion even when Meta answers 400', async () => {
    prismaMock.waConversion.findUnique.mockResolvedValue(row());
    graphRequestMock.mockImplementation(async (req: { path: string }) => {
      if (req.path.endsWith('/dataset')) return { data: [{ id: 'DS1' }] };
      // What graphRequest throws for Meta's (#4): a 400 it marks as transient
      throw Object.assign(new Error('(#4) Application request limit reached'), {
        statusCode: 400,
        metaCode: 4,
        transient: true,
      });
    });

    await expect(dispatchConversion('cv1')).resolves.toBe('PENDING');
  });

  it('never reports an erased contact, and asks Meta nothing', async () => {
    getWaSettingsMock.mockResolvedValue({ ...settings, capiPageId: '123456789' });
    prismaMock.waConversion.findUnique.mockResolvedValue(
      row({
        contact: { id: 'c1', phone: 'erased:5f1e0c2a-9d7e-4c1b-8a3f-2b6d4e8f0a11', ctwaClid: null },
      })
    );

    await expect(dispatchConversion('cv1')).resolves.toBe('SKIPPED');
    expect(graphRequestMock).not.toHaveBeenCalled();
    expect(prismaMock.waConversion.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          metaStatus: 'SKIPPED',
          metaError: 'The contact asked to be erased',
        }),
      })
    );
  });

  it('hashes nothing that is not a full international number', async () => {
    getWaSettingsMock.mockResolvedValue({ ...settings, capiPageId: '123456789' });
    prismaMock.waConversion.findUnique.mockResolvedValue(
      row({ contact: { id: 'c1', phone: '012345', ctwaClid: null } })
    );

    await expect(dispatchConversion('cv1')).resolves.toBe('SKIPPED');
    expect(graphRequestMock).not.toHaveBeenCalled();
  });
});

// ── Flows encryption key ring ────────────────────────────────────────────────

function keyPair() {
  return crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
}

/** What WhatsApp sends: the request AES-GCM encrypted, the AES key RSA-OAEP'd to us */
function envelope(publicKeyPem: string, request: Record<string, unknown>) {
  const aesKey = crypto.randomBytes(16);
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-128-gcm', aesKey, iv);
  const data = Buffer.concat([
    cipher.update(JSON.stringify(request), 'utf8'),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  return {
    encrypted_flow_data: data.toString('base64'),
    encrypted_aes_key: crypto
      .publicEncrypt(
        { key: publicKeyPem, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
        aesKey
      )
      .toString('base64'),
    initial_vector: iv.toString('base64'),
  };
}

describe('decryptFlowRequestWithRing', () => {
  const active = keyPair();
  const previous = keyPair();
  const asRow = (k: { privateKey: string }) => ({ privateKeyEnc: `enc:${k.privateKey}` });

  it('decrypts with the active key', async () => {
    prismaMock.waFlowKey.findMany.mockResolvedValue([asRow(active)]);
    const req = { version: '3.0', action: 'ping' };

    const out = await decryptFlowRequestWithRing(envelope(active.publicKey, req));

    expect(out.request).toEqual(req);
  });

  it('still decrypts a form opened before the last rotation', async () => {
    prismaMock.waFlowKey.findMany.mockResolvedValue([asRow(active), asRow(previous)]);
    const req = { version: '3.0', action: 'INIT', flow_token: 't' };

    const out = await decryptFlowRequestWithRing(envelope(previous.publicKey, req));

    expect(out.request).toEqual(req);
  });

  it('fails closed when no key exists anywhere', async () => {
    prismaMock.waFlowKey.findMany.mockResolvedValue([]);
    await expect(
      decryptFlowRequestWithRing(envelope(active.publicKey, { action: 'ping' }))
    ).rejects.toMatchObject({ code: 'WA_FLOW_KEY_MISSING' });
  });

  it('names a key by a stable fingerprint', () => {
    const fp = publicKeyFingerprint(active.publicKey);
    expect(fp).toMatch(/^([0-9a-f]{2}:){15}[0-9a-f]{2}$/);
    expect(publicKeyFingerprint(active.publicKey)).toBe(fp);
    expect(publicKeyFingerprint(previous.publicKey)).not.toBe(fp);
  });
});

// ── Display-name verdicts ────────────────────────────────────────────────────

describe('applyNameDecision', () => {
  const channel = {
    id: 'ch1',
    displayPhone: '+1 555-078-3881',
    displayName: 'Old Name',
    newDisplayName: 'Lucky Shrub',
    newNameStatus: 'PENDING_REVIEW',
  };

  it('records a rejection on the requested name, with its reason, for the banner', async () => {
    prismaMock.waChannel.findMany.mockResolvedValue([channel]);
    prismaMock.waChannel.update.mockResolvedValue({});

    await applyNameDecision(
      {
        display_phone_number: '15550783881',
        decision: 'REJECTED',
        requested_verified_name: 'Lucky Shrub',
        rejection_reason: 'NAME_FORMAT_UNACCEPTABLE',
      },
      'WABA1'
    );

    expect(prismaMock.waChannel.findMany).toHaveBeenCalledWith({ where: { wabaId: 'WABA1' } });
    expect(prismaMock.waChannel.update).toHaveBeenCalledWith({
      where: { id: 'ch1' },
      data: expect.objectContaining({
        newDisplayName: 'Lucky Shrub',
        newNameStatus: 'REJECTED',
        nameRejectionReason: 'NAME_FORMAT_UNACCEPTABLE',
      }),
    });
    expect(auditLogMock).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'WA_DISPLAY_NAME_REJECTED', entityId: 'ch1' })
    );
  });

  it('ignores a verdict for a number this install does not have', async () => {
    prismaMock.waChannel.findMany.mockResolvedValue([channel]);

    await applyNameDecision({ display_phone_number: '15550000000', decision: 'APPROVED' }, 'WABA1');

    expect(prismaMock.waChannel.update).not.toHaveBeenCalled();
  });
});

// ── Marketing link clicks and landing-page views ─────────────────────────────

describe('recordMarketingUserActions', () => {
  const value = {
    metadata: { phone_number_id: 'P1' },
    user_actions: [
      {
        action_type: 'marketing_messages_link_click',
        timestamp: 1700000000,
        marketing_messages_link_click_data: {
          click_component: 'CTA',
          click_id: 'click-1',
          tracking_token: 'tok-1',
          product_id: 42,
        },
      },
      {
        action_type: 'landing_page_view',
        timestamp: 1700000060,
        marketing_messages_link_click_data: { tracking_token: 'tok-1' },
      },
    ],
  };

  it('stores each action once, however often Meta redelivers it', async () => {
    prismaMock.waChannel.findUnique.mockResolvedValue({ id: 'ch1' });
    prismaMock.waMarketingEvent.createMany.mockResolvedValue({ count: 2 });

    await recordMarketingUserActions(value);
    await recordMarketingUserActions(value);

    const [first, second] = prismaMock.waMarketingEvent.createMany.mock.calls.map((c) => c[0]);
    expect(first.skipDuplicates).toBe(true);
    expect(first.data).toHaveLength(2);
    expect(first.data[0]).toMatchObject({
      channelId: 'ch1',
      actionType: 'marketing_messages_link_click',
      clickId: 'click-1',
      trackingToken: 'tok-1',
      component: 'cta',
      productId: '42',
      occurredAt: new Date(1700000000 * 1000),
    });
    expect(first.data[1]).toMatchObject({ actionType: 'landing_page_view', clickId: null });
    // Same event, same key: the unique index drops the replay
    expect(second.data.map((r: { dedupeKey: string }) => r.dedupeKey)).toEqual(
      first.data.map((r: { dedupeKey: string }) => r.dedupeKey)
    );
  });
});

// ── Creative features in every shape Meta returns ────────────────────────────

describe('parseCreativeFeatures', () => {
  it('reads a map of plain statuses wrapped in data (account level)', () => {
    expect(
      parseCreativeFeatures({
        data: [
          { creative_features_spec: { image_touchups: 'OPT_IN', add_text_overlay: 'OPT_OUT' } },
        ],
      })
    ).toEqual({ image_touchups: 'OPT_IN', add_text_overlay: 'OPT_OUT' });
  });

  it('reads a key/value list with upper-case keys (template level)', () => {
    expect(
      parseCreativeFeatures({
        creative_features_spec: [
          { key: 'IMAGE_ANIMATION', value: { enroll_status: 'OPT_OUT' } },
          { key: 'PRODUCT_EXTENSIONS', value: { enroll_status: 'OPT_IN' } },
        ],
      })
    ).toEqual({ image_animation: 'OPT_OUT', product_extensions: 'OPT_IN' });
  });

  it('ignores features it does not know', () => {
    expect(parseCreativeFeatures({ something_new: 'OPT_IN' })).toEqual({});
  });
});

// ── The messaging-limit webhook ──────────────────────────────────────────────

describe('applyCapabilityUpdate', () => {
  beforeEach(() => {
    prismaMock.waChannel.findMany.mockResolvedValue([
      { id: 'ch1', qualityRating: 'GREEN' },
      { id: 'ch2', qualityRating: 'YELLOW' },
    ]);
    prismaMock.waChannel.update.mockResolvedValue({});
    prismaMock.waChannelHealthSnapshot.findFirst.mockResolvedValue(null);
    prismaMock.waChannelHealthSnapshot.create.mockResolvedValue({});
  });

  it('gives every number of the account the portfolio limit', async () => {
    await expect(
      applyCapabilityUpdate('WABA1', { max_daily_conversations_per_business: 'tier_10k' })
    ).resolves.toBe('TIER_10K');
    expect(prismaMock.waChannel.update).toHaveBeenCalledTimes(2);
    expect(prismaMock.waChannel.update).toHaveBeenCalledWith({
      where: { id: 'ch2' },
      data: { messagingLimit: 'TIER_10K', messagingTier: 'TIER_10K' },
    });
  });

  it('reads the older per-number count as the tier it means', async () => {
    await expect(
      applyCapabilityUpdate('WABA1', { max_daily_conversation_per_phone: 2000 })
    ).resolves.toBe('TIER_2K');
    await expect(
      applyCapabilityUpdate('WABA1', { max_daily_conversation_per_phone: -1 })
    ).resolves.toBe('TIER_UNLIMITED');
  });

  it('changes nothing without a limit or an account', async () => {
    await expect(applyCapabilityUpdate('WABA1', { max_phone_numbers_per_waba: 25 })).resolves.toBe(
      null
    );
    await expect(
      applyCapabilityUpdate(undefined, { max_daily_conversations_per_business: 'TIER_2K' })
    ).resolves.toBe(null);
    expect(prismaMock.waChannel.update).not.toHaveBeenCalled();
  });
});

describe('the Conversions API retry queue', () => {
  it('reads only conversions whose backoff is over, oldest first', async () => {
    getWaSettingsMock.mockResolvedValue({ capiEnabled: true });
    prismaMock.waConversion.updateMany.mockResolvedValue({ count: 0 });
    prismaMock.waConversion.findMany.mockResolvedValue([]);

    await dispatchPendingConversions();

    const query = prismaMock.waConversion.findMany.mock.calls[0][0];
    expect(query.orderBy).toEqual({ createdAt: 'asc' });
    expect(query.where.metaStatus).toBe('PENDING');
    expect(query.where.OR).toEqual(
      expect.arrayContaining([{ metaAttempts: 0 }, { metaSentAt: null }])
    );
  });

  it('tries every due conversion it reads', async () => {
    getWaSettingsMock.mockResolvedValue({ capiEnabled: true });
    prismaMock.waConversion.findMany.mockResolvedValue([{ id: 'cv1' }, { id: 'cv2' }]);
    // Another process holds both claims: nothing is sent, but both were tried
    prismaMock.waConversion.updateMany.mockResolvedValue({ count: 0 });

    await dispatchPendingConversions();

    for (const id of ['cv1', 'cv2']) {
      expect(prismaMock.waConversion.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id, metaStatus: 'PENDING' } })
      );
    }
  });

  it("waits out each attempt's backoff, and the longest one after the last", () => {
    const now = Date.UTC(2030, 0, 1);
    const or = dueConversionsWhere(now).OR as Array<{
      metaAttempts?: unknown;
      metaSentAt?: unknown;
    }>;
    const step = (attempts: number) => or.find((c) => c.metaAttempts === attempts);

    expect(step(1)?.metaSentAt).toEqual({ lte: new Date(now - 60_000) });
    expect(step(3)?.metaSentAt).toEqual({ lte: new Date(now - 15 * 60_000) });
    expect(step(7)?.metaSentAt).toEqual({ lte: new Date(now - 720 * 60_000) });
    expect(or.find((c) => typeof c.metaAttempts === 'object')).toEqual({
      metaAttempts: { gt: 7 },
      metaSentAt: { lte: new Date(now - 720 * 60_000) },
    });
  });
});

// ── Marketing Messages API: routing, template optimisation, metrics ─────────

describe('sendWithMarketingRouting', () => {
  const ok = { ok: true, error: null };
  const refused = (code: string) => ({ ok: false, error: { code } });
  const options = { productPolicy: 'STRICT', activitySharing: true };
  const routing = (route: boolean) => ({
    mmRouteMarketing: route,
    mmProductPolicy: 'STRICT',
    mmActivitySharing: true,
  });

  beforeEach(() => {
    invalidateMarketingRouteCache();
    getWaSettingsMock.mockResolvedValue(routing(false));
    prismaMock.waChannel.findUnique.mockResolvedValue({ mmCloudApiMarketingDisabled: false });
  });

  it('sends a marketing template through the Marketing Messages API when routing is on', async () => {
    getWaSettingsMock.mockResolvedValue(routing(true));
    const send = jest.fn().mockResolvedValue(ok);

    const routed = await sendWithMarketingRouting(
      { isTemplate: true, isMarketingTemplate: true, senderPhoneId: 'P1' },
      send
    );

    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(options);
    expect(routed).toMatchObject({ endpoint: 'marketing_messages', fellBack: false });
  });

  it('routes it there when the account blocks marketing on the ordinary endpoint', async () => {
    prismaMock.waChannel.findUnique.mockResolvedValue({ mmCloudApiMarketingDisabled: true });
    const send = jest.fn().mockResolvedValue(ok);

    const routed = await sendWithMarketingRouting(
      { isTemplate: true, isMarketingTemplate: true, senderPhoneId: 'P1' },
      send
    );

    expect(send).toHaveBeenCalledWith(options);
    expect(routed.endpoint).toBe('marketing_messages');
  });

  it('sends anything else the ordinary way', async () => {
    const send = jest.fn().mockResolvedValue(ok);

    const routed = await sendWithMarketingRouting(
      { isTemplate: true, isMarketingTemplate: false, senderPhoneId: 'P1' },
      send
    );

    expect(send).toHaveBeenCalledWith(null);
    expect(routed).toMatchObject({ endpoint: 'cloud_api', fellBack: false });
  });

  it('resends once through the marketing endpoint when Meta refuses /messages for it', async () => {
    const send = jest.fn().mockResolvedValueOnce(refused('131063')).mockResolvedValueOnce(ok);

    const routed = await sendWithMarketingRouting(
      { isTemplate: true, isMarketingTemplate: false, senderPhoneId: 'P1' },
      send
    );

    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0][0]).toBeNull();
    expect(send.mock.calls[1][0]).toEqual(options);
    expect(routed).toMatchObject({ endpoint: 'marketing_messages', fellBack: true, result: ok });
  });

  it('spares the next minute’s marketing the refusal', async () => {
    const send = jest.fn().mockResolvedValueOnce(refused('131063')).mockResolvedValue(ok);
    const marketing = { isTemplate: true, isMarketingTemplate: true, senderPhoneId: 'P1' };

    await sendWithMarketingRouting(marketing, send);
    await sendWithMarketingRouting(marketing, send);

    // Refused, resent, then straight to the marketing endpoint
    expect(send.mock.calls.map(([to]) => to)).toEqual([null, options, options]);
  });

  it('goes back to /messages for a template Meta has since filed as utility', async () => {
    getWaSettingsMock.mockResolvedValue(routing(true));
    const send = jest.fn().mockResolvedValueOnce(refused('134100')).mockResolvedValueOnce(ok);

    const routed = await sendWithMarketingRouting(
      { isTemplate: true, isMarketingTemplate: true, senderPhoneId: 'P1' },
      send
    );

    expect(send.mock.calls.map(([to]) => to)).toEqual([options, null]);
    expect(routed).toMatchObject({ endpoint: 'cloud_api', fellBack: false, result: ok });
  });

  it('does not retry a refusal that has nothing to do with the endpoint', async () => {
    const send = jest.fn().mockResolvedValue(refused('131026'));

    const routed = await sendWithMarketingRouting(
      { isTemplate: true, isMarketingTemplate: false, senderPhoneId: 'P1' },
      send
    );

    expect(send).toHaveBeenCalledTimes(1);
    expect(routed.fellBack).toBe(false);
  });

  it('never resends what already went through the marketing endpoint', async () => {
    getWaSettingsMock.mockResolvedValue(routing(true));
    const send = jest.fn().mockResolvedValue(refused('131063'));

    await sendWithMarketingRouting(
      { isTemplate: true, isMarketingTemplate: true, senderPhoneId: 'P1' },
      send
    );

    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe('setCloudApiMarketingDisabled', () => {
  const at = (status: string | null) =>
    graphRequestMock.mockImplementation(async ({ method, query }) =>
      method === 'POST'
        ? { success: true }
        : query.fields === 'marketing_messages_onboarding_status'
          ? { marketing_messages_onboarding_status: status }
          : {}
    );
  const writes = () =>
    graphRequestMock.mock.calls.map((c) => c[0]).filter((r) => r.method === 'POST');

  beforeEach(() => {
    getWaSettingsMock.mockResolvedValue({ mmRouteMarketing: false });
    prismaMock.waChannel.updateMany.mockResolvedValue({ count: 1 });
    channelWithTokenMock.mockResolvedValue({
      channel: { id: 'ch1', wabaId: 'WABA1', phoneNumberId: 'P1' },
      token: 'tok',
    });
  });

  it('blocks marketing on the ordinary endpoint for an onboarded account', async () => {
    at('ONBOARDED');
    await setCloudApiMarketingDisabled(undefined, true);

    expect(writes()).toEqual([
      expect.objectContaining({
        path: 'WABA1',
        body: { disable_marketing_messages_on_cloud_api: true },
      }),
    ]);
  });

  it.each([
    ['not onboarded: nothing would be left to send marketing through', 'ELIGIBLE'],
    ['not known to be: Meta didn’t say', null],
  ])('refuses while the account is %s', async (_why, status) => {
    at(status);
    await expect(setCloudApiMarketingDisabled(undefined, true)).rejects.toMatchObject({
      statusCode: 409,
      code: 'WA_MM_NOT_ONBOARDED',
    });
    expect(writes()).toEqual([]);
  });

  it('always allows it again', async () => {
    at('ELIGIBLE');
    await setCloudApiMarketingDisabled(undefined, false);

    expect(writes()).toEqual([
      expect.objectContaining({ body: { disable_marketing_messages_on_cloud_api: false } }),
    ]);
  });
});

describe('updateTemplateOptimization', () => {
  beforeEach(() => {
    prismaMock.waTemplate.findUnique.mockResolvedValue({
      id: 't1',
      metaId: 'M1',
      category: 'MARKETING',
    });
    prismaMock.waTemplate.update.mockResolvedValue({});
    channelWithTokenMock.mockResolvedValue({
      channel: { id: 'ch1', wabaId: 'WABA1', phoneNumberId: 'P1' },
      token: 'tok',
    });
    graphRequestMock.mockResolvedValue({});
  });

  const writes = () =>
    graphRequestMock.mock.calls.map((c) => c[0]).filter((r) => r.method === 'POST');

  it('refuses a template that is not marketing, and asks Meta nothing', async () => {
    prismaMock.waTemplate.findUnique.mockResolvedValue({
      id: 't1',
      metaId: 'M1',
      category: 'UTILITY',
    });

    await expect(updateTemplateOptimization('t1', { ttlSeconds: 86_400 })).rejects.toMatchObject({
      code: 'WA_TEMPLATE_NOT_MARKETING',
    });
    expect(graphRequestMock).not.toHaveBeenCalled();
  });

  it('returns to rate-card pricing in a request of its own', async () => {
    await updateTemplateOptimization('t1', { maxPrice: null, ttlSeconds: 86_400 });

    expect(writes()).toEqual([
      expect.objectContaining({
        path: 'M1',
        body: { optimization_spec: { bid_amount: null, bid_strategy: null } },
      }),
      expect.objectContaining({ path: 'M1', body: { message_send_ttl_seconds: 86_400 } }),
    ]);
  });

  it('sets a maximum price with the bid-cap strategy, beside the creative choices', async () => {
    await updateTemplateOptimization('t1', {
      maxPrice: { bidAmountMinor: 12_500, countryMultipliers: { IN: 1.2 } },
      creativeFeatures: { image_touchups: 'OPT_IN' },
    });

    expect(writes()).toEqual([
      expect.objectContaining({
        path: 'M1',
        body: {
          degrees_of_freedom_spec: {
            creative_features_spec: { image_touchups: { enroll_status: 'OPT_IN' } },
          },
          optimization_spec: {
            bid_amount: 12_500,
            bid_strategy: 'LOWEST_COST_WITH_BID_CAP',
            bid_country_multiplier_overrides: { IN: 1.2 },
          },
        },
      }),
    ]);
  });
});

describe('pointFigures', () => {
  it('reads plain figures by name and list entries by name and type', () => {
    expect(
      pointFigures({
        template_id: '1',
        start: 1,
        end: 2,
        sent: 100,
        delivered: '90',
        website_purchases: 3,
        cost: [
          { type: 'amount_spent', value: 12.5 },
          { type: 'cost_per_delivered', value: 0.14 },
        ],
        clicked: [
          { type: 'url_button', count: 10 },
          { type: 'unique_url_button', count: 8 },
        ],
      })
    ).toEqual({
      sent: 100,
      delivered: 90,
      website_purchases: 3,
      'cost.amount_spent': 12.5,
      'cost.cost_per_delivered': 0.14,
      'clicked.url_button': 10,
      'clicked.unique_url_button': 8,
    });
  });
});
