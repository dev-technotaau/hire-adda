/**
 * The nightly check (26 Dec 2026): one case per extra company, against the
 * oldest or verified one, and cases closed once nothing supports them. The
 * first test is what production looked like that day: seven open cases about
 * four sign-ups of one company.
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
const settings = { ...SETTINGS };
jest.mock('../company-integrity-settings.service', () => ({
  getIntegritySettings: async () => settings,
}));
const told = jest.fn(async (_notice: { title: string }) => undefined);
jest.mock('../company-integrity-notify', () => ({
  notifyIntegrityReviewers: (n: { title: string }) => told(n),
  sendIntegrityEmail: jest.fn(async () => undefined),
  tellUser: jest.fn(async () => undefined),
  tellUserOnWhatsapp: jest.fn(async () => undefined),
}));
jest.mock('../company-join-request.service', () => ({ expireJoinRequests: async () => 0 }));

import { runIntegritySweep } from '../company-integrity-sweep';

/** One night: the check, and the notices it sends in the background */
async function night() {
  told.mockClear();
  const result = await runIntegritySweep();
  await new Promise((resolve) => setTimeout(resolve, 5));
  return { ...result, notices: told.mock.calls.map(([n]) => n.title) };
}
const NEVER = { isEmailVerified: false, lastLoginAt: null };
const byReference = () => Object.fromEntries(store.cases.map((c) => [c.reference, c]));

beforeEach(() => {
  store = new IntegrityStore();
  Object.assign(db, store.client());
  settings.sweep = { enabled: true };
});

describe('four sign-ups of one company', () => {
  beforeEach(() => {
    store.company('first', { companyName: 'KAVI PVT LTD', website: 'https://kavi.example' });
    store.company('typo', { companyName: 'Kavi private limited', user: NEVER });
    store.company('third', { companyName: 'Kavi Private Limited' });
    store.company('fourth', { companyName: 'KAVI Pvt. Ltd.' });
    store.case('typo', 'first'); // INT-1
    store.case('third', 'first'); // INT-2
    store.case('third', 'typo'); // INT-3
    store.case('third', 'typo', { kind: 'SHARED_IDENTIFIER', reasonCodes: ['PAN'] }); // INT-4
    store.case('fourth', 'first'); // INT-5
    store.case('fourth', 'typo'); // INT-6
    store.case('fourth', 'third'); // INT-7
  });

  it('come down from seven cases to one for each extra company', async () => {
    const result = await night();
    expect(store.open()).toEqual(['fourth > first', 'third > first']);
    expect(result).toMatchObject({ pairs: 2, opened: 0, updated: 0, closed: 5, notices: [] });
    const cases = byReference();
    for (const r of ['INT-1', 'INT-3', 'INT-4', 'INT-6']) {
      expect(cases[r]).toMatchObject({ status: 'RESOLVED', resolution: 'NEVER_CONFIRMED' });
    }
    expect(cases['INT-7']).toMatchObject({
      status: 'RESOLVED',
      resolution: 'COVERED',
      decidedBy: null,
      decisionNote: 'The nightly check closed it: another case asks the same (INT-5).',
    });
    expect(store.events.filter((e) => e.type === 'RESOLVED')).toHaveLength(5);
  });

  it('stay that way every night after, without a notice', async () => {
    await night();
    const before = JSON.stringify(store.cases);
    for (let i = 0; i < 3; i++) {
      expect(await night()).toMatchObject({ opened: 0, updated: 0, closed: 0, notices: [] });
    }
    expect(JSON.stringify(store.cases)).toBe(before);
  });

  it('and a fifth adds one case and one notice, not four', async () => {
    await night();
    store.company('fifth', { companyName: 'Kavi Private Ltd' });
    const result = await night();
    expect(result).toMatchObject({ opened: 1, closed: 0 });
    expect(result.notices).toHaveLength(1);
    expect(store.open()).toContain('fifth > first');
  });

  it('the one that never confirmed has its case back once it does', async () => {
    await night();
    store.companies.find((c) => c.id === 'typo')!.user.isEmailVerified = true;
    const result = await night();
    expect(result).toMatchObject({ opened: 0, updated: 1 });
    expect(result.notices).toHaveLength(1);
    expect(byReference()['INT-1']).toMatchObject({ status: 'OPEN', resolution: null });
    expect(store.open()).toEqual(['fourth > first', 'third > first', 'typo > first']);
  });

  it('when the first is gone, the next oldest takes its place', async () => {
    await night();
    store.companies.find((c) => c.id === 'first')!.mergedIntoId = 'elsewhere';
    await night();
    expect(store.open()).toEqual(['fourth > third']);
    expect(byReference()['INT-7'].status).toBe('OPEN');
  });
});

describe('what the check never closes', () => {
  beforeEach(() => {
    store.company('a', { companyName: 'Alpha Foods' });
    store.company('b', { companyName: 'Beta Motors' });
  });
  const stays = async (over: Record<string, unknown>, after?: (id: string) => void) => {
    const c = store.case('b', 'a', over);
    after?.(c.id);
    await night();
    expect(c.status).toBe('OPEN');
  };

  it('a serious case', async () => {
    await stays({ severity: 'HIGH' });
    await stays({ kind: 'IMPERSONATION', severity: 'CRITICAL' });
  });
  it('one a reviewer wrote a note on', async () => {
    await stays({}, (id) => store.event(id, 'NOTE', 'reviewer'));
  });
  it("one a verified company's owner answered, one a person opened, and a report", async () => {
    await stays({ ownerResponse: 'KNOWN' });
    await stays({ kind: 'SHARED_IDENTIFIER', source: 'ADMIN', reasonCodes: ['ADMIN'] });
    await stays({ kind: 'REPORT', source: 'REPORT', reasonCodes: ['REPORT_DUPLICATE'] });
  });
  it('one about a company on hold', async () => {
    Object.assign(store.companies[1], { integrityStatus: 'UNDER_REVIEW', publicSearchable: false });
    await stays({});
  });
});

describe('a number corrected', () => {
  beforeEach(() => {
    store.company('a', { companyName: 'Alpha Foods', panNumber: 'AAACA1111A' });
    store.company('b', { companyName: 'Beta Motors', panNumber: 'AAACA1111A' });
  });

  it('closes the case, which opens again by itself if the same PAN comes back', async () => {
    expect(await night()).toMatchObject({ opened: 1, closed: 0 });
    const [c] = store.cases;
    expect(c).toMatchObject({ kind: 'SHARED_IDENTIFIER', severity: 'MEDIUM', status: 'OPEN' });
    expect(JSON.stringify(c.signals)).not.toContain('AAACA1111A');

    store.companies[1].panNumber = 'AAACB2222B';
    expect(await night()).toMatchObject({ closed: 1, notices: [] });
    expect(c).toMatchObject({ status: 'RESOLVED', resolution: 'NO_LONGER_MATCHES' });

    store.companies[1].panNumber = 'AAACA1111A';
    const back = await night();
    expect(back).toMatchObject({ updated: 1, closed: 0 });
    expect(back.notices).toHaveLength(1);
    expect(c).toMatchObject({ status: 'OPEN', resolution: null, decisionNote: null });
    expect(store.cases).toHaveLength(1);
  });

  it('counts for a sign-up that never confirmed its email too', async () => {
    store.companies[1].user = { ...store.companies[1].user, ...NEVER };
    expect(await night()).toMatchObject({ opened: 1, closed: 0 });
    expect(await night()).toMatchObject({ opened: 0, updated: 0, closed: 0 });
  });
});

describe('what a person decided', () => {
  it('stays decided, although another case about the two closed itself', async () => {
    store.company('a', { companyName: 'Sunrise Enterprises' });
    store.company('b', { companyName: 'Sunrise Enterprises' });
    const closed = {
      status: 'RESOLVED',
      resolution: 'NO_LONGER_MATCHES',
      decidedAt: new Date('2026-12-27T03:40:00Z'),
    };
    store.case('a', 'b', { kind: 'SHARED_IDENTIFIER', reasonCodes: ['PAN'], ...closed });
    store.case('b', 'a', {
      status: 'DISMISSED',
      resolution: 'NOT_DUPLICATE',
      decidedBy: 'reviewer',
      decidedAt: new Date('2026-12-26T12:00:00Z'),
    });
    expect(await night()).toMatchObject({ opened: 0, updated: 0, closed: 0, notices: [] });
    expect(store.open()).toEqual([]);
  });
});

describe('a company verified after the case opened', () => {
  it('is an impersonation case instead, not a second question about the same two', async () => {
    store.company('real', { companyName: 'Orbit Tech' });
    store.company('copy', { companyName: 'Orbit Tech Pvt Ltd' });
    await night();
    expect(store.cases.map((c) => [c.kind, c.status])).toEqual([['DUPLICATE', 'OPEN']]);

    store.companies[0].isVerified = true;
    expect(await night()).toMatchObject({ opened: 1, closed: 1 });
    expect(store.cases.map((c) => [c.kind, c.severity, c.status, c.resolution])).toEqual([
      ['DUPLICATE', 'MEDIUM', 'RESOLVED', 'COVERED'],
      ['IMPERSONATION', 'HIGH', 'OPEN', null],
    ]);

    // The badge comes off again: the open case is the one there is
    store.companies[0].isVerified = false;
    expect(await night()).toMatchObject({ opened: 0, updated: 0, closed: 0, notices: [] });
    // And decided, it is decided
    Object.assign(store.cases[1], {
      status: 'DISMISSED',
      resolution: 'NOT_DUPLICATE',
      decidedBy: 'reviewer',
      decidedAt: new Date(),
    });
    expect(await night()).toMatchObject({ opened: 0, updated: 0, notices: [] });
  });
});

describe('one name, however it is written', () => {
  it('is found with "M/s", legal forms and generic words, each beside one it is really like', async () => {
    store.company('plain', { companyName: 'Kavi Private Limited' });
    store.company('ms', { companyName: 'M/s Kavi Pvt Ltd' });
    store.company('generic', { companyName: 'Kavi India Services' });
    store.company('other', { companyName: 'Kivo Private Limited' });
    expect(await night()).toMatchObject({ pairs: 2, opened: 2, closed: 0 });
    expect(store.open()).toEqual(['generic > plain', 'ms > plain']);
    const reasons = Object.fromEntries(
      store.cases.map((c) => [c.subjectCompanyId, c.reasonCodes[0]])
    );
    expect(reasons).toEqual({ ms: 'NAME_EXACT', generic: 'NAME_LIKE' });
    expect(await night()).toMatchObject({ opened: 0, updated: 0, closed: 0 });
  });
  it('is never said of two whose names only meet through a third', async () => {
    store.company('ms', { companyName: 'M/s Kavi Pvt Ltd' });
    store.company('generic', { companyName: 'Kavi India Services' });
    store.company('plain', { companyName: 'Kavi Private Limited' });
    expect(await night()).toMatchObject({ pairs: 2, opened: 2 });
    expect(store.open()).toEqual(['generic > plain', 'plain > ms']);
    expect(await night()).toMatchObject({ opened: 0, updated: 0, closed: 0 });
  });
});

describe('a held company', () => {
  const HELD = {
    integrityStatus: 'UNDER_REVIEW',
    integrityReason: 'Its name is protected.',
    publicSearchable: false,
  };
  it('without a case gets one, once: the hold is cleared from it', async () => {
    store.company('held', { companyName: 'Orbit', ...HELD });
    expect(await night()).toMatchObject({ opened: 1 });
    expect(store.cases[0]).toMatchObject({
      kind: 'IMPERSONATION',
      severity: 'HIGH',
      matchedCompanyId: null,
      reasonCodes: ['HELD_AT_SIGN_UP'],
    });
    expect(await night()).toMatchObject({ opened: 0, updated: 0 });
    // Whatever a reviewer decided about it: they can still clear the hold there
    store.cases[0].status = 'RESOLVED';
    expect(await night()).toMatchObject({ opened: 0, updated: 0 });
  });
  it('waits until its email is confirmed, and gets one with the check switched off too', async () => {
    store.company('held', { companyName: 'Orbit', user: NEVER, ...HELD });
    settings.sweep = { enabled: false };
    expect(await night()).toMatchObject({ opened: 0, skipped: 'disabled' });
    store.companies[0].user.isEmailVerified = true;
    expect(await night()).toMatchObject({ opened: 1, skipped: 'disabled' });
  });
});
