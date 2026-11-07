/**
 * The action catalogue (docs/audit-action-catalogue.md) matches the
 * registry. When this fails, run `npm run audit:catalogue` in backend/.
 */
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import fs from 'fs';
import path from 'path';
import { formatCatalogue, renderCatalogue } from '../catalogue';
import { AUDIT_ACTIONS } from '../registry-actions';

const file = path.resolve(__dirname, '../../../../docs/audit-action-catalogue.md');

describe('audit action catalogue', () => {
  it('is up to date with the registry (npm run audit:catalogue)', async () => {
    const written = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    expect(written).toBe(await formatCatalogue(file));
  });

  it('lists every registered action', () => {
    const text = renderCatalogue();
    const missing = Object.keys(AUDIT_ACTIONS).filter((a) => !text.includes(`\`${a}\``));
    expect(missing).toEqual([]);
  });
});
