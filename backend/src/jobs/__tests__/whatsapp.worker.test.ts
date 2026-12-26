/**
 * The WhatsApp codes and notices the app sends itself (6 Dec 2026): each send
 * carries its notice tag (utils/whatsapp-notice-tag), so Meta's delivery
 * callbacks name the template and the account, and each result is counted.
 */

const mockSend = jest.fn();
jest.mock('../../services/whatsapp.service', () => ({
  sendWhatsAppMessage: (...args: unknown[]) => mockSend(...args),
  WhatsappApiError: class WhatsappApiError extends Error {},
}));
// Which endpoint a notice takes has its own test (whatsapp-notice-routing)
jest.mock('../../services/whatsapp-marketing-messages.service', () => ({
  sendNoticeWithRouting: async (_notice: unknown, send: (marketing: null) => unknown) => ({
    result: await send(null),
    endpoint: 'cloud_api',
    fellBack: false,
  }),
}));
const mockSends = { inc: jest.fn() };
jest.mock('../../utils/whatsapp-metrics', () => ({ waNoticeSendsTotal: mockSends }));
jest.mock('../../config/redis', () => ({ redis: {} }));
jest.mock('../../config/env', () => ({ env: { BULLMQ_WHATSAPP_CONCURRENCY: '2' } }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../utils/trace-propagation', () => ({
  withExtractedContext: (_carrier: unknown, _name: string, _kind: unknown, fn: () => unknown) =>
    fn(),
  SpanKind: { CONSUMER: 'consumer' },
}));
jest.mock('../whatsapp.queue', () => ({ WHATSAPP_QUEUE_NAME: 'whatsapp-queue' }));

type Processor = (job: {
  id: string;
  name: string;
  data: Record<string, unknown>;
}) => Promise<unknown>;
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

const USER = '0b8f6a0e-6c1f-4b6e-9d55-0d6f2f1f7a10';
const COMPONENTS = [{ type: 'body', parameters: [{ type: 'text', text: '482915' }] }];

const run = (data: Record<string, unknown>) =>
  (mockProcessor as Processor)({ id: 'job-1', name: 'send-whatsapp', data });

beforeAll(() => {
  createWhatsappWorker();
});

beforeEach(() => {
  jest.clearAllMocks();
});

describe('a WhatsApp code or notice', () => {
  it('goes with its notice tag, naming the account, and is counted sent', async () => {
    mockSend.mockResolvedValue(true);
    await expect(
      run({ to: '+919800000001', templateName: 'auth_otp', components: COMPONENTS, userId: USER })
    ).resolves.toEqual({ sent: true });
    expect(mockSend).toHaveBeenCalledWith(
      '+919800000001',
      'auth_otp',
      'en',
      COMPONENTS,
      `notice:v1:auth_otp:${USER}`,
      null
    );
    expect(mockSends.inc).toHaveBeenCalledWith({ template: 'auth_otp', result: 'sent' });
  });

  it('carries the template alone when no account is named', async () => {
    mockSend.mockResolvedValue(true);
    await run({ to: '+919800000001', templateName: 'welcome_message', params: ['Asha'] });
    expect(mockSend.mock.calls[0][4]).toBe('notice:v1:welcome_message');
  });

  it('is counted skipped when WhatsApp is off or not set up', async () => {
    mockSend.mockResolvedValue(false);
    await expect(run({ to: '+919800000001', templateName: 'auth_otp' })).resolves.toEqual({
      sent: false,
    });
    expect(mockSends.inc).toHaveBeenCalledWith({ template: 'auth_otp', result: 'skipped' });
  });

  it('is counted failed when Meta refuses it, and a 4xx is not retried', async () => {
    mockSend.mockRejectedValue(new Error('WhatsApp API 400: {"error":{"code":132000}}'));
    const failure = await run({ to: '+919800000001', templateName: 'auth_otp' }).catch(
      (err: unknown) => err
    );
    expect((failure as Error).constructor.name).toBe('UnrecoverableError');
    expect(mockSends.inc).toHaveBeenCalledWith({ template: 'auth_otp', result: 'failed' });
  });

  it('is counted under "other" when its template name isn’t one Meta would accept', async () => {
    mockSend.mockResolvedValue(true);
    await run({ to: '+919800000001', templateName: 'Not A Template' });
    expect(mockSend.mock.calls[0][4]).toBeNull();
    expect(mockSends.inc).toHaveBeenCalledWith({ template: 'other', result: 'sent' });
  });
});
