/**
 * Passwords are checked exactly as before the native library (utils/password.ts):
 * every hash bcryptjs made checks the same, a new hash still checks with
 * bcryptjs, and without the native library bcryptjs does the work.
 */
import bcryptjs from 'bcryptjs';

const warn = jest.fn();
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { warn: (...args: unknown[]) => warn(...args), info: jest.fn(), error: jest.fn() },
}));

import { hashPassword, PASSWORD_COST, verifyPassword } from '../password';

const A72 = 'a'.repeat(72);
/** Passwords people really have, and the awkward ones */
const PASSWORDS = {
  plain: 'Correct-Horse-9',
  unicode: 'pässwörd 日本語 🙂',
  empty: '',
  spaces: '   leading and trailing   ',
  nul: 'ab\u0000cd',
  exactly72: A72,
  longer: A72 + 'TAIL',
  multibyteAcross72: 'a'.repeat(71) + 'é' + 'zz',
};

beforeEach(() => warn.mockReset());

describe('a new hash', () => {
  it('is bcrypt at cost 12 in the $2b$ format, and bcryptjs checks it', async () => {
    expect(PASSWORD_COST).toBe(12);
    const hash = await hashPassword('Correct-Horse-9');
    expect(hash).toMatch(/^\$2b\$12\$[./A-Za-z0-9]{53}$/);
    expect(await bcryptjs.compare('Correct-Horse-9', hash)).toBe(true);
    expect(await bcryptjs.compare('correct-horse-9', hash)).toBe(false);
    expect(await verifyPassword('Correct-Horse-9', hash)).toBe(true);
  });
});

describe('every stored hash', () => {
  it('checks as bcryptjs checks it, for every kind of password', async () => {
    for (const [name, password] of Object.entries(PASSWORDS)) {
      const stored = await bcryptjs.hash(password, 4);
      expect([name, await verifyPassword(password, stored)]).toEqual([name, true]);
      const wrong = password + '!';
      expect([name, await verifyPassword(wrong, stored)]).toEqual([
        name,
        await bcryptjs.compare(wrong, stored),
      ]);
    }
  });

  it('keeps the 72-byte rule bcrypt always had', async () => {
    const stored = await bcryptjs.hash(A72 + 'ONE', 4);
    expect(await bcryptjs.compare(A72 + 'TWO', stored)).toBe(true);
    expect(await verifyPassword(A72 + 'TWO', stored)).toBe(true);
    expect(await verifyPassword('a'.repeat(71) + 'b', stored)).toBe(false);
  });

  it('includes the older $2a$ and $2y$ versions', async () => {
    // For a password this short the three versions hash alike: only the label differs
    const b = await bcryptjs.hash('Correct-Horse-9', 4);
    const a = b.replace(/^\$2b\$/, '$2a$');
    const y = b.replace(/^\$2b\$/, '$2y$');
    expect([a.slice(0, 4), y.slice(0, 4)]).toEqual(['$2a$', '$2y$']);
    expect(await bcryptjs.compare('Correct-Horse-9', a)).toBe(true);
    for (const stored of [a, y]) {
      expect(await verifyPassword('Correct-Horse-9', stored)).toBe(true);
      expect(await verifyPassword('nope', stored)).toBe(false);
    }
  });

  it('says no to a malformed hash, as bcryptjs does', async () => {
    for (const bad of ['', 'not-a-hash', '$2b$12$short', '$2b$04$' + 'x'.repeat(53)]) {
      expect(await bcryptjs.compare('pw', bad)).toBe(false);
      expect(await verifyPassword('pw', bad)).toBe(false);
    }
  });
});

describe('without the native library', () => {
  const load = (native: () => unknown): typeof import('../password') => {
    let mod!: typeof import('../password');
    jest.isolateModules(() => {
      jest.doMock('@node-rs/bcrypt', native);
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      mod = require('../password');
    });
    return mod;
  };

  it('hashes and checks with bcryptjs when its build is missing', async () => {
    const fallback = load(() => {
      throw new Error('Cannot find module @node-rs/bcrypt-linux-x64-gnu');
    });
    const hash = await fallback.hashPassword('Correct-Horse-9');
    expect(hash).toMatch(/^\$2b\$12\$/);
    expect(await fallback.verifyPassword('Correct-Horse-9', hash)).toBe(true);
    expect(await fallback.verifyPassword('nope', hash)).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('uses bcryptjs for a call the native library fails, and never logs the password', async () => {
    const failing = Object.assign(new Error('native failure'), { code: 'ERR_TEST' });
    const fallback = load(() => ({
      hash: async () => {
        throw failing;
      },
      verify: async () => {
        throw failing;
      },
    }));
    const stored = await bcryptjs.hash('Correct-Horse-9', 4);
    expect(await fallback.verifyPassword('Correct-Horse-9', stored)).toBe(true);
    expect(await fallback.hashPassword('Correct-Horse-9')).toMatch(/^\$2b\$12\$/);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/Correct-Horse-9|\$2b\$/);
  });
});
