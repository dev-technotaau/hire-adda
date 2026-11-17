/**
 * Tests for the Flows page's management and tracking
 * (src/services/whatsapp-flow.service.ts): editing a flow's settings on Meta,
 * duplicating it as a new draft, the design the editor opens, analytics (sends,
 * exact completion by token, the daily trend, Meta's health status) and the
 * submission that finds its flow through the send that carried its token.
 *
 * Prisma and Graph (global fetch) are mocked; the routes Meta answers are
 * matched by path.
 */

const prismaMock = {
  waFlow: { findUnique: jest.fn(), create: jest.fn(), update: jest.fn() },
  waMessage: { groupBy: jest.fn(), findFirst: jest.fn() },
  waFlowResponse: { count: jest.fn(), findFirst: jest.fn(), create: jest.fn() },
  $queryRaw: jest.fn(),
};
jest.mock('../../config/prisma', () => ({ prisma: prismaMock }));

jest.mock('../../config/env', () => ({
  env: {
    META_WHATSAPP_WABA_ID: 'waba1',
    META_WHATSAPP_TOKEN: 'token',
    META_WHATSAPP_API_VERSION: 'v22.0',
  },
}));

jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

// The template service is only asked to read its own token format
jest.mock('../whatsapp-template.service', () => ({
  metaFlowIdFromToken: (t: string | null) => (t?.startsWith('watpl1.') ? t.split('.')[1] : null),
}));
jest.mock('../whatsapp-flow-sources/token', () => ({ readFlowToken: () => null }));

const endpointStatsMock = jest.fn();
jest.mock('../whatsapp-flow-endpoint-stats', () => ({ flowEndpointStats: endpointStatsMock }));

// A ready-made form (the real ones and their designs are tested in
// whatsapp-flow-sources/__tests__; loading them here would start their search client)
jest.mock('../whatsapp-flow-sources', () => ({
  dataSourceFor: (key: string) =>
    key === 'job_finder'
      ? {
          key: 'job_finder',
          defaultName: 'Find a job',
          categories: ['OTHER'],
          flowJson: () => ({
            version: '7.0',
            data_api_version: '3.0',
            routing_model: {},
            screens: [],
          }),
        }
      : null,
}));

import {
  cloneFlow,
  createFlowFromSource,
  getFlowAnalytics,
  getFlowDesign,
  recordFlowResponse,
  updateFlowJson,
  updateFlowMeta,
} from '../whatsapp-flow.service';

/** A stored flow, as getFlow returns it. */
const flowRow = (over: Record<string, unknown> = {}) => ({
  id: 'f1',
  metaId: 'M1',
  name: 'Booking',
  status: 'DRAFT',
  categories: ['APPOINTMENT_BOOKING'],
  endpointUri: null as string | null,
  dataSource: null as string | null,
  flowJson: null as unknown,
  validationErrors: null as unknown,
  healthStatus: null as unknown,
  healthCheckedAt: null as Date | null,
  ...over,
});

const ok = (body: unknown) => ({ ok: true, json: async () => body });

/** Graph and asset-download answers, by URL. */
const fetchMock = jest.fn();
function meta(routes: Array<[RegExp, unknown]>) {
  fetchMock.mockImplementation(async (url: string) => {
    for (const [pattern, body] of routes) if (pattern.test(url)) return ok(body);
    return ok({});
  });
}
const calls = (pattern: RegExp) =>
  fetchMock.mock.calls.filter(([url]) => pattern.test(String(url)));
const bodyOf = (call: unknown[]) => JSON.parse(String((call[1] as { body?: string }).body));

beforeEach(() => {
  jest.clearAllMocks();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  meta([]);
  prismaMock.waFlow.findUnique.mockResolvedValue(flowRow());
  prismaMock.waFlow.update.mockImplementation(({ data }) =>
    Promise.resolve({ ...flowRow(), ...data })
  );
  prismaMock.waFlow.create.mockImplementation(({ data }) => Promise.resolve({ id: 'f2', ...data }));
  prismaMock.waMessage.groupBy.mockResolvedValue([]);
  prismaMock.waMessage.findFirst.mockResolvedValue(null);
  prismaMock.waFlowResponse.count.mockResolvedValue(0);
  prismaMock.waFlowResponse.findFirst.mockResolvedValue(null);
  prismaMock.waFlowResponse.create.mockResolvedValue({});
  prismaMock.$queryRaw.mockResolvedValue([]);
  endpointStatsMock.mockResolvedValue({ requests: 3 });
});

describe('updateFlowMeta', () => {
  it("changes the flow's settings on Meta and keeps what Meta reads back", async () => {
    meta([[/\/M1\?fields=/, { name: 'Bookings', status: 'DRAFT', categories: ['OTHER'] }]]);

    const saved = await updateFlowMeta('f1', { name: '  Bookings ', categories: ['OTHER'] });

    const [post] = calls(/\/M1$/);
    expect(bodyOf(post)).toEqual({ name: 'Bookings', categories: ['OTHER'] });
    expect(saved).toMatchObject({ name: 'Bookings', categories: ['OTHER'] });
  });

  it("refuses to move a ready-made form off Hire Adda's endpoint", async () => {
    prismaMock.waFlow.findUnique.mockResolvedValue(
      flowRow({ dataSource: 'job_finder', endpointUri: 'https://api.example/flows-data' })
    );

    await expect(
      updateFlowMeta('f1', { endpointUri: 'https://elsewhere.example/flows' })
    ).rejects.toMatchObject({ statusCode: 409, code: 'WA_FLOW_ENDPOINT_FIXED' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('cloneFlow', () => {
  it('asks Meta to copy the design into a new draft, the same form and endpoint', async () => {
    prismaMock.waFlow.findUnique.mockResolvedValue(
      flowRow({
        status: 'PUBLISHED',
        dataSource: 'job_finder',
        endpointUri: 'https://api.example/flows-data',
      })
    );
    meta([
      [/\/M1\?fields=json_version/, { json_version: '7.0' }],
      [/\/waba1\/flows$/, { id: 'M2' }],
    ]);

    await cloneFlow('f1', { name: 'Booking v2' });

    const [post] = calls(/\/waba1\/flows$/);
    expect(bodyOf(post)).toEqual({
      name: 'Booking v2',
      categories: ['APPOINTMENT_BOOKING'],
      clone_flow_id: 'M1',
      endpoint_uri: 'https://api.example/flows-data',
    });
    expect(prismaMock.waFlow.create.mock.calls[0][0].data).toMatchObject({
      metaId: 'M2',
      status: 'DRAFT',
      dataSource: 'job_finder',
    });
  });

  it('gives Meta no endpoint for a copy of a design below Flow JSON 3.0', async () => {
    prismaMock.waFlow.findUnique.mockResolvedValue(
      flowRow({ endpointUri: 'https://api.example/old' })
    );
    meta([
      [/\/M1\?fields=json_version/, { json_version: '2.1' }],
      [/\/waba1\/flows$/, { id: 'M3' }],
    ]);

    await cloneFlow('f1', { name: 'Old copy' });

    expect(bodyOf(calls(/\/waba1\/flows$/)[0])).not.toHaveProperty('endpoint_uri');
  });
});

describe('getFlowDesign', () => {
  it("opens a draft's design as Meta holds it now, with Meta's report on it", async () => {
    const design = { version: '7.0', screens: [{ id: 'START' }] };
    meta([
      [
        /\/M1\/assets/,
        { data: [{ asset_type: 'FLOW_JSON', download_url: 'https://cdn.example/f.json' }] },
      ],
      [/cdn\.example/, design],
      [/\/M1\?fields=validation_errors/, { validation_errors: [{ message: 'x' }] }],
    ]);

    const got = await getFlowDesign('f1');

    expect(got).toMatchObject({ flowJson: design, editable: true });
    expect(got.validationErrors).toEqual([{ message: 'x' }]);
    expect(prismaMock.waFlow.update.mock.calls[0][0].data).toMatchObject({ flowJson: design });
  });

  it('is not editable for a ready-made form, whose design comes with its code', async () => {
    prismaMock.waFlow.findUnique.mockResolvedValue(
      flowRow({ status: 'PUBLISHED', dataSource: 'job_finder', flowJson: { version: '7.0' } })
    );

    const got = await getFlowDesign('f1');

    expect(got.editable).toBe(false);
    // A published design can't change on Meta: nothing is fetched
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('getFlowAnalytics', () => {
  it('counts sends by status, completion by token, and asks Meta for its health', async () => {
    prismaMock.waMessage.groupBy.mockResolvedValue([
      { status: 'SENT', _count: { _all: 2 } },
      { status: 'DELIVERED', _count: { _all: 3 } },
      { status: 'READ', _count: { _all: 5 } },
      { status: 'FAILED', _count: { _all: 1 } },
    ]);
    const today = new Date().toISOString().slice(0, 10);
    prismaMock.$queryRaw
      // flowSendCounts, then the two daily series
      .mockResolvedValueOnce([{ flowMetaId: 'M1', sent: BigInt(10), completed: BigInt(4) }])
      .mockResolvedValueOnce([{ day: today, n: BigInt(10) }])
      .mockResolvedValueOnce([{ day: today, n: BigInt(6) }]);
    prismaMock.waFlowResponse.count.mockResolvedValue(6);
    meta([
      [
        /\/M1\?fields=health_status/,
        {
          health_status: {
            can_send_message: 'BLOCKED',
            entities: [
              {
                entity_type: 'FLOW',
                id: 'M1',
                can_send_message: 'BLOCKED',
                errors: [
                  {
                    error_code: 131000,
                    error_description: 'endpoint_uri: set the endpoint URI first',
                    possible_solution: 'Set it',
                  },
                ],
              },
            ],
          },
        },
      ],
    ]);

    const a = await getFlowAnalytics('f1', 30);

    expect(a).toMatchObject({
      sent: 10,
      delivered: 8,
      read: 5,
      failed: 1,
      completed: 4,
      submissions: 6,
      completionRate: 0.4,
      endpoint: null,
    });
    expect(a.daily.at(-1)).toEqual({ day: today, sent: 10, submissions: 6 });
    expect(a.health).toEqual({
      canSend: 'BLOCKED',
      entities: [
        {
          type: 'FLOW',
          id: 'M1',
          canSend: 'BLOCKED',
          errors: [
            {
              code: 131000,
              description: 'endpoint_uri: set the endpoint URI first',
              solution: 'Set it',
            },
          ],
        },
      ],
    });
    expect(prismaMock.waFlow.update.mock.calls[0][0].data.healthStatus).toEqual(a.health);
  });

  it('has no completion rate before anything was sent, and keeps the last health when Meta fails', async () => {
    prismaMock.waFlow.findUnique.mockResolvedValue(
      flowRow({ dataSource: 'job_finder', healthStatus: { canSend: 'AVAILABLE', entities: [] } })
    );
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ error: { message: 'down' } }) });

    const a = await getFlowAnalytics('f1', 7);

    expect(a.completionRate).toBeNull();
    expect(a.health).toEqual({ canSend: 'AVAILABLE', entities: [] });
    // A ready-made form also shows what our endpoint did for it
    expect(endpointStatsMock).toHaveBeenCalledWith('f1', 7);
    expect(a.endpoint).toEqual({ requests: 3 });
  });
});

describe('recordFlowResponse', () => {
  it('finds the flow through the send that carried a token we did not mint', async () => {
    prismaMock.waMessage.findFirst.mockResolvedValue({ flowMetaId: 'M9' });
    prismaMock.waFlow.findUnique.mockResolvedValue({ id: 'f9' });

    await recordFlowResponse({
      conversationId: 'c1',
      contactId: 'k1',
      messageId: 'm1',
      responseJson: { flow_token: 'operator-token', name: 'Asha' },
    });

    expect(prismaMock.waMessage.findFirst).toHaveBeenCalledWith({
      where: { flowToken: 'operator-token', direction: 'OUTBOUND' },
      select: { flowMetaId: true },
    });
    expect(prismaMock.waFlowResponse.create.mock.calls[0][0].data).toMatchObject({
      flowToken: 'operator-token',
      flowId: 'f9',
    });
  });
});

describe('updateFlowJson', () => {
  // Meta takes the design only as a file upload: as a JSON body it answered every
  // upload "An unknown error has occurred" (17 Nov 2026)
  it('uploads the design to Meta as a multipart file named flow.json', async () => {
    meta([[/\/M1\/assets/, { success: true, validation_errors: [] }]]);
    const design = { version: '7.0', screens: [] };

    await updateFlowJson('f1', design);

    const [call] = calls(/\/M1\/assets/);
    const init = call[1] as { method: string; headers: Record<string, string>; body: FormData };
    expect(init.method).toBe('POST');
    expect(init.body).toBeInstanceOf(FormData);
    // fetch writes the multipart boundary itself: no Content-Type of ours
    expect(init.headers['Content-Type']).toBeUndefined();
    expect(init.body.get('name')).toBe('flow.json');
    expect(init.body.get('asset_type')).toBe('FLOW_JSON');
    const file = init.body.get('file') as File;
    expect(file.name).toBe('flow.json');
    expect(file.type).toBe('application/json');
    expect(JSON.parse(await file.text())).toEqual(design);
    expect(prismaMock.waFlow.update.mock.calls[0][0].data).toMatchObject({ flowJson: design });
  });
});

describe('createFlowFromSource', () => {
  const { env } = jest.requireMock('../../config/env') as {
    env: Record<string, string | undefined>;
  };
  beforeEach(() => {
    env.WA_FLOW_PRIVATE_KEY = 'key';
    env.WEBHOOK_CALLBACK_URL = 'https://api.example.com/api/v1/webhooks';
  });
  afterEach(() => {
    delete env.WA_FLOW_PRIVATE_KEY;
    delete env.WEBHOOK_CALLBACK_URL;
  });

  it('says the draft was made when its design fails to upload, and how to finish it', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      /\/assets/.test(url)
        ? {
            ok: false,
            json: async () => ({ error: { message: 'An unknown error has occurred.', code: 1 } }),
          }
        : ok({ id: 'M2' })
    );
    prismaMock.waFlow.findUnique.mockResolvedValue(
      flowRow({ id: 'f2', metaId: 'M2', dataSource: 'job_finder' })
    );

    await expect(createFlowFromSource({ source: 'job_finder' })).rejects.toMatchObject({
      code: 'WA_FLOW_DESIGN_UPLOAD_FAILED',
      statusCode: 502,
      message: expect.stringContaining('Use "Upload design again" on the draft'),
    });
    // The draft stays, named as the form, for "Upload design again"
    expect(prismaMock.waFlow.create).toHaveBeenCalled();
    expect(prismaMock.waFlow.update.mock.calls[0][0]).toMatchObject({
      where: { id: 'f2' },
      data: { dataSource: 'job_finder' },
    });
  });

  it("uploads the form's own design to the new draft", async () => {
    meta([
      [/waba1\/flows/, { id: 'M2' }],
      [/\/M2\/assets/, { success: true, validation_errors: [] }],
    ]);
    prismaMock.waFlow.findUnique.mockResolvedValue(
      flowRow({ id: 'f2', metaId: 'M2', dataSource: 'job_finder' })
    );

    await createFlowFromSource({ source: 'job_finder' });

    const [upload] = calls(/\/M2\/assets/);
    const file = (upload[1] as { body: FormData }).body.get('file') as File;
    expect(JSON.parse(await file.text())).toMatchObject({ data_api_version: '3.0' });
  });
});
