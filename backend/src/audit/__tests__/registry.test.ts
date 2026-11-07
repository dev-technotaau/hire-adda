/**
 * The audit action registry (audit/registry-actions.ts) knows every action
 * the code writes: a new action fails here until it is registered with its
 * category and severity, which decide how long its entries are kept and how
 * the audit page shows them.
 */
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { COMPUTED_WRITERS, unreadableWrites, writtenActions } from '../code-scan';
import {
  ACTION_NAME,
  AUDIT_CATEGORIES,
  AUDIT_SEVERITIES,
  DEFAULT_RETENTION_MONTHS,
  RETENTION_OF,
  auditAction,
  listAuditActions,
} from '../registry';
import { AUDIT_ACTIONS } from '../registry-actions';

describe('audit action registry', () => {
  const written = writtenActions();

  it('finds the actions the code writes', () => {
    // A scan that silently found nothing would pass everything below
    expect(written.size).toBeGreaterThan(300);
    expect(written.has('SUSPEND_USER')).toBe(true);
  });

  it('registers every action the code writes', () => {
    const missing = [...written.entries()]
      .filter(([action]) => !AUDIT_ACTIONS[action])
      .map(([action, files]) => `${action} (${files.join(', ')})`);
    expect(missing).toEqual([]);
  });

  it('can read the action of every write, or knows how it is worked out', () => {
    // An action built at run time (a map, a prefix, a helper's argument) is
    // invisible to the check above: list its writer in COMPUTED_WRITERS, and
    // teach the scan where its actions come from (audit/code-scan.ts)
    expect(unreadableWrites()).toEqual([]);
    expect(Object.keys(COMPUTED_WRITERS).length).toBeGreaterThan(0);
  });

  it('reads actions built from maps and prefixes', () => {
    expect(written.has('TEAM_OWNERSHIP_TRANSFERRED')).toBe(true);
    expect(written.has('SUPER_ADMIN_TEAM_FORCE_REVOKE')).toBe(true);
    expect(written.has('MODERATE_COMPANY_REVIEW_DELETE')).toBe(true);
    expect(written.has('VERIFICATION_REQUEST_CHANGES')).toBe(true);
    expect(written.has('SYSTEM_JOBS_SUMMARY')).toBe(true);
  });

  it('gives every action a valid name, category and severity', () => {
    const bad = Object.entries(AUDIT_ACTIONS)
      .filter(
        ([action, def]) =>
          !ACTION_NAME.test(action) ||
          !AUDIT_CATEGORIES.includes(def.category) ||
          !AUDIT_SEVERITIES.includes(def.severity)
      )
      .map(([action]) => action);
    expect(bad).toEqual([]);
  });

  it('keeps each category as long as decided: 8 years, 3 years or 1 year', () => {
    expect(DEFAULT_RETENTION_MONTHS[RETENTION_OF.SECURITY]).toBe(96);
    expect(DEFAULT_RETENTION_MONTHS[RETENTION_OF.ADMIN]).toBe(96);
    expect(DEFAULT_RETENTION_MONTHS[RETENTION_OF.FINANCE]).toBe(96);
    expect(DEFAULT_RETENTION_MONTHS[RETENTION_OF.USER]).toBe(36);
    expect(DEFAULT_RETENTION_MONTHS[RETENTION_OF.READ]).toBe(12);
  });

  it('describes an unregistered action with a guess, kept as long as its kind', () => {
    expect(auditAction('SOMETHING_PASSWORD_RESET')).toMatchObject({
      category: 'SECURITY',
      retention: 'LONG',
      registered: false,
    });
    expect(auditAction('RESUME_DOWNLOAD_X')).toMatchObject({
      category: 'READ',
      retention: 'SHORT',
    });
    expect(auditAction('SUSPEND_USER')).toMatchObject({ registered: true });
  });

  it('lists every registered action, sorted, with a label', () => {
    const list = listAuditActions();
    expect(list).toHaveLength(Object.keys(AUDIT_ACTIONS).length);
    expect(list.map((a) => a.action)).toEqual([...list.map((a) => a.action)].sort());
    expect(list.every((a) => a.label.length > 0)).toBe(true);
  });
});
