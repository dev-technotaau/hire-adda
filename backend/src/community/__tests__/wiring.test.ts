/**
 * How the feed is connected to the rest of the API (PLAN.md 6.10, 7.1, 7.7,
 * 10): permissions and roles, audit entries, limits, jobs and tables.
 */
jest.mock('../../config/prisma', () => ({ __esModule: true, default: {}, prisma: {} }));
jest.mock('../../config/redis', () => ({
  __esModule: true,
  // The rate limiter loads its script, and gets its id
  redis: { status: 'end', call: jest.fn(async () => 'script') },
}));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import fs from 'fs';
import path from 'path';
import { AUDIT_ACTIONS } from '../../audit/registry-actions';
import { getPermission, isKnownPermission } from '../../config/permissions';
import { COMMUNITY_KEYS } from '../access';

const SRC = path.resolve(__dirname, '../..');
const read = (file: string) => fs.readFileSync(path.join(SRC, file), 'utf8');
const ROUTES = read('routes/super-admin-community.routes.ts');

/** Each `router.get(…)`, `router.post(…)` and so on, as written */
const routes = ROUTES.split(/\nrouter\.(?=(?:get|post|put|patch|delete)\()/)
  .slice(1)
  .map((text) => ({
    method: text.slice(0, text.indexOf('(')),
    path: /'([^']+)'/.exec(text)?.[1] ?? '',
    text,
  }));

describe('permissions', () => {
  it.each([...COMMUNITY_KEYS])('%s can be granted', (key) => {
    expect(isKnownPermission(key)).toBe(true);
    expect(getPermission(key)?.superAdminOnly).toBeFalsy();
  });

  it('marks deleting and exporting as sensitive', () => {
    expect(getPermission('community.posts.delete')?.sensitive).toBe(true);
    expect(getPermission('community.posts.export')?.sensitive).toBe(true);
  });

  it('are checked on every staff route', () => {
    expect(routes.length).toBeGreaterThan(40);
    const open = routes.filter(
      (r) =>
        !/\n {2}(?:requirePermission\(|requireAnyPermission\(|writes,|writesOrBulk,|bulk,|insightsOnly,|lists,)/.test(
          r.text
        )
    );
    expect(open.map((r) => `${r.method} ${r.path}`)).toEqual([]);
  });

  it('only open the lists to someone who just writes posts, knowing who they are', () => {
    expect(ROUTES).toContain(
      "const lists = requireAnyPermission('community.posts.view', 'community.posts.create');"
    );
    const open = routes.filter((r) => /\n {2}lists,/.test(r.text));
    expect(open.map((r) => r.path)).toEqual(['/posts', '/posts/ids', '/posts/options']);
    // list.ts shows them only their own drafts (`mayList`)
    open.forEach((r) =>
      expect(r.text).toMatch(/(?:listPosts|matchingIds|listOptions)\([^;]*actor/)
    );
  });

  it('Bulk Post needs its own for everything about a batch', () => {
    expect(ROUTES).toContain("const bulk = requirePermission('community.bulk');");
    const batches = routes.filter((r) => r.path.startsWith('/batches'));
    expect(batches.length).toBeGreaterThan(20);
    batches.forEach((r) => expect(r.text).toMatch(/\n {2}bulk,/));
    const undo = batches.find((r) => r.path === '/batches/:id/undo');
    expect(undo?.text).toContain("requirePermission('community.posts.delete')");
  });

  it('give Community Manager everything except changing Settings (D16)', () => {
    const service = read('services/permission.service.ts');
    const manager = service.slice(service.indexOf("slug: 'community-manager'"));
    const keys = manager.slice(0, manager.indexOf('],')).match(/'community\.[a-z._]+'/g) ?? [];
    expect(keys.map((k) => k.slice(1, -1)).sort()).toEqual(
      COMMUNITY_KEYS.filter((key) => key !== 'community.settings.edit').sort()
    );
  });

  it('let Read Only Auditor only look', () => {
    const service = read('services/permission.service.ts');
    const auditor = service.slice(
      service.indexOf("slug: 'read-only-auditor'"),
      service.indexOf("slug: 'assisted-hiring-specialist'")
    );
    const keys = [...new Set(auditor.match(/'community\.[a-z._]+'/g))];
    expect(keys.length).toBeGreaterThan(0);
    keys.forEach((key) => expect(key).toMatch(/\.view'$/));
  });

  it('sign people in before any route', () => {
    const first = ROUTES.search(/\nrouter\.(get|post|put|delete)\(/);
    expect(ROUTES.indexOf('router.use(protect, restrictTo(')).toBeLessThan(first);
  });
});

describe('the audit log', () => {
  it('has an entry for every staff change, or says why not', () => {
    const exempt = read('audit/route-exemptions.ts');
    const list = exempt.slice(exempt.indexOf("'super-admin-community.routes.ts'"));
    const missing = routes
      .filter((r) => r.method !== 'get' && !r.text.includes('audit('))
      .map((r) => `${r.method.toUpperCase()} ${r.path}`)
      .filter((key) => !list.includes(`'${key}'`));
    expect(missing).toEqual([]);
  });

  it('knows every action the feed records', () => {
    const files = fs
      .readdirSync(path.join(SRC, 'community'), { recursive: true })
      .map(String)
      .filter((f) => f.endsWith('.ts') && !f.includes('__tests__'))
      .map((f) => read(path.join('community', f)));
    const used = new Set(
      [ROUTES, ...files].flatMap(
        (text) => text.match(/'COMMUNITY_(?:[A-Z]+_)+[A-Z]+'/g)?.map((a) => a.slice(1, -1)) ?? []
      )
    );
    const actions = [...used].filter((name) =>
      [ROUTES, ...files].some(
        (text) =>
          text.includes(`communityAudit('${name}'`) ||
          text.includes(`recordSystemChanges(\n    '${name}'`) ||
          text.includes(`recordSystemChanges('${name}'`) ||
          text.includes(`audit('${name}'`)
      )
    );
    expect(actions.length).toBeGreaterThan(25);
    expect(actions.filter((a) => !AUDIT_ACTIONS[a])).toEqual([]);
  });

  it('never records a post’s words or anyone’s details when something is refused', () => {
    const audits = ROUTES.match(/\baudit\('[^)]*\)/g) ?? [];
    expect(audits.length).toBeGreaterThan(35);
    expect(audits.filter((call) => !call.endsWith(', PRIVATE)'))).toEqual([]);
    const hidden = ROUTES.slice(ROUTES.indexOf('const PRIVATE = {')).split('};')[0];
    // Every field of these routes' requests that can hold them
    for (const field of [
      'content',
      'add',
      'remove',
      'publisher',
      'name',
      'line',
      'forAll',
      'url',
      'overrideReason',
      'reason',
      'details',
      'words',
      'filters',
    ]) {
      expect(hidden).toContain(`'${field}'`);
    }
    // Nor the error's message: it can quote them
    expect(ROUTES).toContain('res.locals.auditReason = refusalCodes(err);');
  });
});

describe('formatting, sizes and limits', () => {
  it('cleans rich text before checking any post that’s sent', () => {
    const code = (text: string) => text.split('wrap(')[0].replace(/\/\*[\s\S]*?\*\//g, '');
    const takePosts = routes.filter((r) => /\b(?:contentSchema|save|send)\b/.test(code(r.text)));
    expect(takePosts.length).toBeGreaterThan(8);
    const uncleaned = takePosts.filter((r) => {
      const rich = r.text.indexOf('\n  rich,');
      return rich === -1 || rich > r.text.indexOf('validate(');
    });
    expect(uncleaned.map((r) => `${r.method} ${r.path}`)).toEqual([]);
  });

  it('accepts the longest post, for signed-in staff only', () => {
    const limits = read('config/body-limits.ts');
    const block = limits.slice(0, limits.indexOf("'/api/v1/super-admin/community'"));
    const settings = block.slice(block.lastIndexOf('limit:'));
    expect(settings).toMatch(/limit: '4mb'/);
    expect(settings).toContain('sessionOnly: true');
  });

  it('counts the editor’s saves by themselves, before sign-in is checked', () => {
    expect(ROUTES.indexOf('communityEditorLimiter(req, res, next)')).toBeLessThan(
      ROUTES.indexOf('router.use(protect')
    );
    const { isCommunityEditor } = jest.requireActual('../../middleware/rate-limit');
    const is = (originalUrl: string) => isCommunityEditor({ originalUrl });
    const base = '/api/v1/super-admin/community/posts';
    const id = '00000000-0000-4000-8000-000000000001';
    expect(is(`${base}/${id}/autosave`)).toBe(true);
    expect(is(`${base}/preview?x=1`)).toBe(true);
    expect(is(`${base}/check`)).toBe(true);
    expect(is(`${base}/${id}/publish`)).toBe(false);
    expect(is(`${base}/${id}`)).toBe(false);
    expect(is('/api/v1/super-admin/users/preview')).toBe(false);
  });
});

describe('jobs', () => {
  it('runs every job it schedules, and nothing else', () => {
    const scheduled = [
      ...read('jobs/community.queue.ts').matchAll(/scheduleRecurring\('([^']+)'/g),
    ].map((m) => m[1]);
    const handled = [...read('jobs/scheduler.worker.ts').matchAll(/case '(community-[^']+)'/g)].map(
      (m) => m[1]
    );
    expect(scheduled).toHaveLength(4);
    expect(handled.sort()).toEqual([...scheduled].sort());
    expect(read('jobs/index.ts')).toContain("import './community.queue'");
    expect(read('jobs/worker-leader.ts')).toContain('createCommunityWorker()');
  });

  it('tells whoever is waiting when a job they’re waiting for has failed for good', () => {
    const worker = read('jobs/community.worker.ts');
    const givenUp = worker.slice(worker.indexOf('async function giveUp'));
    for (const name of ['check-media', 'read-import', 'run-import', 'undo-import']) {
      expect(givenUp).toContain(`case '${name}'`);
    }
  });

  it('can run every job its queue takes', () => {
    const names = [...read('jobs/community.queue.ts').matchAll(/^ {2}'([a-z-]+)': \{/gm)].map(
      (m) => m[1]
    );
    const worker = read('jobs/community.worker.ts');
    expect(names.length).toBeGreaterThan(3);
    names.forEach((name) => expect(worker).toContain(`case '${name}'`));
  });
});

describe('a separate system (PLAN.md 7.1)', () => {
  const schema = fs.readFileSync(path.resolve(SRC, '../prisma/schema.prisma'), 'utf8');
  const models = [...schema.matchAll(/\nmodel (Community\w+) \{([\s\S]*?)\n\}/g)];

  it('links to no company, candidate, job or account', () => {
    expect(models.length).toBe(19);
    for (const [, name, body] of models) {
      const related = [...body.matchAll(/@relation\(/g)].length;
      const lines = body.split('\n').filter((l) => l.includes('@relation('));
      expect(lines).toHaveLength(related);
      lines.forEach((line) => expect(`${name}:${line}`).toMatch(/: *\s+\w+\s+Community\w+\??\s/));
    }
  });

  it('is never read by job search, matching, alerts or the job feeds', () => {
    const outside = ['services', 'matching', 'ingest', 'controllers', 'kafka']
      .flatMap((dir) =>
        fs
          .readdirSync(path.join(SRC, dir), { recursive: true })
          .map((f) => path.join(dir, String(f)))
      )
      .filter((f) => f.endsWith('.ts') && !f.includes('__tests__'));
    const users = outside
      .filter((f) => /prisma\.community[A-Z]/.test(read(f)))
      .map((f) => f.split(path.sep).join('/'));
    // Only staff's counts and notices: the dashboard, the sidebar and the panel
    expect(users.sort()).toEqual([
      'services/admin-insights.service.ts',
      'services/nav-counters.service.ts',
      'services/staff-work-items.ts',
    ]);
  });

  it('adds tables and types, and changes nothing that exists', () => {
    const sql = fs.readFileSync(
      path.resolve(SRC, '../prisma/migrations/20261130200000_community_feed/migration.sql'),
      'utf8'
    );
    expect(sql).not.toMatch(/\[dotenv@/);
    expect(sql).not.toMatch(/\b(?:DROP|TRUNCATE|DELETE FROM|RENAME|ALTER COLUMN)\b/i);
    const touched = [...sql.matchAll(/(?:CREATE TABLE IF NOT EXISTS|ALTER TABLE|\bON) "(\w+)"/g)];
    touched.forEach((m) => expect(m[1]).toMatch(/^Community/));
    // Safe to run again
    expect(sql).not.toMatch(/CREATE TABLE (?!IF NOT EXISTS)/);
    expect(sql).not.toMatch(/CREATE (?:UNIQUE )?INDEX (?!IF NOT EXISTS)/);
    const created = [...sql.matchAll(/CREATE TABLE IF NOT EXISTS "(\w+)"/g)].map((m) => m[1]);
    expect(created.sort()).toEqual(models.map((m) => m[1]).sort());
  });
});
