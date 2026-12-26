/**
 * When a company's cases open (26 Dec 2026): once its owner has confirmed
 * the email, one against the main company of its name, and one per pair of
 * companies whichever of them came first.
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
const told = jest.fn(async (_notice: { title: string; summary: string }) => undefined);
const emailed = jest.fn(async (_to: string) => undefined);
jest.mock('../company-integrity-notify', () => ({
  notifyIntegrityReviewers: (n: { title: string; summary: string }) => told(n),
  sendIntegrityEmail: (to: string) => emailed(to),
  tellUser: jest.fn(async () => undefined),
  tellUserOnWhatsapp: jest.fn(async () => undefined),
}));
jest.mock('../company-join-request.service', () => ({
  notifyJoinRequestPending: jest.fn(async () => undefined),
}));

import { evaluateIdentity } from '../company-identity.service';
import {
  afterEmployerEmailVerified,
  caseOfPair,
  openCasesFromVerdict,
  recordCase,
} from '../company-integrity.service';

const NEVER = { isEmailVerified: false, lastLoginAt: null };
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
const signal = (code: string) => ({ code, label: code });

beforeEach(() => {
  store = new IntegrityStore();
  Object.assign(db, store.client());
  told.mockClear();
  emailed.mockClear();
});

describe('the check itself', () => {
  it('leaves out a sign-up that never confirmed its email, by its name and domain', async () => {
    store.company('typo', { companyName: 'Orbit Tech', website: 'orbit.example', user: NEVER });
    const again = { companyName: 'Orbit Tech Pvt Ltd', website: 'https://orbit.example' };
    expect(await evaluateIdentity(again)).toMatchObject({ decision: 'ALLOW', matches: [] });
    store.companies[0].user.isEmailVerified = true;
    expect(await evaluateIdentity(again)).toMatchObject({ decision: 'FLAG' });
  });

  it('but never by a legal number: one registration, one company', async () => {
    store.company('typo', {
      companyName: 'Orbit',
      cinNumber: 'U72200KA2020PTC123456',
      user: NEVER,
    });
    const verdict = await evaluateIdentity({ cinNumber: 'U72200KA2020PTC123456' });
    expect(verdict).toMatchObject({ decision: 'BLOCK', field: 'cinNumber' });
  });
});

describe('a company saved with a name three others have', () => {
  it('has one case, against the oldest, that says how many more there are', async () => {
    for (const id of ['first', 'second', 'third']) store.company(id, { companyName: 'Orbit Tech' });
    store.company('new', { companyName: 'Orbit Tech Pvt Ltd' });
    const verdict = await evaluateIdentity(
      { companyName: 'Orbit Tech Pvt Ltd' },
      { excludeCompanyId: 'new' }
    );
    expect(verdict.matches).toHaveLength(3);
    const cases = await openCasesFromVerdict({
      subjectCompanyId: 'new',
      subjectName: 'Orbit Tech Pvt Ltd',
      verdict,
      source: 'PROFILE_UPDATE',
      confirmed: false,
      alertNow: true,
    });
    await settle();
    expect(cases).toHaveLength(1);
    expect(store.open()).toEqual(['new > first']);
    expect(store.cases[0].signals[0].detail).toBe(
      '"Orbit Tech Pvt Ltd" and "Orbit Tech"; 2 more companies have it too'
    );
    expect(told).toHaveBeenCalledTimes(1);
  });
});

describe('a new employer', () => {
  it('has a case once the email is confirmed, not at sign-up', async () => {
    store.company('first', { companyName: 'Orbit Tech' });
    store.company('second', { companyName: 'Orbit Tech' });
    store.company('new', { companyName: 'Orbit Tech' });
    await afterEmployerEmailVerified('user-new');
    await settle();
    expect(store.open()).toEqual(['new > first']);
    expect(store.cases[0]).toMatchObject({ source: 'REGISTRATION', severity: 'MEDIUM' });
    expect(told).toHaveBeenCalledTimes(1);
    // Confirming twice (a second link pressed) adds nothing
    await afterEmployerEmailVerified('user-new');
    await settle();
    expect(store.cases).toHaveLength(1);
    expect(told).toHaveBeenCalledTimes(1);
  });

  it("named like a verified company: a serious case, and the owner's alert", async () => {
    store.company('real', { companyName: 'Orbit Tech', isVerified: true });
    store.company('copy', {
      companyName: 'Orbit Technologies',
      integrityStatus: 'UNDER_REVIEW',
      publicSearchable: false,
    });
    await afterEmployerEmailVerified('user-copy');
    await settle();
    expect(store.cases).toHaveLength(1);
    expect(store.cases[0]).toMatchObject({
      kind: 'IMPERSONATION',
      severity: 'HIGH',
      matchedCompanyId: 'real',
      reasonCodes: ['NAME_LIKE', 'CONFIRMED_DIFFERENT'],
    });
    expect(store.cases[0].ownerAlertedAt).toBeInstanceOf(Date);
    expect(emailed.mock.calls.filter(([to]) => to === 'real@gmail.com')).toHaveLength(1);
  });

  it('held at sign-up, with nothing left to compare: still a case, to clear the hold from', async () => {
    store.company('held', {
      companyName: 'Orbit Tech',
      integrityStatus: 'UNDER_REVIEW',
      integrityReason: 'Its name is like that of a company already verified on Hire Adda.',
      publicSearchable: false,
    });
    await afterEmployerEmailVerified('user-held');
    await settle();
    expect(store.cases).toHaveLength(1);
    expect(store.cases[0]).toMatchObject({
      matchedCompanyId: null,
      severity: 'HIGH',
      reasonCodes: ['HELD_AT_SIGN_UP'],
    });
  });

  it('like nobody has none', async () => {
    store.company('first', { companyName: 'Orbit Tech' });
    store.company('new', { companyName: 'Banyan Foods' });
    await afterEmployerEmailVerified('user-new');
    await settle();
    expect(store.cases).toHaveLength(0);
    expect(told).not.toHaveBeenCalled();
  });
});

describe('one pair, one case', () => {
  beforeEach(() => {
    store.company('a');
    store.company('b');
  });
  const found = (subject: string, matched: string, codes: string[], over = {}) =>
    recordCase({
      subjectCompanyId: subject,
      matchedCompanyId: matched,
      kind: 'DUPLICATE',
      severity: 'MEDIUM',
      source: 'SWEEP',
      signals: codes.map(signal),
      ...over,
    });

  it('whichever company is asked about, and whether a number or the name is shared', async () => {
    await found('b', 'a', ['PAN'], { kind: 'SHARED_IDENTIFIER' });
    expect(await found('a', 'b', ['NAME_EXACT', 'PAN'])).toMatchObject({
      created: false,
      reopened: false,
    });
    await settle();
    expect(store.cases).toHaveLength(1);
    expect(store.cases[0]).toMatchObject({
      kind: 'DUPLICATE',
      subjectCompanyId: 'b',
      reasonCodes: ['PAN', 'NAME_EXACT'],
    });
    // The first notice; new evidence on an open case doesn't ring again
    expect(told).toHaveBeenCalledTimes(1);
  });

  it('is the open one, then what a person decided, then one that closed itself', async () => {
    const itself = store.case('a', 'b', { status: 'RESOLVED', resolution: 'COVERED' });
    const person = store.case('b', 'a', {
      status: 'DISMISSED',
      resolution: 'NOT_DUPLICATE',
      decidedBy: 'reviewer',
      decidedAt: new Date('2026-12-20T00:00:00Z'),
    });
    const open = store.case('b', 'a', { kind: 'SHARED_IDENTIFIER' });
    const now = async () => (await caseOfPair('a', 'b', 'DUPLICATE'))?.reference;
    expect(await now()).toBe(open.reference);
    store.cases.splice(store.cases.indexOf(open), 1);
    expect(await now()).toBe(person.reference);
    store.cases.splice(store.cases.indexOf(person), 1);
    expect(await now()).toBe(itself.reference);
  });

  it('opens again for what a person has not seen, not for what they have', async () => {
    const c = store.case('b', 'a', {
      status: 'DISMISSED',
      resolution: 'NOT_DUPLICATE',
      decidedBy: 'reviewer',
      decidedAt: new Date(),
      decisionNote: 'Two real companies',
    });
    expect(await found('a', 'b', ['NAME_EXACT'])).toMatchObject({ reopened: false });
    expect(c.status).toBe('DISMISSED');
    expect(await found('a', 'b', ['NAME_EXACT', 'DOMAIN'])).toMatchObject({ reopened: true });
    // Their note stays, for whoever looks next
    expect(c).toMatchObject({ status: 'OPEN', decisionNote: 'Two real companies' });
  });

  it('keeps an impersonation a case of its own, with a direction', async () => {
    await found('b', 'a', ['NAME_EXACT']);
    await found('b', 'a', ['NAME_EXACT'], { kind: 'IMPERSONATION', severity: 'HIGH' });
    expect(store.cases.map((c) => c.kind)).toEqual(['DUPLICATE', 'IMPERSONATION']);
  });
});
