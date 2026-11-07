/**
 * Write docs/audit-action-catalogue.md from the audit action registry.
 * Run from backend/: `npm run audit:catalogue` (after changing
 * src/audit/registry-actions.ts; a test fails until the catalogue matches).
 */
import fs from 'fs';
import path from 'path';
import { formatCatalogue } from '../audit/catalogue';

async function main(): Promise<void> {
  const target = path.resolve(__dirname, '../../../docs/audit-action-catalogue.md');
  fs.writeFileSync(target, await formatCatalogue(target));
  console.info(`Wrote ${path.relative(process.cwd(), target)}`);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
