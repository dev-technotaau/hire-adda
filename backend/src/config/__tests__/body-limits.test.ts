/**
 * The JSON bodies past the 10 KB parser (16 Nov 2026): each path is mounted
 * once, under the API, with a limit Express can read, and a bulk action on
 * 1,000 users or a WhatsApp template group's 500 + 500 ids fits its path.
 */
import { LARGER_JSON_BODIES } from '../body-limits';

const bytes = (limit: string) => {
  const m = /^(\d+)(kb|mb)$/.exec(limit);
  if (!m) throw new Error(`unreadable limit ${limit}`);
  return Number(m[1]) * (m[2] === 'mb' ? 1024 * 1024 : 1024);
};
const limitFor = (path: string) =>
  LARGER_JSON_BODIES.find(({ paths }) => paths.some((p) => path === p || path.startsWith(`${p}/`)))
    ?.limit;

describe('LARGER_JSON_BODIES', () => {
  const all = LARGER_JSON_BODIES.flatMap(({ paths }) => [...paths]);

  it('names each path once, under the API, without a trailing slash', () => {
    expect(new Set(all).size).toBe(all.length);
    for (const p of all) {
      expect(p.startsWith('/api/v1/')).toBe(true);
      expect(p.endsWith('/')).toBe(false);
    }
  });

  it('only raises the 10 KB limit, in a form Express reads', () => {
    for (const { limit } of LARGER_JSON_BODIES) expect(bytes(limit)).toBeGreaterThan(10 * 1024);
  });

  it('holds a bulk action on 1,000 users and a template group edit', () => {
    // 1,000 uuids in a JSON array: 36 characters, quotes and a comma each
    const userIds = JSON.stringify({
      userIds: Array(1000).fill('0b5d6f3e-1c2a-4d3b-9e8f-7a6b5c4d3e2f'),
    });
    expect(bytes(limitFor('/api/v1/super-admin/users/bulk/suspend') ?? '10kb')).toBeGreaterThan(
      userIds.length
    );
    const templates = JSON.stringify({
      addTemplateIds: Array(500).fill('0b5d6f3e-1c2a-4d3b-9e8f-7a6b5c4d3e2f'),
      removeTemplateIds: Array(500).fill('0b5d6f3e-1c2a-4d3b-9e8f-7a6b5c4d3e2f'),
    });
    expect(
      bytes(limitFor('/api/v1/super-admin/whatsapp/template-groups/x') ?? '10kb')
    ).toBeGreaterThan(templates.length);
  });
});
