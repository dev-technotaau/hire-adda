/**
 * The action catalogue (docs/audit-action-catalogue.md) matches the
 * registry. When this fails, run `npm run audit:catalogue` in backend/.
 *
 * Compared cell by cell, not through Prettier: Prettier 3 loads itself with a
 * dynamic import, which Jest can't run without --experimental-vm-modules (CI,
 * 7 Nov 2026). Prettier only pads the tables, so padding is all that's ignored.
 */
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import fs from 'fs';
import path from 'path';
import { renderCatalogue } from '../catalogue';
import { AUDIT_ACTIONS } from '../registry-actions';

const file = path.resolve(__dirname, '../../../../docs/audit-action-catalogue.md');

/** Markdown with its tables' padding, and the dashes of their alignment rows, made uniform. */
function comparable(markdown: string): string {
  return markdown
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) =>
      line.startsWith('|')
        ? line
            .split(/(?<!\\)\|/)
            .map((cell) => cell.trim())
            .map((cell) => (/^:?-+:?$/.test(cell) ? cell.replace(/-+/, '-') : cell))
            .join('|')
        : line.trimEnd()
    )
    .join('\n')
    .trim();
}

describe('audit action catalogue', () => {
  it('is up to date with the registry (npm run audit:catalogue)', () => {
    const written = fs.readFileSync(file, 'utf8');
    expect(comparable(written)).toBe(comparable(renderCatalogue()));
  });

  it('tells a stale catalogue apart', () => {
    const rendered = renderCatalogue();
    const stale = rendered.replace(/\| `[A-Z0-9_]+` \|[^\n]*\n/, '');
    expect(comparable(stale)).not.toBe(comparable(rendered));
  });

  it('lists every registered action', () => {
    const text = renderCatalogue();
    const missing = Object.keys(AUDIT_ACTIONS).filter((a) => !text.includes(`\`${a}\``));
    expect(missing).toEqual([]);
  });
});
