/**
 * Which of Meta's two endpoints Hire Adda's own WhatsApp messages take (26 Dec
 * 2026). WhatsApp settings can block marketing templates on the ordinary one,
 * and the app's messages only ever went there: turning that on for a campaign
 * would have stopped the job alerts and the welcome message.
 *
 * The worker, the routing and the sender are the real ones; only Meta, the
 * database and the queue are stand-ins.
 */
const prismaMock = {
  waChannel: { findUnique: jest.fn() },
  waTemplate: { findUnique: jest.fn() },
};
jest.mock('../../config/prisma', () => ({ prisma: prismaMock }));
jest.mock('../../config/env', () => ({
  env: {
    BULLMQ_WHATSAPP_CONCURRENCY: '2',
    META_WHATSAPP_API_VERSION: 'v24.0',
    META_WHATSAPP_PHONE_ID: 'PHONE1',
    META_WHATSAPP_TOKEN: 'token',
  },
}));
jest.mock('../../config/redis', () => ({ redis: {} }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../config/feature-flags', () => ({ isFeatureEnabled: async () => true }));
const getWaSettingsMock = jest.fn();
jest.mock('../../services/whatsapp-settings.service', () => ({ getWaSettings: getWaSettingsMock }));
jest.mock('../../services/whatsapp-channel.service', () => ({ getChannelAccessToken: jest.fn() }));
jest.mock('../../services/whatsapp-graph', () => ({ graphRequest: jest.fn() }));
jest.mock('../../services/whatsapp-waba', () => ({
  templateWaba: jest.fn(),
  wabaAccess: jest.fn(),
}));
jest.mock('../../utils/whatsapp-realtime', () => ({ emitWa: jest.fn() }));
const counted = { sends: jest.fn(), fallbacks: jest.fn(), notices: jest.fn() };
jest.mock('../../utils/whatsapp-metrics', () => ({
  waMarketingSendsTotal: { inc: (labels: unknown) => counted.sends(labels) },
  waMarketingFallbackTotal: { inc: (labels: unknown) => counted.fallbacks(labels) },
  waNoticeSendsTotal: { inc: (labels: unknown) => counted.notices(labels) },
}));
jest.mock('../../utils/trace-propagation', () => ({
  withExtractedContext: (_carrier: unknown, _name: string, _kind: unknown, fn: () => unknown) =>
    fn(),
  SpanKind: { CONSUMER: 'consumer' },
}));
jest.mock('../whatsapp.queue', () => ({ WHATSAPP_QUEUE_NAME: 'whatsapp-queue' }));
type Processor = (job: { id: string; name: string; data: unknown }) => Promise<unknown>;
let mockProcessor: Processor | undefined;
jest.mock('../audited-worker', () => ({
  Worker: jest.fn().mockImplementation((_name: string, processor: Processor) => {
    mockProcessor = processor;
    return { on: jest.fn() };
  }),
}));
jest.mock('bullmq', () => ({
  UnrecoverableError: class UnrecoverableError extends Error {},
}));

import { createWhatsappWorker } from '../whatsapp.worker';
import { invalidateMarketingRouteCache } from '../../services/whatsapp-marketing-messages.service';

const send = (templateName: string) =>
  mockProcessor!({
    id: 'job-1',
    name: 'send-whatsapp',
    data: { to: '+919800000001', templateName },
  });

/** Where each message went at Meta, in order */
const fetchMock = jest.fn();
const asked = () =>
  fetchMock.mock.calls.map(([url]) => String(url).replace('https://graph.facebook.com/v24.0', ''));
const bodyOf = (call: number) => JSON.parse(fetchMock.mock.calls[call][1].body);
const accepted = { ok: true, status: 200, json: async () => ({ messages: [{ id: 'wamid.1' }] }) };
const refused = (code: number) => ({
  ok: false,
  status: 400,
  json: async () => ({ error: { code } }),
});

const ORDINARY = '/PHONE1/messages';
const MARKETING = '/PHONE1/marketing_messages';
const realFetch = global.fetch;

beforeAll(() => {
  global.fetch = fetchMock as unknown as typeof fetch;
  createWhatsappWorker();
});
afterAll(() => {
  global.fetch = realFetch;
});

/** The two switches in WhatsApp settings, and what Meta files each template as */
const settings = (on: { blocked?: boolean; campaignsRouted?: boolean } = {}) => {
  prismaMock.waChannel.findUnique.mockResolvedValue({
    mmCloudApiMarketingDisabled: on.blocked ?? false,
  });
  getWaSettingsMock.mockResolvedValue({
    mmRouteMarketing: on.campaignsRouted ?? false,
    mmProductPolicy: 'CLOUD_API_FALLBACK',
    mmActivitySharing: null,
  });
};
const FILED: Record<string, string> = { job_alert: 'MARKETING', auth_otp: 'AUTHENTICATION' };

beforeEach(() => {
  jest.clearAllMocks();
  invalidateMarketingRouteCache();
  settings();
  prismaMock.waTemplate.findUnique.mockImplementation(async ({ where }) => {
    const category = FILED[where.name_language.name];
    return category ? { category } : null;
  });
  fetchMock.mockReset().mockResolvedValue(accepted);
});

it('goes the ordinary way on an ordinary day, exactly as before', async () => {
  await expect(send('job_alert')).resolves.toEqual({ sent: true });

  expect(asked()).toEqual([ORDINARY]);
  expect(bodyOf(0)).toEqual({
    messaging_product: 'whatsapp',
    to: '919800000001',
    type: 'template',
    biz_opaque_callback_data: 'notice:v1:job_alert',
    template: { name: 'job_alert', language: { code: 'en' }, components: [] },
  });
  expect(prismaMock.waTemplate.findUnique).not.toHaveBeenCalled();
  expect(counted.sends).not.toHaveBeenCalled();
});

it('stays there when only the campaigns were moved to the marketing endpoint', async () => {
  settings({ campaignsRouted: true });
  await send('job_alert');

  expect(asked()).toEqual([ORDINARY]);
});

it('still delivers with marketing blocked: marketing one way, codes the other', async () => {
  settings({ blocked: true });
  await expect(send('job_alert')).resolves.toEqual({ sent: true });
  await expect(send('auth_otp')).resolves.toEqual({ sent: true });

  expect(asked()).toEqual([MARKETING, ORDINARY]);
  expect(bodyOf(0)).toMatchObject({
    recipient_type: 'individual',
    product_policy: 'CLOUD_API_FALLBACK',
    // Kept, so a delivery failure still names the message
    biz_opaque_callback_data: 'notice:v1:job_alert',
  });
  expect(bodyOf(1)).not.toHaveProperty('product_policy');
  expect(counted.sends.mock.calls).toEqual([[{ endpoint: 'marketing_messages', result: 'ok' }]]);
});

it('goes again the other way when Meta blocked it before we knew, then straight there', async () => {
  fetchMock.mockResolvedValueOnce(refused(131063));
  await expect(send('job_alert')).resolves.toEqual({ sent: true });
  await expect(send('job_alert')).resolves.toEqual({ sent: true });

  expect(asked()).toEqual([ORDINARY, MARKETING, MARKETING]);
  expect(counted.fallbacks.mock.calls).toEqual([[{ result: 'ok' }]]);
  expect(counted.notices).toHaveBeenLastCalledWith({ template: 'job_alert', result: 'sent' });
});

it('goes back the ordinary way when Meta has since filed the template as utility', async () => {
  settings({ blocked: true });
  fetchMock.mockResolvedValueOnce(refused(134100));
  await expect(send('job_alert')).resolves.toEqual({ sent: true });

  expect(asked()).toEqual([MARKETING, ORDINARY]);
});

it('fails once, for good, on a refusal that has nothing to do with the endpoint', async () => {
  settings({ blocked: true });
  fetchMock.mockResolvedValue(refused(131026));
  const failure = await send('job_alert').catch((e: unknown) => e as Error);

  expect(asked()).toEqual([MARKETING]);
  expect((failure as Error).constructor.name).toBe('UnrecoverableError');
  expect((failure as Error).message).toBe('WhatsApp API 400: {"error":{"code":131026}}');
  expect(counted.sends.mock.calls).toEqual([[{ endpoint: 'marketing_messages', result: 'error' }]]);
  expect(counted.notices).toHaveBeenLastCalledWith({ template: 'job_alert', result: 'failed' });
});
