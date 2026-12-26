/**
 * What a person's name may be, wherever an account gets one (26 Dec 2026).
 * Our emails greet people by it, so at sign-up, before anyone has confirmed
 * the address, it can't be a message of someone else's.
 */
import fs from 'fs';
import path from 'path';
import { registerSchema, updateProfileSchema } from '../../schemas/auth.schema';
import {
  startOnboardingBodySchema,
  submitClaimBodySchema,
} from '../../schemas/company-claim.schema';
import {
  createAdminSchema,
  createUserSchema,
  updateUserProfileSchema,
} from '../../schemas/super-admin.schema';
import { PERSON_NAME, providerName } from '../person-name';

const SCHEMAS = path.resolve(__dirname, '../../schemas');
const WEBSITE_RULES = path.resolve(__dirname, '../../../../frontend/src/utils/validation.ts');

const signUp = {
  email: 'asha@example.com',
  password: 'A-good-one-1',
  role: 'CANDIDATE',
  agreedToTerms: true,
};
/** Every request that names a person, with what it says about the first name */
const asks = {
  'sign-up': (firstName: string) =>
    registerSchema.safeParse({ body: { ...signUp, firstName, lastName: 'Rao' } }),
  'the profile page': (firstName: string) =>
    updateProfileSchema.safeParse({ body: { firstName, lastName: 'Rao' } }),
  'staff creating an admin': (firstName: string) =>
    createAdminSchema.safeParse({ body: { ...signUp, firstName, lastName: 'Rao' } }),
  'staff creating a user': (firstName: string) =>
    createUserSchema.safeParse({ body: { ...signUp, firstName, lastName: 'Rao' } }),
  'staff editing a user': (firstName: string) =>
    updateUserProfileSchema.safeParse({ body: { firstName } }),
  'a company claim': (firstName: string) => submitClaimBodySchema.safeParse({ firstName }),
  'setting up a claimed company': (firstName: string) =>
    startOnboardingBodySchema.safeParse({ firstName }),
};
const complaint = (ask: keyof typeof asks, name: string): string | undefined =>
  asks[ask](name).error?.issues.find((i) => i.path.includes('firstName'))?.message;

describe.each(Object.keys(asks) as Array<keyof typeof asks>)('%s', (ask) => {
  it('takes a name, spaces around it aside', () => {
    for (const name of ['Asha', "D'Souza", 'Anne-Marie', 'Mohammed Arif', '  Asha  ']) {
      expect(complaint(ask, name)).toBeUndefined();
    }
  });

  it('refuses anything that isn’t one, and says why', () => {
    for (const name of ['Visit evil.com', 'asha@evil.com', 'Win 5000', 'a/b', 'Asha 🎁']) {
      expect(complaint(ask, name)).toBe(
        'First name can only contain letters, spaces, hyphens, and apostrophes'
      );
    }
    expect(complaint(ask, '   ')).toBe('First name is required');
    expect(complaint(ask, 'a'.repeat(51))).toBe('First name must be at most 50 characters');
  });
});

it('is saved without the spaces around it', () => {
  expect(asks['sign-up']('  Asha  ').data?.body.firstName).toBe('Asha');
});

it('is asked by one rule: no request has a looser one of its own', () => {
  const others: string[] = [];
  for (const file of fs.readdirSync(SCHEMAS).filter((f) => f.endsWith('.ts'))) {
    const text = fs.readFileSync(path.join(SCHEMAS, file), 'utf8');
    for (const [line] of text.matchAll(/^\s*(?:firstName|lastName):.*$/gm)) {
      if (!line.includes('personName(')) others.push(`${file}: ${line.trim()}`);
    }
  }
  expect(others).toEqual([]);
});

it('is the website’s own rule, so its forms never pass what the API refuses', () => {
  const rule = /nameSchema = z([\s\S]*?);/.exec(fs.readFileSync(WEBSITE_RULES, 'utf8'))?.[1] ?? '';
  expect(rule).toContain(`.regex(${PERSON_NAME.toString()}`);
  expect(rule).toContain('.max(50,');
});

describe('a name from Google or LinkedIn', () => {
  it('stays as it is when it is a name, in any script', () => {
    for (const name of ['Asha', "D'Souza", 'José', 'प्रिया', 'Anne-Marie van der Berg']) {
      expect(providerName(name)).toBe(name);
    }
  });

  it('keeps only the letters of anything else', () => {
    expect(providerName('Visit evil.com now')).toBe('Visit evil com now');
    expect(providerName('<a href="https://evil.com">Asha</a>')).toBe(
      'a href https evil com Asha a'
    );
    expect(providerName('S.K. Sharma')).toBe('S K Sharma');
    expect(providerName('x'.repeat(80))).toHaveLength(50);
    for (const nothing of ['', '  ', '1234', "'-'", null, undefined]) {
      expect(providerName(nothing)).toBeNull();
    }
  });
});
