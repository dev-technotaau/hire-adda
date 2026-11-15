/**
 * The WhatsApp console's gate is positional and its permissions are a table —
 * this test makes both enforced.
 *
 * `super-admin-whatsapp.routes.ts` applies its whole access model with five
 * bare `router.use(...)` lines partway down the file (signed in, an admin role,
 * MFA, activity tracking, the permission map). Every route registered ABOVE
 * them is open to anyone, and nothing about a route's own source says which
 * side of the line it is on. (The WhatsApp Cloud Module guards its single app
 * password the same way.)
 *
 * The permission map is first-match-wins with a deliberately narrow fallback
 * (`whatsapp.inbox.view`), so a route added without a rule is not open — but it
 * is reachable by everyone who may read the inbox, whatever it does. So every
 * route must match a rule of its own.
 *
 * Read from the source rather than by loading the router: the route tree pulls
 * in every WhatsApp service, queue and the database client, and only the
 * declarations matter here.
 */

import fs from 'fs';
import path from 'path';
import { routeRows } from '../../audit/code-scan';
import { WHATSAPP_PERMISSION_RULES } from '../../config/permission-maps';

const FILE = 'super-admin-whatsapp.routes.ts';
const source = fs.readFileSync(path.join(__dirname, '..', FILE), 'utf8');
const lineOf = (index: number) => source.slice(0, index).split('\n').length;

/** The chain, in order, exactly as the file must declare it. */
const GATE = [
  'router.use(protect);',
  'router.use(restrictTo(Role.ADMIN, Role.SUPER_ADMIN));',
  'router.use(requireMfaEnabled);',
  'router.use(trackAdminActivity);',
  'router.use(enforcePermissionMap(WHATSAPP_PERMISSION_RULES, WHATSAPP_FALLBACK));',
];

/** The same compile as middleware/require-permission.ts */
const rules = WHATSAPP_PERMISSION_RULES.map((r) => {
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

const routes = routeRows().filter((r) => r.file === FILE);
// The console's routes; the server-to-server conversion ingest has its own router
const consoleRoutes = routes.filter(
  (r) => !/IngestRouter\./.test(source.split('\n')[r.line - 1] ?? '')
);

describe('super-admin-whatsapp.routes — the gate', () => {
  it('declares the whole chain, in order, once', () => {
    let from = 0;
    for (const line of GATE) {
      const at = source.indexOf(line, from);
      expect({ line, found: at >= 0 }).toEqual({ line, found: true });
      expect(source.indexOf(line, at + 1)).toBe(-1);
      from = at;
    }
  });

  it('leaves no route registered in front of it', () => {
    const gateLine = lineOf(source.indexOf(GATE[0]));
    const ungated = routes.filter((r) => r.line < gateLine).map((r) => `${r.key} (line ${r.line})`);
    expect(ungated).toEqual([]);
  });

  it('reads the routes', () => {
    // A refactor that empties the scan must not pass the next test vacuously
    expect(consoleRoutes.length).toBeGreaterThan(150);
  });

  it('gives every route a permission rule of its own, not the fallback', () => {
    const unmapped = consoleRoutes
      .filter((r) => {
        const sample = r.path.replace(/:[A-Za-z_][A-Za-z0-9_]*/g, 'x1');
        return !rules.some(
          (c) => (c.method === '*' || c.method === r.method) && c.regex.test(sample)
        );
      })
      .map((r) => `${r.key} (line ${r.line})`);
    expect(unmapped).toEqual([]);
  });

  it('gates the server-to-server conversion ingest with its own key', () => {
    const ingest = source.slice(source.indexOf('export const conversionIngestRouter'));
    expect(ingest).toMatch(
      /conversionIngestRouter\.post\(\s*'\/conversions',\s*requireConversionApiKey,/
    );
  });
});
