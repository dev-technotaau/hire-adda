/**
 * The console's two lists of WhatsApp templates (26 Dec 2026): the ones Hire
 * Adda sends itself, which can be looked at but not edited or deleted, and
 * everything staff make. The app and the campaigns share one WhatsApp account,
 * so before this a wrong click on the Templates page could delete the sign-in
 * code message for everyone.
 */
const prismaMock = {
  waTemplate: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    count: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  },
  waCampaign: { count: jest.fn() },
  waKeywordRule: { count: jest.fn() },
  waCampaignStep: { count: jest.fn() },
  waScheduledMessage: { count: jest.fn() },
  waCampaignVariant: { count: jest.fn() },
  waCampaignTemplate: { count: jest.fn() },
};
jest.mock('../../config/prisma', () => ({ prisma: prismaMock }));
jest.mock('../../config/env', () => ({
  env: {
    META_WHATSAPP_API_VERSION: 'v24.0',
    META_WHATSAPP_WABA_ID: 'WABA1',
    META_WHATSAPP_TOKEN: 'token',
  },
}));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../whatsapp.service', () => ({ graphVersion: () => 'v24.0' }));
jest.mock('../whatsapp-channel.service', () => ({ fetchNodeHealthStatus: jest.fn() }));
jest.mock('../whatsapp-graph', () => ({ graphRequest: jest.fn() }));
jest.mock('../whatsapp-waba', () => ({ templateWaba: jest.fn(), wabaAccess: jest.fn() }));
jest.mock('../whatsapp-settings.service', () => ({ getWaSettings: jest.fn() }));
jest.mock('../../config/redis', () => ({ redis: { get: jest.fn(), set: jest.fn() } }));
jest.mock('../../utils/whatsapp-realtime', () => ({ emitWa: jest.fn() }));

import { deleteTemplate, editTemplate, listTemplates } from '../whatsapp-template.service';
import { updateTemplateOptimization } from '../whatsapp-marketing-messages.service';
import { graphRequest } from '../whatsapp-graph';
import { PLATFORM_WHATSAPP_TEMPLATES } from '../../templates/whatsapp/platform-templates';

const PLATFORM = { name: { in: [...PLATFORM_WHATSAPP_TEMPLATES] }, language: 'en' };
const row = (over: Record<string, unknown> = {}) => ({
  id: 't1',
  metaId: 'M1',
  name: 'job_alert',
  language: 'en',
  category: 'MARKETING',
  status: 'APPROVED',
  ...over,
});

const fetchMock = jest.fn();
const realFetch = global.fetch;
beforeAll(() => {
  global.fetch = fetchMock as unknown as typeof fetch;
});
afterAll(() => {
  global.fetch = realFetch;
});

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.waTemplate.findMany.mockResolvedValue([]);
  for (const table of [
    prismaMock.waCampaign,
    prismaMock.waKeywordRule,
    prismaMock.waCampaignStep,
    prismaMock.waScheduledMessage,
    prismaMock.waCampaignVariant,
    prismaMock.waCampaignTemplate,
  ]) {
    table.count.mockResolvedValue(0);
  }
  // The platform's count is asked for first, then everything else's
  prismaMock.waTemplate.count.mockResolvedValueOnce(73).mockResolvedValueOnce(4);
  prismaMock.waTemplate.delete.mockResolvedValue({});
  prismaMock.waTemplate.update.mockImplementation(({ data }) => ({ ...row(), ...data }));
  fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ success: true }) });
});

describe('listTemplates', () => {
  it('opens the platform’s own list, with the total of that list and both counts', async () => {
    prismaMock.waTemplate.findMany.mockResolvedValue([row()]);

    const res = await listTemplates({ kind: 'platform', limit: 20 });

    expect(prismaMock.waTemplate.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { AND: [{}, PLATFORM] }, take: 20 })
    );
    expect(res).toMatchObject({
      total: 73,
      totalPages: 4,
      counts: { platform: 73, other: 4 },
      items: [{ name: 'job_alert', platform: true }],
    });
  });

  it('keeps the filters in both lists and both counts', async () => {
    const filters = { status: 'REJECTED', q: 'offer' } as const;
    const chosen = { status: 'REJECTED', name: { contains: 'offer', mode: 'insensitive' } };

    const res = await listTemplates({ ...filters, kind: 'other' });

    const others = { AND: [chosen, { NOT: PLATFORM }] };
    expect(prismaMock.waTemplate.findMany.mock.calls[0][0].where).toEqual(others);
    expect(prismaMock.waTemplate.count.mock.calls.map(([q]) => q.where)).toEqual([
      { AND: [chosen, PLATFORM] },
      others,
    ]);
    expect(res.total).toBe(4);
  });

  it('gives the pickers every template, each saying whose it is', async () => {
    prismaMock.waTemplate.findMany.mockResolvedValue([
      row(),
      row({ id: 't2', language: 'hi' }),
      row({ id: 't3', name: 'diwali_offer' }),
    ]);

    const res = await listTemplates({ status: 'APPROVED' });

    expect(prismaMock.waTemplate.findMany.mock.calls[0][0].where).toEqual({ status: 'APPROVED' });
    expect(res.total).toBe(77);
    expect(res.items.map((t) => [t.name, t.language, t.platform])).toEqual([
      ['job_alert', 'en', true],
      ['job_alert', 'hi', false],
      ['diwali_offer', 'en', false],
    ]);
  });
});

describe('a template Hire Adda sends itself', () => {
  beforeEach(() => prismaMock.waTemplate.findUnique.mockResolvedValue(row()));

  it.each([
    ['deleted', () => deleteTemplate('t1')],
    ['edited', () => editTemplate('t1', { components: [] })],
    ['given other price or creative settings', () => updateTemplateOptimization('t1', {})],
  ])('can’t be %s, and Meta is asked nothing', async (_change, act) => {
    await expect(act()).rejects.toMatchObject({ code: 'WA_TEMPLATE_PLATFORM', statusCode: 409 });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(graphRequest).not.toHaveBeenCalled();
    expect(prismaMock.waTemplate.delete).not.toHaveBeenCalled();
    expect(prismaMock.waTemplate.update).not.toHaveBeenCalled();
  });

  it('can be thrown away while it is only a draft here', async () => {
    prismaMock.waTemplate.findUnique.mockResolvedValue(row({ metaId: null, status: 'LOCAL' }));

    await expect(deleteTemplate('t1')).resolves.toMatchObject({ deleted: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('every other template', () => {
  it.each([
    ['one made for a campaign', row({ name: 'diwali_offer' })],
    ['a copy of the platform’s in another language', row({ language: 'hi' })],
  ])('is deleted at Meta and here: %s', async (_which, tpl) => {
    prismaMock.waTemplate.findUnique.mockResolvedValue(tpl);

    await expect(deleteTemplate('t1')).resolves.toMatchObject({ deleted: true, name: tpl.name });

    // By its id as well as its name: a name alone removes it in every language
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain(`?hsm_id=M1&name=${tpl.name}`);
    expect(init.method).toBe('DELETE');
    expect(prismaMock.waTemplate.delete).toHaveBeenCalledWith({ where: { id: 't1' } });
  });

  it('is edited and goes back to Meta for review', async () => {
    prismaMock.waTemplate.findUnique.mockResolvedValue(row({ name: 'diwali_offer' }));

    await expect(editTemplate('t1', { components: [] })).resolves.toMatchObject({
      status: 'PENDING',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
