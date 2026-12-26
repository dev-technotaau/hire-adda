/**
 * What the audit trail never keeps (6 Nov 2026): credentials anywhere, more
 * than the end of an ID number, free text in request bodies, personal details
 * once an account is deleted, and spreadsheet formulas in exports.
 */
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../config/prisma', () => ({ __esModule: true, default: {}, prisma: {} }));

import { REDACTED, redactCredentials, redactRequestBody } from '../redact';
import { diffChanges } from '../diff';
import { sealAuditEntry } from '../../services/audit-seal';
import { PSEUDONYM, ipPseudonym, pseudonymiseJson, userAgentFamily } from '../retention';
import { csvCell } from '../export';
import { personalRead } from '../reads';
import { chainLink } from '../chain';

const ORIGINAL_KEY = process.env.AUDIT_SEAL_KEY;
beforeAll(() => {
  process.env.AUDIT_SEAL_KEY = 'k'.repeat(40);
});
afterAll(() => {
  if (ORIGINAL_KEY === undefined) delete process.env.AUDIT_SEAL_KEY;
  else process.env.AUDIT_SEAL_KEY = ORIGINAL_KEY;
});

describe('credentials', () => {
  it('are redacted at any depth, in objects and arrays, whatever their case', () => {
    expect(
      redactCredentials({
        email: 'a@b.in',
        Password: 'hunter2',
        nested: { apiKey: 'sk_live_1', list: [{ refreshToken: 'r', ok: 1 }] },
        OTP: '123456',
      })
    ).toEqual({
      email: 'a@b.in',
      Password: REDACTED,
      nested: { apiKey: REDACTED, list: [{ refreshToken: REDACTED, ok: 1 }] },
      OTP: REDACTED,
    });
  });

  it('leave free text and dates alone outside request bodies', () => {
    const at = new Date('2026-11-06T10:00:00Z');
    expect(redactCredentials({ message: 'hello', at })).toEqual({ message: 'hello', at });
  });

  it('stop at a depth no real payload reaches', () => {
    let deep: Record<string, unknown> = { leaf: 1 };
    for (let i = 0; i < 20; i++) deep = { inner: deep };
    expect(JSON.stringify(redactCredentials(deep))).toContain('[TRUNCATED]');
  });
});

describe('the numbers of ID papers', () => {
  it('keep their last four characters, in bodies, details and changes', () => {
    const body = { panNumber: 'ABCPE1234F', companyName: 'Asha Foods', passportNumber: 'M1234567' };
    const kept = {
      panNumber: '••••••234F',
      companyName: 'Asha Foods',
      passportNumber: '••••4567',
    };
    expect(redactRequestBody(body)).toEqual(kept);
    const entry = sealAuditEntry({
      action: 'PROFILE_UPDATE',
      entity: 'CompanyProfile',
      details: { body, checks: [{ PAN: 'abcpe1234f' }] },
      changes: {
        panNumber: { before: null, after: 'ABCPE1234F' },
        gstNumber: { before: '29ABCPE1234F1ZW', after: null },
      },
    });
    expect(entry.details).toEqual({ body: kept, checks: [{ PAN: '••••••234f' }] });
    expect(entry.changes).toEqual({
      panNumber: { before: null, after: '••••••234F' },
      // A GSTIN is public, and which registration it was matters
      gstNumber: { before: '29ABCPE1234F1ZW', after: null },
    });
  });

  it('are masked once: the entry reads the same however often it is redacted', () => {
    const once = redactRequestBody({ panNumber: ' ABCPE1234F ', aadhaarNumber: 123456789012 });
    expect(once).toEqual({ panNumber: '••••••234F', aadhaarNumber: '••••••••9012' });
    expect(redactCredentials(once)).toEqual(once);
  });

  it('show nothing of a few characters, and leave what is no number alone', () => {
    expect(
      redactCredentials({ pan: '234F', panNumber: '', passport: true, aadhaar: null })
    ).toEqual({ pan: '••••', panNumber: '', passport: true, aadhaar: null });
  });

  it('find a PAN under any other key, never a word or an id that only looks close', () => {
    const blocked = { type: 'PAN', value: 'abcpe1234f', reason: 'Used by ABCPE1234F, a copy.' };
    expect(redactRequestBody(blocked)).toEqual({
      type: 'PAN',
      value: '••••••234f',
      reason: 'Used by ••••••234F, a copy.',
    });
    const same = {
      id: '0b8f6c1e-1d2a-4f3b-9c4d-5e6f7a8b9c0d',
      reference: 'INT-7K2Q9MXA',
      coupon: 'LAUNCH2027A',
      title: 'Grade 1234A welder',
    };
    expect(redactCredentials(same)).toEqual(same);
  });
});

describe('request bodies', () => {
  it('lose free text too, and the keys a route names', () => {
    expect(
      redactRequestBody(
        { message: 'private', note: 'x', body: 'y', code: '483920', status: 'OPEN', password: 'p' },
        ['code']
      )
    ).toEqual({
      message: REDACTED,
      note: REDACTED,
      body: REDACTED,
      code: REDACTED,
      status: 'OPEN',
      password: REDACTED,
    });
  });
});

describe('changes', () => {
  it('say that a credential changed, never to what', () => {
    expect(diffChanges({ password: 'a', name: 'Old' }, { password: 'b', name: 'New' })).toEqual({
      password: { before: REDACTED, after: REDACTED },
      name: { before: 'Old', after: 'New' },
    });
  });

  it('ignore key order and dates written differently, and are null when nothing changed', () => {
    expect(
      diffChanges(
        { prefs: { b: 1, a: 2 }, at: new Date('2026-11-06T00:00:00Z') },
        { prefs: { a: 2, b: 1 }, at: '2026-11-06T00:00:00.000Z' }
      )
    ).toBeNull();
  });

  it('cut long values short', () => {
    const changes = diffChanges({ bio: '' }, { bio: 'x'.repeat(5000) });
    expect(String(changes?.bio.after)).toMatch(/\[5000 characters\]$/);
  });
});

describe('every entry, whoever writes it', () => {
  it('is sealed with credentials redacted in its details and changes', () => {
    const entry = sealAuditEntry({
      action: 'SUSPEND_USER',
      entity: 'User',
      details: { body: { reason: 'spam', token: 'abc' }, nested: [{ secret: 's' }] },
      changes: { settings: { before: { apiKey: 'old' }, after: { apiKey: 'new' } } },
    });
    expect(entry.details).toEqual({
      body: { reason: 'spam', token: REDACTED },
      nested: [{ secret: REDACTED }],
    });
    expect(entry.changes).toEqual({
      settings: { before: { apiKey: REDACTED }, after: { apiKey: REDACTED } },
    });
    expect(entry.seal).toMatch(/^h1\./);
  });
});

describe('a deleted account, pseudonymised', () => {
  it('loses names, contact details and addresses wherever they are', () => {
    expect(
      pseudonymiseJson(
        {
          body: { email: 'priya@x.in', firstName: 'Priya', role: 'CANDIDATE' },
          targetEmail: 'priya@x.in',
          note: 'Called priya@x.in on +919876543210',
          list: [{ mobileNumber: '9876543210', status: 'OPEN' }],
        },
        ['priya@x.in', '+919876543210']
      )
    ).toEqual({
      body: { email: PSEUDONYM, firstName: PSEUDONYM, role: 'CANDIDATE' },
      targetEmail: PSEUDONYM,
      note: `Called ${PSEUDONYM} on ${PSEUDONYM}`,
      list: [{ mobileNumber: PSEUDONYM, status: 'OPEN' }],
    });
  });

  it('keeps an IP address as the same pseudonym, and only the browser and system', () => {
    const one = ipPseudonym('203.0.113.9');
    expect(one).toMatch(/^ip:[0-9a-f]{16}$/);
    expect(ipPseudonym('203.0.113.9')).toBe(one);
    expect(ipPseudonym('203.0.113.10')).not.toBe(one);
    expect(ipPseudonym(one)).toBe(one);
    expect(
      userAgentFamily(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
      )
    ).toBe('Chrome on Windows');
    expect(userAgentFamily('curl/8.4.0')).toBe('A program on an unknown system');
  });
});

describe('exports', () => {
  it('never hand a spreadsheet a formula, and quote what needs it', () => {
    expect(csvCell('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(csvCell('+91 98765')).toBe("'+91 98765");
    expect(csvCell('-1')).toBe("'-1");
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvCell('a, b')).toBe('"a, b"');
    expect(csvCell(null)).toBe('');
    expect(csvCell({ a: 1 })).toBe('"{""a"":1}"');
  });
});

describe('staff reads of personal data', () => {
  it('are told apart from statistics and settings', () => {
    expect(personalRead('/super-admin/users/0b8f6c1e-1d2a-4f3b-9c4d-5e6f7a8b9c0d')).toEqual({
      action: 'ADMIN_DATA_VIEWED',
      entity: 'User',
      entityId: '0b8f6c1e-1d2a-4f3b-9c4d-5e6f7a8b9c0d',
    });
    expect(personalRead('/super-admin/email/contacts/export')?.action).toBe('DATA_EXPORTED');
    expect(personalRead('/super-admin/resume-watermark/on-platform/abc/download')?.action).toBe(
      'ADMIN_FILE_DOWNLOADED'
    );
    expect(personalRead('/super-admin/users/stats')).toBeNull();
    expect(personalRead('/super-admin/assisted-hiring/settings')).toBeNull();
    expect(personalRead('/candidates/me')).toBeNull();
    expect(personalRead('/public/jobs')).toBeNull();
  });

  it('cover the pages found unlogged on 7 Nov 2026', () => {
    const id = '0b8f6c1e-1d2a-4f3b-9c4d-5e6f7a8b9c0d';
    expect(personalRead('/admin/jobs')?.entity).toBe('JobPost');
    expect(personalRead(`/super-admin/jobs/${id}`)?.entityId).toBe(id);
    expect(personalRead('/admin/kafka-dlq')?.action).toBe('ADMIN_DATA_VIEWED');
    expect(personalRead('/admin/audit-logs')?.action).toBe('AUDIT_LOG_VIEWED');
    expect(personalRead('/super-admin/admin-control/activity')?.entity).toBe('AdminActivityLog');
    expect(personalRead('/candidates')?.entity).toBe('CandidateProfile');
    expect(personalRead('/reports/users/export')?.action).toBe('DATA_EXPORTED');
    // People's data although the path reads like statistics
    expect(personalRead(`/super-admin/billing/users/${id}/summary`)?.entity).toBe('Order');
    expect(personalRead('/super-admin/email/analytics/events')?.entity).toBe('EmailContact');
    // Still statistics
    expect(personalRead('/super-admin/admin-control/activity/stats')).toBeNull();
    expect(personalRead('/super-admin/email/analytics/overview')).toBeNull();
    // Logged by its own route
    expect(personalRead(`/super-admin/whatsapp/campaigns/${id}/recipients/export`)).toBeNull();
    expect(personalRead(`/super-admin/whatsapp/campaigns/${id}/recipients`)?.entity).toBe(
      'WaContact'
    );
  });
});

describe('the chain', () => {
  it('links each entry to the one before, with the key', () => {
    const one = chainLink('genesis', 1n, 'id-1', 'h1.aaaa:bbbb');
    expect(one).toMatch(/^[0-9a-f]{8}:[0-9a-f]{64}$/);
    expect(chainLink('genesis', 1n, 'id-1', 'h1.aaaa:bbbb')).toBe(one);
    expect(chainLink('genesis', 1n, 'id-1', 'h1.aaaa:cccc')).not.toBe(one);
    expect(chainLink(one, 2n, 'id-2', 'h1.aaaa:dddd')).not.toBe(
      chainLink('other', 2n, 'id-2', 'h1.aaaa:dddd')
    );
  });
});
