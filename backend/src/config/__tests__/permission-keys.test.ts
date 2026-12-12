import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isKnownPermission } from '../permissions';

/**
 * Every permission named outside the registry is in it (12 Dec 2026).
 *
 * `analytics.agents` went into a backend route and the website's list, but
 * not into config/permissions.ts. requirePermission() refuses an unknown key
 * when its route file loads, so the new backend crash-looped in its canary
 * (873d2648). No test loaded that route file, so CI stayed green.
 */
const SRC = join(__dirname, '../..');
const WEBSITE_LIST = join(SRC, '../../frontend/src/constants/permissions.ts');

/** The literal keys of every requirePermission(…) and requireAnyPermission(…) call, with their files */
function routeKeys(): Map<string, string[]> {
  const found = new Map<string, string[]>();
  const files = (readdirSync(SRC, { recursive: true }) as string[]).filter(
    (file) => file.endsWith('.ts') && !file.endsWith('.d.ts') && !file.includes('__tests__')
  );
  for (const file of files) {
    const text = readFileSync(join(SRC, file), 'utf8');
    for (const call of text.matchAll(/require(?:Any)?Permission\(([^)]*)\)/g)) {
      for (const key of call[1].matchAll(/'([^']+)'/g)) {
        found.set(key[1], [...(found.get(key[1]) ?? []), file]);
      }
    }
  }
  return found;
}

/** The values of the website's PERMISSIONS list (frontend/src/constants/permissions.ts) */
function websiteKeys(): string[] {
  const text = readFileSync(WEBSITE_LIST, 'utf8');
  const values = [...text.matchAll(/^\s+[A-Z0-9_]+:\s*'([a-z0-9_.]+)',?\s*(?:\/\/.*)?$/gm)];
  return [...new Set(values.map((m) => m[1]))];
}

describe('permission keys named outside the registry', () => {
  it('every key a backend route requires is in the registry', () => {
    const keys = routeKeys();
    // The scan itself still finds the routes (179 keys on 12 Dec 2026)
    expect(keys.size).toBeGreaterThan(100);
    const unknown = [...keys]
      .filter(([key]) => !isKnownPermission(key))
      .map(([key, files]) => `${key} (${files.join(', ')})`);
    expect(unknown).toEqual([]);
  });

  it('every key the website names is in the registry', () => {
    const keys = websiteKeys();
    // The list is still read (295 keys on 12 Dec 2026)
    expect(keys.length).toBeGreaterThan(200);
    expect(keys.filter((key) => !isKnownPermission(key))).toEqual([]);
  });
});
