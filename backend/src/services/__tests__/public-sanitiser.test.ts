/**
 * Public payload sanitising (services/public-sanitiser.ts): what the public
 * job API may show, and the guest result cap that server renders bypass
 * (tasks 0.7 and 0.9). A Phase 0 exit criterion of the external-jobs scope.
 */
import {
  applyGuestResultCap,
  guestCapExempt,
  sanitiseJobForCandidate,
  sanitiseJobForPublic,
} from '../public-sanitiser';

describe('sanitiseJobForPublic', () => {
  const job = {
    id: 'j1',
    title: 'Engineer',
    contactEmail: 'hr@acme.example',
    contactPhone: '+919999999999',
    referenceCode: 'INT-42',
    closedReason: 'FILLED',
    internalNotes: 'keep out',
    moderationFlags: ['x'],
    salaryDisclosed: false,
    salaryMin: 1_000_000,
    salaryMax: 2_000_000,
  };

  it('strips contacts and internal fields', () => {
    const safe = sanitiseJobForPublic(job);
    expect(safe.contactEmail).toBeUndefined();
    expect(safe.contactPhone).toBeUndefined();
    expect(safe.referenceCode).toBeUndefined();
    expect(safe.closedReason).toBeUndefined();
    expect(safe.internalNotes).toBeUndefined();
    expect(safe.moderationFlags).toBeUndefined();
  });

  it('masks undisclosed salaries', () => {
    const safe = sanitiseJobForPublic(job);
    expect(safe.salaryMin).toBeNull();
    expect(safe.salaryMax).toBeNull();
    expect(safe.salaryNotDisclosed).toBe(true);
  });

  it('never mutates its input', () => {
    sanitiseJobForPublic(job);
    expect(job.contactEmail).toBe('hr@acme.example');
  });
});

describe('external jobs', () => {
  // Applied to through /go/job/{id}: the raw link (often a paid aggregator
  // click) never leaves the server (external-jobs-free-routes-scope.md §3.9).
  const external = { id: 'x1', origin: 'EXTERNAL', externalApplyUrl: 'https://track.example/c/1' };
  const native = {
    id: 'n1',
    origin: 'NATIVE',
    applyMethod: 'EXTERNAL_URL',
    externalApplyUrl: 'https://acme.example/apply',
  };

  it('drops an external job’s apply link from public payloads', () => {
    expect(sanitiseJobForPublic(external)).not.toHaveProperty('externalApplyUrl');
  });

  it('drops it from a candidate’s own lists too', () => {
    expect(sanitiseJobForCandidate(external)).not.toHaveProperty('externalApplyUrl');
  });

  it('keeps a native job’s own apply link', () => {
    expect(sanitiseJobForPublic(native).externalApplyUrl).toBe('https://acme.example/apply');
    expect(sanitiseJobForCandidate(native).externalApplyUrl).toBe('https://acme.example/apply');
  });
});

describe('applyGuestResultCap', () => {
  const items = Array.from({ length: 20 }, (_, i) => i);

  it('caps guests at the soft wall and says so', () => {
    const page2 = applyGuestResultCap(
      items,
      { page: 2, limit: 20, total: 500 },
      { guestResultCap: 30 }
    );
    expect(page2.items).toHaveLength(10);
    expect(page2.pagination).toMatchObject({
      total: 30,
      cap: 30,
      loginRequired: true,
      totalMatching: 500,
    });
  });

  it('lets exempt callers (signed in, or a server render passed as such) see everything', () => {
    const out = applyGuestResultCap(
      items,
      { page: 2, limit: 20, total: 500 },
      { authenticated: true, guestResultCap: 30 }
    );
    expect(out.items).toHaveLength(20);
    expect(out.pagination.total).toBe(500);
  });
});

describe('guestCapExempt (5 Dec 2026)', () => {
  it('lets every visitor page through browsing to the end', () => {
    expect(guestCapExempt({})).toBe(true);
    expect(guestCapExempt({ query: '   ' })).toBe(true);
  });

  it('keeps the wall for a guest’s search by words only', () => {
    expect(guestCapExempt({ query: 'sales' })).toBe(false);
    expect(guestCapExempt({ query: 'sales', authenticated: true })).toBe(true);
    expect(guestCapExempt({ query: 'sales', serverRender: true })).toBe(true);
  });

  it('lets the agent search past it (11 Dec 2026): an agent can’t sign in', () => {
    expect(guestCapExempt({ query: 'sales', agentSearch: true })).toBe(true);
    expect(guestCapExempt({ query: 'sales', agentSearch: false })).toBe(false);
  });
});
