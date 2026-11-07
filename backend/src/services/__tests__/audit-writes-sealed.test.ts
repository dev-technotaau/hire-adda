/**
 * Every audit entry is sealed (services/audit-seal.ts, 6 Nov 2026): code that
 * writes to prisma.auditLog directly passes its data through sealAuditEntry,
 * or the entry goes unsealed and can't be verified. Files are found on disk,
 * so new code is covered without touching this test.
 */
import fs from 'fs';
import path from 'path';

const SRC = path.resolve(__dirname, '../..');

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === '__tests__' || entry.name === 'node_modules' ? [] : sourceFiles(full);
    }
    const isSource =
      entry.name.endsWith('.ts') &&
      !entry.name.endsWith('.test.ts') &&
      !entry.name.endsWith('.d.ts');
    return isSource ? [full] : [];
  });
}

/** `{ data: ... }` that isn't sealed: neither sealAuditEntry(...) nor a list mapped through it. */
const UNSEALED = [
  /auditLog\.(create|createMany|upsert)\(\s*\{\s*data:(?!\s*(?:sealAuditEntry\(|[\w.]+\.map\(sealAuditEntry\)))/g,
  /auditLog\.(create|createMany|upsert)\(\s*\{\s*data\s*[,}]/g,
];

/**
 * Writes of entries sealed already, each with why: they must keep the seal
 * they have, so sealing them again would be wrong.
 */
const ALREADY_SEALED: Record<string, string> = {
  'audit/archive.ts':
    'restoring an archive puts entries back exactly as archived, seal and chain link included',
};

describe('audit entries are sealed', () => {
  it('finds the source files', () => {
    expect(sourceFiles(SRC).length).toBeGreaterThan(100);
  });

  it('passes every direct audit write through sealAuditEntry', () => {
    const unsealed: string[] = [];
    for (const file of sourceFiles(SRC)) {
      if (ALREADY_SEALED[path.relative(SRC, file).replace(/\\/g, '/')]) continue;
      const text = fs.readFileSync(file, 'utf8');
      for (const pattern of UNSEALED) {
        for (const match of text.matchAll(pattern)) {
          const line = text.slice(0, match.index).split('\n').length;
          unsealed.push(`${path.relative(SRC, file)}:${line}`);
        }
      }
    }
    expect(unsealed).toEqual([]);
  });
});
