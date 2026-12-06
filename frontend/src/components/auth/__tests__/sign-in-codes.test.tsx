/**
 * A sign-in that waits for a code (6 Dec 2026): with the right password, a
 * mobile number not verified yet gets a code by text, and an email not
 * confirmed yet gets one by email. Each is asked for on the sign-in page, in
 * the same step the sign-up form uses, and the sign-in goes on with it,
 * bringing the sign-in's own token instead of a new CAPTCHA. A CAPTCHA token
 * works once, so every sign-in the password step sends gets a fresh one.
 */
import type { ReactNode } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@/test/utils';
import RoleLoginForm from '@/components/auth/RoleLoginForm';
import { showToast } from '@/components/ui/Toast';
import { ROLE_DASHBOARDS } from '@/constants/routes';
import { readHandedOffEmail } from '@/lib/auth-email-handoff';

const mockRouter = { push: jest.fn(), replace: jest.fn(), prefetch: jest.fn() };
jest.mock('next/navigation', () => ({
  useRouter: () => mockRouter,
  usePathname: () => '/auth/login/candidate',
  useSearchParams: () => new URLSearchParams(),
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
  trackFunnelStep: jest.fn(),
  useFunnelStep: () => undefined,
}));
jest.mock('@/hooks/use-otp-config', () => ({
  useOtpConfig: () => ({ LENGTH: 6, RESEND_COOLDOWN: 60, EXPIRY: 600, MAX_RESEND_ATTEMPTS: 5 }),
}));
const mockLogin = jest.fn();
jest.mock('@/hooks/use-auth', () => ({ useAuth: () => ({ login: mockLogin }) }));
jest.mock('@/services/webauthn.service', () => ({ webauthnService: {} }));
jest.mock('@simplewebauthn/browser', () => ({ startAuthentication: jest.fn() }));
jest.mock('@/components/support/AuthSupportFooter', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('@/components/ui/Toast', () => ({
  showToast: { success: jest.fn(), error: jest.fn(), info: jest.fn() },
}));
// The widget solves at once, with a new token each time it's made
let mockWidgets = 0;
jest.mock('@/components/auth/Turnstile', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    __esModule: true,
    TURNSTILE_ENABLED: true,
    default: function MockTurnstile({ onSuccess }: { onSuccess: (token: string) => void }) {
      useEffect(() => {
        mockWidgets += 1;
        onSuccess(`captcha-${mockWidgets}`);
      }, [onSuccess]);
      return null;
    },
  };
});

const EMAIL = 'asha@example.com';
const NUMBER = '+919800000001';
const PASSWORD = 'Secret-pass1';
const CODE = '482915';
const USER = { id: 'user-1', role: 'CANDIDATE', email: EMAIL };

const ok = (data: Record<string, unknown>) => ({ status: 'success', message: '', data });
/** The API's answer that asks for a code */
const waiting = (code: string, details: Record<string, unknown> = {}) => ({
  status: 'fail',
  statusCode: 403,
  code,
  message: 'Enter the code we sent',
  details: { signInStep: 'step-1', codeSent: true, resendIn: 60, ...details },
});
const failed = (code: string, message: string, statusCode = 400) => ({
  status: 'fail',
  statusCode,
  code,
  message,
});

const fill = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const typeCode = (code: string) => {
  [...code].forEach((digit, i) => {
    fireEvent.change(screen.getByLabelText(`Digit ${i + 1}`), { target: { value: digit } });
  });
};
const codeShown = () =>
  [1, 2, 3, 4, 5, 6]
    .map((n) => (screen.getByLabelText(`Digit ${n}`) as HTMLInputElement).value)
    .join('');
/** Long enough for anything already on its way to be sent */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 30)));

/** The first two steps: the account, then the password */
async function signIn(by: { email: string } | { mobileNumber: string }) {
  render(<RoleLoginForm role="candidate" />);
  if ('email' in by) fill(/Email Address/i, by.email);
  else fill(/Mobile Number/i, by.mobileNumber.replace('+91', ''));
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  await screen.findByLabelText(/^Password/i);
  fill(/^Password/i, PASSWORD);
  // The widget's token arrives once the step is shown, as a person types
  await settle();
  fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
  await settle();
}

beforeEach(() => {
  jest.clearAllMocks();
  sessionStorage.clear();
  mockWidgets = 0;
});

describe('a mobile number not verified yet', () => {
  it('is verified with the texted code in the email’s own step, then signed in', async () => {
    mockLogin
      .mockRejectedValueOnce(waiting('MOBILE_NOT_VERIFIED'))
      .mockResolvedValueOnce(ok({ user: USER }));
    await signIn({ mobileNumber: NUMBER });

    // The password step sent the CAPTCHA
    expect(mockLogin).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ mobileNumber: NUMBER, password: PASSWORD }),
      'captcha-1',
    );
    expect(screen.getByText('Verify Your Mobile Number')).toBeInTheDocument();
    expect(screen.getByText(NUMBER)).toBeInTheDocument();
    expect(screen.getByText(/Enter the 6-digit code we sent to/)).toBeInTheDocument();
    expect(screen.getByText('Resend in 60s')).toBeInTheDocument();
    expect(showToast.success).toHaveBeenCalledWith('We’ve sent a code to your mobile number.');

    typeCode(CODE);
    await settle();
    // The code, with the sign-in's own token and no CAPTCHA
    expect(mockLogin).toHaveBeenCalledTimes(2);
    expect(mockLogin).toHaveBeenLastCalledWith(
      expect.objectContaining({
        mobileNumber: NUMBER,
        password: PASSWORD,
        mobileCode: CODE,
        signInStep: 'step-1',
      }),
      undefined,
    );
    expect(mockRouter.replace).toHaveBeenCalledWith(ROLE_DASHBOARDS.CANDIDATE);
    expect(showToast.success).toHaveBeenCalledWith('Welcome back!');
  });

  it('then the email, if it isn’t confirmed: the code it went to, by the email the API names', async () => {
    mockLogin
      .mockRejectedValueOnce(waiting('MOBILE_NOT_VERIFIED'))
      .mockRejectedValueOnce(
        waiting('EMAIL_NOT_VERIFIED', { signInStep: 'step-2', email: 'account@example.com' }),
      )
      .mockResolvedValueOnce(ok({ user: USER }));
    await signIn({ mobileNumber: NUMBER });
    typeCode(CODE);
    await settle();

    expect(showToast.success).toHaveBeenCalledWith('Mobile number verified');
    expect(screen.getByText('Verify Your Email')).toBeInTheDocument();
    expect(screen.getByText('account@example.com')).toBeInTheDocument();
    // A new step: the box is empty
    expect(codeShown()).toBe('');

    typeCode('193846');
    await settle();
    expect(mockLogin).toHaveBeenLastCalledWith(
      expect.objectContaining({ mobileNumber: NUMBER, emailCode: '193846', signInStep: 'step-2' }),
      undefined,
    );
    expect(mockLogin.mock.lastCall?.[0]).not.toHaveProperty('mobileCode');
    expect(mockRouter.replace).toHaveBeenCalledWith(ROLE_DASHBOARDS.CANDIDATE);
  });

  it('goes on to the two-factor code, if it’s on', async () => {
    mockLogin
      .mockRejectedValueOnce(waiting('MOBILE_NOT_VERIFIED'))
      .mockResolvedValueOnce(ok({ requireMfa: true, user: USER }));
    await signIn({ mobileNumber: NUMBER });
    typeCode(CODE);
    await settle();
    expect(screen.getByText('Two-Factor Authentication')).toBeInTheDocument();
    expect(showToast.success).toHaveBeenCalledWith('Mobile number verified');
  });
});

describe('an email not confirmed yet', () => {
  it('is confirmed on the sign-in page, in the same step, never another page', async () => {
    mockLogin
      .mockRejectedValueOnce(waiting('EMAIL_NOT_VERIFIED'))
      .mockResolvedValueOnce(ok({ user: USER }));
    await signIn({ email: EMAIL });

    expect(screen.getByText('Verify Your Email')).toBeInTheDocument();
    expect(screen.getByText(EMAIL)).toBeInTheDocument();
    expect(showToast.success).toHaveBeenCalledWith('We’ve sent a code to your email.');
    expect(mockRouter.push).not.toHaveBeenCalled();

    typeCode(CODE);
    await settle();
    expect(mockLogin).toHaveBeenLastCalledWith(
      expect.objectContaining({ email: EMAIL, emailCode: CODE, signInStep: 'step-1' }),
      undefined,
    );
    expect(mockRouter.replace).toHaveBeenCalledWith(ROLE_DASHBOARDS.CANDIDATE);
  });

  it('from an API that sends no token (a deploy under way): its own page, as before', async () => {
    mockLogin.mockRejectedValueOnce({
      ...failed('EMAIL_NOT_VERIFIED', 'Please verify your email', 403),
    });
    await signIn({ email: EMAIL });
    expect(mockRouter.push).toHaveBeenCalledWith('/auth/verify-email?role=candidate');
    expect(readHandedOffEmail()).toBe(EMAIL);
  });
});

describe('the code step', () => {
  it('says what was wrong with a code, empties the box, and takes another', async () => {
    mockLogin
      .mockRejectedValueOnce(waiting('EMAIL_NOT_VERIFIED'))
      .mockRejectedValueOnce(failed('CODE_WRONG', 'That code isn’t right. Check it and try again.'))
      .mockResolvedValueOnce(ok({ user: USER }));
    await signIn({ email: EMAIL });

    typeCode('111111');
    await settle();
    expect(showToast.error).toHaveBeenCalledWith('That code isn’t right. Check it and try again.');
    expect(screen.getByText('Verify Your Email')).toBeInTheDocument();
    expect(codeShown()).toBe('');

    typeCode(CODE);
    await settle();
    expect(mockLogin).toHaveBeenCalledTimes(3);
    expect(mockRouter.replace).toHaveBeenCalledWith(ROLE_DASHBOARDS.CANDIDATE);
  });

  it('sends a code once, however it’s sent', async () => {
    mockLogin
      .mockRejectedValueOnce(waiting('EMAIL_NOT_VERIFIED'))
      .mockImplementationOnce(() => new Promise(() => {}));
    await signIn({ email: EMAIL });
    typeCode(CODE);
    fireEvent.click(screen.getByRole('button', { name: 'Verify & Continue' }));
    await settle();
    expect(mockLogin).toHaveBeenCalledTimes(2);
  });

  it('asks for another code with the sign-in’s token, once it may', async () => {
    mockLogin
      .mockRejectedValueOnce(waiting('MOBILE_NOT_VERIFIED', { resendIn: 0 }))
      .mockRejectedValueOnce(waiting('MOBILE_NOT_VERIFIED', { resendIn: 60 }));
    await signIn({ mobileNumber: NUMBER });

    fireEvent.click(screen.getByRole('button', { name: 'Resend Code' }));
    await settle();
    expect(mockLogin).toHaveBeenLastCalledWith(
      expect.objectContaining({ mobileNumber: NUMBER, signInStep: 'step-1' }),
      undefined,
    );
    expect(mockLogin.mock.lastCall?.[0]).not.toHaveProperty('mobileCode');
    expect(showToast.success).toHaveBeenLastCalledWith('Verification code resent!');
    expect(screen.getByText('Resend in 60s')).toBeInTheDocument();
  });

  it('says when another may go, when too many were sent', async () => {
    mockLogin
      .mockRejectedValueOnce(waiting('EMAIL_NOT_VERIFIED', { resendIn: 0 }))
      .mockRejectedValueOnce(waiting('EMAIL_NOT_VERIFIED', { codeSent: false, resendIn: 1800 }));
    await signIn({ email: EMAIL });
    fireEvent.click(screen.getByRole('button', { name: 'Resend Code' }));
    await settle();
    expect(showToast.error).toHaveBeenCalledWith(
      'Too many codes were sent. You can ask for another in 30 min.',
    );
    expect(screen.getByText('Resend in 30 min')).toBeInTheDocument();
  });

  it('goes back to the password when the sign-in has expired', async () => {
    mockLogin
      .mockRejectedValueOnce(waiting('EMAIL_NOT_VERIFIED'))
      .mockRejectedValueOnce(
        failed('SIGN_IN_STEP_EXPIRED', 'This sign-in has expired. Please sign in again.', 401),
      );
    await signIn({ email: EMAIL });
    typeCode(CODE);
    await settle();
    expect(showToast.error).toHaveBeenCalledWith('This sign-in has expired. Please sign in again.');
    expect(screen.getByRole('button', { name: 'Sign In' })).toBeInTheDocument();
  });

  it('back to login drops the waiting sign-in: the next try is a new one, with a new CAPTCHA', async () => {
    mockLogin
      .mockRejectedValueOnce(waiting('EMAIL_NOT_VERIFIED'))
      .mockResolvedValueOnce(ok({ user: USER }));
    await signIn({ email: EMAIL });
    fireEvent.click(screen.getByRole('button', { name: 'Back to login' }));
    await settle();

    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
    await settle();
    expect(mockLogin).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ signInStep: expect.anything() }),
      'captcha-2',
    );
  });
});

describe('the CAPTCHA', () => {
  it('is a fresh one for the next try after a wrong password: a used one is refused', async () => {
    mockLogin
      .mockRejectedValueOnce(failed('ERROR', 'Invalid email or password', 401))
      .mockResolvedValueOnce(ok({ user: USER }));
    await signIn({ email: EMAIL });
    expect(mockLogin).toHaveBeenLastCalledWith(expect.anything(), 'captcha-1');

    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
    await waitFor(() => expect(mockLogin).toHaveBeenCalledTimes(2));
    expect(mockLogin).toHaveBeenLastCalledWith(expect.anything(), 'captcha-2');
  });
});
