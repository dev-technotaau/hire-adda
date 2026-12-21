/**
 * An inbound email's attachment is sent by the API (docs/r2-storage/PLAN.md,
 * 21 Dec 2026). Reading it is reading the thread (`email.inbox.view`); the
 * map is first-match-wins, and its `/threads/:id/*` catch-all asks for
 * `email.inbox.status`, so the attachment's own rule must come first.
 */
import { EMAIL_FALLBACK, EMAIL_PERMISSION_RULES } from '../../config/permission-maps';

/** The same compile as middleware/require-permission.ts */
const rules = EMAIL_PERMISSION_RULES.map((r) => {
  const pattern = r.path
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/:[A-Za-z_][A-Za-z0-9_]*/g, '[^/]+')
    .replace(/\*/g, '.*');
  return {
    method: r.method.toUpperCase(),
    permission: r.permission,
    regex: new RegExp(`^${pattern}/?$`),
  };
});

const permissionFor = (method: string, path: string) =>
  rules.find((r) => (r.method === '*' || r.method === method) && r.regex.test(path))?.permission ??
  EMAIL_FALLBACK;

const THREAD = '6f1e0b9f-7c1d-4a52-9d36-5f2c8e1a4b70';
const MESSAGE = '9d365f2c-8e1a-4b70-0b9f-6f1e7c1d4a52';

describe('the inbound attachment route', () => {
  it('needs only the inbox view permission', () => {
    expect(permissionFor('GET', `/threads/${THREAD}/messages/${MESSAGE}/attachments/0`)).toBe(
      'email.inbox.view'
    );
  });

  it('leaves the thread’s other actions behind the catch-all', () => {
    expect(permissionFor('POST', `/threads/${THREAD}/snooze`)).toBe('email.inbox.status');
    expect(permissionFor('POST', `/threads/${THREAD}/messages/${MESSAGE}/attachments/0`)).toBe(
      'email.inbox.status'
    );
  });
});
