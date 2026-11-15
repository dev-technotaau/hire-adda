/**
 * Tests for how a Meta refusal is classified (services/whatsapp-graph).
 *
 * Meta answers throttling with an HTTP 400 as readily as a request that can
 * never succeed, so a caller that retries (the Conversions API sender) has to
 * be told which is which. Taking the status alone dropped every throttled
 * conversion for good.
 */
jest.mock('../../config/env', () => ({ env: { META_WHATSAPP_API_VERSION: 'v21.0' } }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { graphRequest, isTransientMetaCode, type GraphError } from '../whatsapp-graph';

let fetchMock: jest.SpyInstance;

beforeEach(() => {
  fetchMock = jest.spyOn(globalThis, 'fetch');
});
afterEach(() => fetchMock.mockRestore());

function metaAnswers(status: number, error: Record<string, unknown>) {
  fetchMock.mockResolvedValue({ ok: false, status, json: async () => ({ error }) } as never);
}

async function refusal(): Promise<GraphError> {
  try {
    await graphRequest({ path: 'DS1/events', token: 'tok', method: 'POST', body: {} });
  } catch (e) {
    return e as GraphError;
  }
  throw new Error('expected a refusal');
}

describe('graphRequest refusals', () => {
  it('marks throttling answered with a 400 as worth retrying', async () => {
    metaAnswers(400, { code: 4, message: '(#4) Application request limit reached' });

    const e = await refusal();

    expect(e).toMatchObject({ statusCode: 400, metaCode: 4, transient: true });
  });

  it("takes Meta's own is_transient flag", async () => {
    metaAnswers(400, { code: 100, message: 'Temporary issue', is_transient: true });

    expect(await refusal()).toMatchObject({ statusCode: 400, transient: true });
  });

  it('marks an invalid request as final', async () => {
    metaAnswers(400, { code: 100, message: 'Invalid parameter' });

    expect(await refusal()).toMatchObject({ statusCode: 400, metaCode: 100, transient: false });
  });

  it('marks an unreachable Meta as worth retrying', async () => {
    fetchMock.mockRejectedValue(new Error('socket hang up'));

    expect(await refusal()).toMatchObject({ statusCode: 502, transient: true });
  });
});

describe('isTransientMetaCode', () => {
  it('knows the throttling and temporary codes, and the business use case range', () => {
    for (const code of [1, 2, 4, 17, 32, 341, 613, 130429, 80000, 80008]) {
      expect(isTransientMetaCode(code)).toBe(true);
    }
    for (const code of [10, 100, 190, 200, 131008, null]) {
      expect(isTransientMetaCode(code)).toBe(false);
    }
  });
});
