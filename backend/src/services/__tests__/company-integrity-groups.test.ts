/**
 * The rules that keep one company one case (26 Dec 2026): which company the
 * others are compared with, which sign-ups count yet, and when a case nobody
 * worked on has run its course.
 */
import type { IdentityMatch, MatchReason } from '../company-identity.service';
import {
  accountConfirmed,
  againstMain,
  closedItself,
  connected,
  outranks,
  whyClose,
} from '../company-integrity-groups';

const match = (
  id: string,
  day: number,
  reasons: MatchReason[],
  over: Partial<IdentityMatch> = {}
): IdentityMatch =>
  ({
    company: { id, companyName: id, createdAt: new Date(Date.UTC(2026, 11, day)) },
    reasons,
    nameScore: 1,
    verified: false,
    owned: true,
    unclaimed: false,
    decision: 'FLAG',
    field: 'companyName',
    message: '',
    ...over,
  }) as unknown as IdentityMatch;

const picked = (matches: IdentityMatch[]) =>
  againstMain(matches).map((m) => ({ id: m.company.id, reasons: m.reasons, others: m.others }));

describe('againstMain: of companies that share something, one to compare with', () => {
  it('is the oldest of three with one name', () => {
    expect(
      picked([
        match('newer', 15, ['NAME_EXACT']),
        match('oldest', 2, ['NAME_LIKE']),
        match('newest', 20, ['NAME_EXACT']),
      ])
    ).toEqual([{ id: 'oldest', reasons: ['NAME_LIKE'], others: 2 }]);
  });

  it('is the verified one, however new', () => {
    expect(
      picked([
        match('old', 2, ['NAME_EXACT']),
        match('verified', 20, ['NAME_EXACT'], { verified: true, decision: 'CONFIRM' }),
      ])
    ).toEqual([{ id: 'verified', reasons: ['NAME_EXACT'], others: 1 }]);
  });

  it('is another company for another reason', () => {
    expect(
      picked([
        match('name', 2, ['NAME_EXACT']),
        match('pan', 5, ['NAME_EXACT', 'PAN']),
        match('site', 9, ['DOMAIN']),
        match('mail', 12, ['EMAIL_DOMAIN']),
      ])
    ).toEqual([
      { id: 'name', reasons: ['NAME_EXACT'], others: 1 },
      { id: 'pan', reasons: ['PAN'], others: 0 },
      { id: 'site', reasons: ['DOMAIN'], others: 1 },
    ]);
  });

  it('leaves unclaimed pages and names merely like a verified one as they are', () => {
    const page = match('page', 1, ['NAME_EXACT'], { unclaimed: true, owned: false });
    const like = match('verified', 3, ['NAME_SIMILAR'], { verified: true });
    expect(picked([page, like, match('own', 4, ['NAME_EXACT'])])).toEqual([
      { id: 'page', reasons: ['NAME_EXACT'], others: 0 },
      { id: 'verified', reasons: ['NAME_SIMILAR'], others: 0 },
      { id: 'own', reasons: ['NAME_EXACT'], others: 0 },
    ]);
  });
});

describe('accountConfirmed', () => {
  const never = { isEmailVerified: false, lastLoginAt: null };
  it('is not a sign-up that never entered its code', () => {
    expect(accountConfirmed({ userId: 'u', isVerified: false, user: never })).toBe(false);
  });
  it('is one that did, that signed in, that staff verified, and a page without an account', () => {
    const confirmed = { isEmailVerified: true, lastLoginAt: null };
    const signedIn = { isEmailVerified: false, lastLoginAt: new Date() };
    expect(accountConfirmed({ userId: 'u', isVerified: false, user: confirmed })).toBe(true);
    expect(accountConfirmed({ userId: 'u', isVerified: false, user: signedIn })).toBe(true);
    expect(accountConfirmed({ userId: 'u', isVerified: true, user: never })).toBe(true);
    expect(accountConfirmed({ userId: null, isVerified: false, user: null })).toBe(true);
  });
});

describe('connected', () => {
  it('puts together what shares a key, through one another too, in the order it came', () => {
    const pairs = ['x-y', 'a-b', 'c-d', 'b-c', 'z-z'];
    expect(connected(pairs, (p) => p.split('-'))).toEqual([
      ['x-y'],
      ['a-b', 'c-d', 'b-c'],
      ['z-z'],
    ]);
  });
});

describe('whyClose', () => {
  const still = {
    reasonCodes: ['NAME_EXACT'],
    bothHere: true,
    bothConfirmed: true,
    sharedNow: ['NAME_EXACT'] as MatchReason[],
    hasTwin: false,
    covered: false,
  };
  it('keeps a case whose reason still stands', () => {
    expect(whyClose(still)).toBeNull();
  });
  it('closes one when they share nothing, one of them is gone, or never confirmed', () => {
    expect(whyClose({ ...still, sharedNow: [] })).toBe('NO_LONGER_MATCHES');
    expect(whyClose({ ...still, bothHere: false })).toBe('NO_LONGER_MATCHES');
    expect(whyClose({ ...still, bothConfirmed: false, sharedNow: [] })).toBe('NEVER_CONFIRMED');
  });
  it('keeps one about a legal number, confirmed or not', () => {
    expect(
      whyClose({ ...still, reasonCodes: ['PAN'], bothConfirmed: false, sharedNow: ['PAN'] })
    ).toBeNull();
  });
  it('closes one another case asks, or whose own reason went while a twin has the rest', () => {
    expect(whyClose({ ...still, covered: true })).toBe('COVERED');
    const pan = { ...still, reasonCodes: ['PAN'] };
    expect(whyClose({ ...pan, hasTwin: true })).toBe('NO_LONGER_MATCHES');
    // Nothing else says they share a name: it stays, for a person to see
    expect(whyClose(pan)).toBeNull();
  });
  it('never closes what only a person can judge', () => {
    for (const code of [
      'PROTECTED_NAME',
      'REPORT_SCAM',
      'ADMIN',
      'TRIED_GSTIN',
      'HELD_AT_SIGN_UP',
    ]) {
      expect(whyClose({ ...still, reasonCodes: ['NAME_EXACT', code], sharedNow: [] })).toBeNull();
    }
  });
});

describe('outranks: of two cases about the same two, the one to keep', () => {
  const at = (day: number) => new Date(Date.UTC(2026, 11, day));
  const base = {
    id: 'a',
    severity: 'MEDIUM' as const,
    reasonCodes: ['NAME_EXACT'],
    createdAt: at(1),
  };
  it('is the more serious, else the one that knows more, else the older', () => {
    const high = { ...base, id: 'b', severity: 'HIGH' as const, createdAt: at(9) };
    const more = { ...base, id: 'b', reasonCodes: ['NAME_EXACT', 'PAN'], createdAt: at(9) };
    const later = { ...base, id: 'b', createdAt: at(9) };
    for (const [keep, drop] of [
      [high, base],
      [more, base],
      [base, later],
    ]) {
      expect(outranks(keep, drop)).toBe(true);
      expect(outranks(drop, keep)).toBe(false);
    }
  });
  it('is neither when each knows something the other does not, and never itself', () => {
    const other = { ...base, id: 'b', reasonCodes: ['PAN'] };
    expect(outranks(base, other)).toBe(false);
    expect(outranks(other, base)).toBe(false);
    expect(outranks(base, base)).toBe(false);
  });
});

describe('closedItself', () => {
  it('is only what the nightly check closed, never a person', () => {
    expect(closedItself({ resolution: 'COVERED', decidedBy: null })).toBe(true);
    expect(closedItself({ resolution: 'COVERED', decidedBy: 'admin' })).toBe(false);
    expect(closedItself({ resolution: 'VERIFIED_DISTINCT', decidedBy: null })).toBe(false);
    expect(closedItself({ resolution: null, decidedBy: null })).toBe(false);
  });
});
