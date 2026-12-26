/**
 * The reviewers' list (26 Dec 2026): cases about the same companies are one
 * row, in the order their first case would have, and pages count the rows.
 */
import { IntegrityStore, SETTINGS } from './support/integrity-store';

let store = new IntegrityStore();
const db: Record<string, unknown> = {};
jest.mock('../../config/prisma', () => {
  const client = new Proxy({}, { get: (_t, key: string) => db[key] });
  return { __esModule: true, default: client, prisma: client };
});
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../company-integrity-settings.service', () => ({
  getIntegritySettings: async () => SETTINGS,
}));

import { listCasesQuerySchema } from '../../schemas/company-integrity.schema';
import { createManualCase, listCaseGroups } from '../company-integrity-admin.service';

const list = (query: Record<string, string> = {}) =>
  listCaseGroups(listCasesQuerySchema.parse({ grouped: '1', ...query }));
const brief = (page: Awaited<ReturnType<typeof list>>) =>
  page.items.map((g) => [g.main.id, g.companies, g.cases.map((c) => c.reference).join(' ')]);

beforeEach(() => {
  store = new IntegrityStore();
  Object.assign(db, store.client());
  for (const id of ['kavi', 'kavi2', 'kavi3', 'orbit', 'orbit2', 'solo']) store.company(id);
  store.case('orbit2', 'orbit'); // INT-1
  store.case('kavi2', 'kavi'); // INT-2
  store.case('solo', null, { kind: 'REPORT', source: 'REPORT' }); // INT-3
  store.case('kavi3', 'kavi2'); // INT-4
  store.case('kavi3', null, { kind: 'REPORT', source: 'REPORT' }); // INT-5
});

it('is one row for what shares a company, directly or through another', async () => {
  const page = await list();
  expect(brief(page)).toEqual([
    ['orbit', 2, 'INT-1'],
    ['kavi', 3, 'INT-2 INT-4 INT-5'],
    ['solo', 1, 'INT-3'],
  ]);
  expect(page).toMatchObject({ total: 3, cases: 5, partial: false, pages: 1 });
});

it('measures the others against the verified one, else the oldest', async () => {
  const third = store.companies.find((c) => c.id === 'kavi3')!;
  third.isVerified = true;
  expect(brief(await list())[1][0]).toBe('kavi3');
  // A restricted one is no measure for anyone
  third.integrityStatus = 'RESTRICTED';
  expect(brief(await list())[1][0]).toBe('kavi');
});

it('pages through the rows, not the cases', async () => {
  const second = await list({ page: '2', limit: '2' });
  expect(brief(second)).toEqual([['solo', 1, 'INT-3']]);
  expect(second).toMatchObject({ total: 3, pages: 2, page: 2 });
});

it('groups only what the filters let through', async () => {
  store.cases.find((c) => c.reference === 'INT-4')!.status = 'DISMISSED';
  expect(brief(await list())).toEqual([
    ['orbit', 2, 'INT-1'],
    ['kavi', 2, 'INT-2'],
    ['solo', 1, 'INT-3'],
    ['kavi3', 1, 'INT-5'],
  ]);
  expect(brief(await list({ status: 'DISMISSED' }))).toEqual([['kavi2', 2, 'INT-4']]);
});

it('takes every size the pager offers, and still lists cases one by one for an older page', () => {
  expect(listCasesQuerySchema.parse({ limit: '200' })).toMatchObject({
    limit: 200,
    grouped: false,
  });
  expect(listCasesQuerySchema.parse({ grouped: '1' }).grouped).toBe(true);
});

it('a case opened by hand for a pair that has one is a note on it, either way round', async () => {
  const input = {
    subjectCompanyId: 'orbit',
    matchedCompanyId: 'orbit2',
    kind: 'DUPLICATE' as const,
    severity: 'HIGH' as const,
    note: 'Same office address',
  };
  expect(await createManualCase(input, 'reviewer')).toEqual({ id: 'case-1', created: false });
  expect(store.cases).toHaveLength(5);
  expect(store.events.at(-1)).toMatchObject({
    caseId: 'case-1',
    type: 'NOTE',
    actorId: 'reviewer',
  });
});
