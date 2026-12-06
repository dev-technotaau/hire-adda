/**
 * Pages that send a code from an email (30 Nov 2026): confirming an email, the
 * sign-up form, and a forgotten password. A code alone no longer says whose it
 * is, so each page sends that with it. A code works once, and it's sent as its
 * last digit is typed, so it's never sent twice. After a wrong one, there's
 * another try.
 */
import type { ReactNode } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@/test/utils';
import ForgotPasswordPage from '@/app/auth/forgot-password/page';
import VerifyEmailPage from '@/app/auth/verify-email/page';
import RoleRegisterForm from '@/components/auth/RoleRegisterForm';
import { showToast } from '@/components/ui/Toast';
import { broadcastLogin } from '@/lib/auth-channel';
import { authService } from '@/services/auth.service';

const mockRouter = { push: jest.fn(), replace: jest.fn(), prefetch: jest.fn() };
let mockParams = new URLSearchParams();
jest.mock('next/navigation', () => ({
  useRouter: () => mockRouter,
  usePathname: () => '/auth',
  useSearchParams: () => mockParams,
  useParams: () => ({}),
}));
// Steps change at once, without waiting for an animation to end
jest.mock('framer-motion', () => {
  const Plain = ({ children, className }: { children?: ReactNode; className?: string }) => (
    <div className={className}>{children}</div>
  );
  return {
    motion: { div: Plain },
    AnimatePresence: ({ children }: { children?: ReactNode }) => <>{children}</>,
  };
});
jest.mock('@/lib/firebase', () => ({}));
jest.mock('@/lib/auth-channel', () => ({ broadcastLogin: jest.fn() }));
jest.mock('@/lib/analytics/track', () => ({ analytics: { track: jest.fn() } }));
jest.mock('@/lib/analytics/funnel', () => ({
  errorCodeOf: () => 'ERROR',
  formFailed: jest.fn(),
  formSucceeded: jest.fn(),
  useFunnelStep: () => undefined,
}));
jest.mock('@/hooks/use-otp-config', () => ({
  useOtpConfig: () => ({
    LENGTH: 6,
    RESEND_COOLDOWN: 60,
    EXPIRY: 600,
    MAX_RESEND_ATTEMPTS: 5,
  }),
}));
jest.mock('@/hooks/use-security-config', () => ({
  usePasswordRules: () => ({
    MIN_LENGTH: 8,
    MAX_LENGTH: 128,
    REQUIRE_UPPERCASE: true,
    REQUIRE_LOWERCASE: true,
    REQUIRE_NUMBER: true,
    REQUIRE_SPECIAL: true,
  }),
}));
const mockRegister = jest.fn();
jest.mock('@/hooks/use-auth', () => ({ useAuth: () => ({ register: mockRegister }) }));
jest.mock('@/components/auth/Turnstile', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/common/LegalModal', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/support/AuthSupportFooter', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('@/components/ui/Toast', () => ({
  showToast: { success: jest.fn(), error: jest.fn(), info: jest.fn() },
}));
jest.mock('@/services/auth.service', () => ({
  authService: {
    verifyEmail: jest.fn(),
    resendEmailVerification: jest.fn(),
    forgotPassword: jest.fn(),
    resetPassword: jest.fn(),
  },
}));

const verifyEmail = jest.mocked(authService.verifyEmail);
const ok = <T,>(data: T) => ({ status: 'success' as const, message: '', data });

const EMAIL = 'asha@example.com';
const ACCOUNT = '0b8f6a0e-6c1f-4b6e-9d55-0d6f2f1f7a10';
const CODE = '482915';

const typeCode = (code: string) => {
  [...code].forEach((digit, i) => {
    fireEvent.change(screen.getByLabelText(`Digit ${i + 1}`), { target: { value: digit } });
  });
};
const codeShown = () =>
  [1, 2, 3, 4, 5, 6]
    .map((n) => (screen.getByLabelText(`Digit ${n}`) as HTMLInputElement).value)
    .join('');
const fill = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
/** Long enough for anything already on its way to be sent */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 30)));

beforeEach(() => {
  jest.clearAllMocks();
  sessionStorage.clear();
  mockParams = new URLSearchParams();
  verifyEmail.mockResolvedValue(ok({ signedIn: false }) as never);
  jest.mocked(authService.resendEmailVerification).mockResolvedValue(ok(null) as never);
  jest.mocked(authService.forgotPassword).mockResolvedValue(ok(null) as never);
  jest.mocked(authService.resetPassword).mockResolvedValue(ok(null) as never);
  mockRegister.mockResolvedValue(ok({ user: { id: 'user-1' } }));
});

// ── Confirming an email ───────────────────────────────────────────────

describe('the email’s button', () => {
  it('confirms at once, with the account its link names', async () => {
    mockParams = new URLSearchParams({ token: CODE, account: ACCOUNT });
    const { rerender } = render(<VerifyEmailPage />);
    expect(await screen.findByText('Email Verified!')).toBeInTheDocument();
    rerender(<VerifyEmailPage />);
    await settle();
    expect(verifyEmail.mock.calls).toEqual([[{ token: CODE, account: ACCOUNT }]]);
    fireEvent.click(screen.getByRole('button', { name: 'Continue to Login' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/auth/login');
  });

  it('goes on to the sign-in its link names (5 Dec 2026)', async () => {
    mockParams = new URLSearchParams({ token: CODE, account: ACCOUNT, role: 'employer' });
    render(<VerifyEmailPage />);
    expect(await screen.findByText('Email Verified!')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Continue to Login' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/auth/login/employer');
  });

  it('from an older email fills the code in and asks whose it is', async () => {
    mockParams = new URLSearchParams({ token: CODE });
    render(<VerifyEmailPage />);
    await settle();
    expect(verifyEmail).not.toHaveBeenCalled();
    expect(codeShown()).toBe(CODE);
    const submit = screen.getByRole('button', { name: 'Verify Email' });
    expect(submit).toBeDisabled();
    fill(/Email Address/, 'not an email');
    expect(submit).toBeDisabled();
    fill(/Email Address/, ` ${EMAIL} `);
    fireEvent.click(submit);
    expect(await screen.findByText('Email Verified!')).toBeInTheDocument();
    expect(verifyEmail.mock.calls).toEqual([[{ token: CODE, email: EMAIL }]]);
  });

  it('from an older email with the address in it still confirms at once', async () => {
    mockParams = new URLSearchParams({ token: CODE, email: EMAIL });
    render(<VerifyEmailPage />);
    expect(await screen.findByText('Email Verified!')).toBeInTheDocument();
    expect(verifyEmail.mock.calls).toEqual([[{ token: CODE, email: EMAIL }]]);
  });

  it('that has expired still lets them type a new code, and ask for one', async () => {
    mockParams = new URLSearchParams({ token: CODE, account: ACCOUNT });
    verifyEmail.mockRejectedValueOnce({ message: 'That code isn’t right, or has expired' });
    render(<VerifyEmailPage />);
    expect(await screen.findByText('That code isn’t right, or has expired')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Enter the Code Again' }));

    // A new code goes to an email, which this link doesn't name
    const resend = screen.getByRole('button', { name: 'Resend Code' });
    expect(resend).toBeDisabled();
    fill(/Email Address/, EMAIL);
    fireEvent.click(resend);
    await waitFor(() => expect(authService.resendEmailVerification).toHaveBeenCalledWith(EMAIL));
    await screen.findByText(/Resend in \d+s/);

    typeCode('111222');
    expect(await screen.findByText('Email Verified!')).toBeInTheDocument();
    expect(verifyEmail).toHaveBeenLastCalledWith({ token: '111222', email: EMAIL });
  });

  it('that failed needs no email to try its account’s code again', async () => {
    mockParams = new URLSearchParams({ token: CODE, account: ACCOUNT });
    verifyEmail.mockRejectedValueOnce({ message: 'No' });
    render(<VerifyEmailPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Enter the Code Again' }));
    expect(codeShown()).toBe('');
    typeCode('111222');
    expect(await screen.findByText('Email Verified!')).toBeInTheDocument();
    expect(verifyEmail).toHaveBeenLastCalledWith({ token: '111222', account: ACCOUNT });
  });
});

describe('typing the code', () => {
  beforeEach(() => sessionStorage.setItem('ha_auth_email', EMAIL));

  it('sends it at the last digit, with the email from signing in, once', async () => {
    render(<VerifyEmailPage />);
    expect(screen.getByText(EMAIL)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Email Address/)).toBeNull();
    typeCode(CODE.slice(0, 5));
    await settle();
    expect(verifyEmail).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Digit 6'), { target: { value: CODE[5] } });
    // At the same moment, so before it has been sent
    fireEvent.click(screen.getByRole('button', { name: 'Verify Email' }));
    expect(await screen.findByText('Email Verified!')).toBeInTheDocument();
    await settle();
    expect(verifyEmail.mock.calls).toEqual([[{ token: CODE, email: EMAIL }]]);
  });

  it('takes a pasted one, spaces and all', async () => {
    render(<VerifyEmailPage />);
    fireEvent.paste(screen.getByLabelText('Digit 1'), {
      clipboardData: { getData: () => ' 482 915 ' },
    });
    expect(await screen.findByText('Email Verified!')).toBeInTheDocument();
    expect(verifyEmail.mock.calls).toEqual([[{ token: CODE, email: EMAIL }]]);
  });

  it('gives another try after a wrong one, without a new code', async () => {
    verifyEmail.mockRejectedValueOnce({ message: 'That code isn’t right, or has expired' });
    render(<VerifyEmailPage />);
    typeCode('999999');
    fireEvent.click(await screen.findByRole('button', { name: 'Enter the Code Again' }));
    expect(codeShown()).toBe('');
    typeCode(CODE);
    expect(await screen.findByText('Email Verified!')).toBeInTheDocument();
    expect(verifyEmail).toHaveBeenCalledTimes(2);
    expect(authService.resendEmailVerification).not.toHaveBeenCalled();
  });
});

// ── Signing up ────────────────────────────────────────────────────────

describe('the sign-up form', () => {
  const toTheCode = async () => {
    render(<RoleRegisterForm role="CANDIDATE" />);
    fill(/^First Name/, 'Asha');
    fill(/^Last Name/, 'Rao');
    fill(/^Email Address/, EMAIL);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByLabelText(/^Confirm Password/);
    fill(/^Password/, 'Str0ng!pass');
    fill(/^Confirm Password/, 'Str0ng!pass');
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }));
    await screen.findByText('Verify Your Email');
    expect(mockRegister).toHaveBeenCalledTimes(1);
  };

  it('sends the code at the last digit, with their email, once, and signs them in', async () => {
    const user = { id: 'user-1', role: 'CANDIDATE', email: EMAIL };
    verifyEmail.mockResolvedValue(ok({ signedIn: true, user }) as never);
    await toTheCode();
    typeCode(CODE);
    fireEvent.click(screen.getByRole('button', { name: /^Verify & Continue/ }));
    await waitFor(() => expect(broadcastLogin).toHaveBeenCalledWith(user));
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith('/candidate'), {
      timeout: 4000,
    });
    expect(verifyEmail.mock.calls).toEqual([[{ token: CODE, email: EMAIL }]]);
  });

  it('sends them to sign in when the account wasn’t a new one', async () => {
    await toTheCode();
    typeCode(CODE);
    // This role's sign-in, not the chooser (5 Dec 2026)
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith('/auth/login/candidate'));
    expect(showToast.success).toHaveBeenCalledWith('Email verified! Please sign in.');
    expect(broadcastLogin).not.toHaveBeenCalled();
  });

  it('gives another try after a wrong one', async () => {
    verifyEmail.mockRejectedValueOnce({ message: 'That code isn’t right, or has expired' });
    await toTheCode();
    typeCode('999999');
    await waitFor(() =>
      expect(showToast.error).toHaveBeenCalledWith('That code isn’t right, or has expired'),
    );
    fireEvent.change(screen.getByLabelText('Digit 6'), { target: { value: '8' } });
    await waitFor(() =>
      expect(verifyEmail).toHaveBeenLastCalledWith({ token: '999998', email: EMAIL }),
    );
  });
});

// ── A forgotten password ──────────────────────────────────────────────

describe('a forgotten password', () => {
  it('is reset with the code and the email it went to', async () => {
    render(<ForgotPasswordPage />);
    fill(/^Email Address/, EMAIL);
    fireEvent.click(screen.getByRole('button', { name: 'Send Reset Code' }));
    await screen.findByLabelText('Digit 1');
    typeCode(CODE);
    fill(/^New Password/, 'Str0ng!pass');
    fill(/^Confirm Password/, 'Str0ng!pass');
    fireEvent.click(screen.getByRole('button', { name: 'Reset Password' }));
    expect(await screen.findByText('Password Reset!')).toBeInTheDocument();
    expect(jest.mocked(authService.resetPassword).mock.calls).toEqual([
      [
        {
          token: CODE,
          email: EMAIL,
          password: 'Str0ng!pass',
          confirmPassword: 'Str0ng!pass',
        },
      ],
    ]);
  });
});
