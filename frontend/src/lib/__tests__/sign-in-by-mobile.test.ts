/**
 * Naming the account by email or mobile number (5 Dec 2026): the candidate
 * and employer sign-in and the forgotten-password form take one of the two,
 * never both, and the sign-in hands whichever it was to the next page without
 * putting it in the address. The staff portal still signs in by email only.
 */
import {
  accountNamingIssue,
  forgotPasswordSchema,
  loginSchema,
  roleLoginSchema,
} from '@/validators/auth';
import {
  handOffAuthEmail,
  handOffAuthPhone,
  readHandedOffEmail,
  readHandedOffPhone,
} from '../auth-email-handoff';

const NUMBER = '+919800000001';

describe('naming the account', () => {
  it('takes the email or the mobile number, never both, never neither', () => {
    expect(accountNamingIssue({ email: 'asha@example.com' })).toBeNull();
    expect(accountNamingIssue({ mobileNumber: NUMBER })).toBeNull();
    expect(accountNamingIssue({ email: 'asha@example.com', mobileNumber: NUMBER })).toEqual({
      path: 'mobileNumber',
      message: 'Use your email address or your mobile number, not both',
    });
    expect(accountNamingIssue({ email: '', mobileNumber: '' })).toEqual({
      path: 'email',
      message: 'Enter your email address or your mobile number',
    });
  });
});

describe('the candidate and employer sign-in', () => {
  const signIn = (fields: Record<string, unknown>) =>
    roleLoginSchema.safeParse({ email: '', mobileNumber: '', password: 'secret', ...fields });

  it('signs in by email, or by a mobile number from the phone field', () => {
    expect(signIn({ email: 'asha@example.com' }).success).toBe(true);
    expect(signIn({ mobileNumber: NUMBER }).success).toBe(true);
    // A disabled field can come back empty, or not at all
    expect(signIn({ email: undefined, mobileNumber: NUMBER }).success).toBe(true);
  });

  it('refuses both, neither, and either one malformed', () => {
    const refused = (fields: Record<string, unknown>) => {
      const result = signIn(fields);
      return result.success ? [] : result.error.issues.map((issue) => issue.message);
    };
    expect(refused({ email: 'asha@example.com', mobileNumber: NUMBER })).toContain(
      'Use your email address or your mobile number, not both',
    );
    expect(refused({})).toContain('Enter your email address or your mobile number');
    expect(refused({ email: 'not-an-email' })).toContain('Please enter a valid email address');
    expect(refused({ mobileNumber: '+9112' })).toContain('Please enter a valid phone number');
    expect(refused({ mobileNumber: NUMBER, password: '' })).toContain('Password is required');
  });

  it('leaves the staff portal’s sign-in by email only', () => {
    expect(loginSchema.safeParse({ email: 'admin@example.com', password: 'x' }).success).toBe(true);
    expect(loginSchema.safeParse({ mobileNumber: NUMBER, password: 'x' }).success).toBe(false);
  });
});

describe('the forgotten-password form', () => {
  it('sends the code by email or by text, to one of the two', () => {
    expect(forgotPasswordSchema.safeParse({ email: 'asha@example.com' }).success).toBe(true);
    expect(forgotPasswordSchema.safeParse({ email: '', mobileNumber: NUMBER }).success).toBe(true);
    expect(
      forgotPasswordSchema.safeParse({ email: 'asha@example.com', mobileNumber: NUMBER }).success,
    ).toBe(false);
    expect(forgotPasswordSchema.safeParse({ email: '', mobileNumber: '' }).success).toBe(false);
  });
});

describe('handing over what the sign-in named', () => {
  beforeEach(() => window.sessionStorage.clear());

  it('keeps the email or the mobile number, never both, and never in the address', () => {
    handOffAuthEmail('asha@example.com');
    expect(readHandedOffEmail()).toBe('asha@example.com');
    expect(readHandedOffPhone()).toBe('');

    handOffAuthPhone(NUMBER);
    expect(readHandedOffPhone()).toBe(NUMBER);
    expect(readHandedOffEmail()).toBe('');

    handOffAuthEmail('ravi@example.com');
    expect(readHandedOffPhone()).toBe('');
    expect(window.location.href).not.toContain('example.com');
  });

  it('forgets it when there is nothing to hand over', () => {
    handOffAuthPhone(NUMBER);
    handOffAuthPhone('');
    expect(readHandedOffPhone()).toBe('');
  });
});
