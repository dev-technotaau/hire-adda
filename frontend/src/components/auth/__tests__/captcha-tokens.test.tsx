/**
 * A Turnstile token works once (6 Dec 2026). The sign-up, forgotten-password
 * and staff portal forms now send each try with a fresh one
 * (hooks/use-turnstile-token), as the sign-in does (sign-in-codes.test.tsx).
 * Before, a second try sent the spent token and the API refused it as an
 * invalid CAPTCHA, and "Resend Code" on the forgotten-password page sent none.
 */
import { useState, type ReactNode } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@/test/utils';
import ForgotPasswordPage from '@/app/auth/forgot-password/page';
import AdminLoginPage from '@/app/portal/login/page';
import RoleRegisterForm from '@/components/auth/RoleRegisterForm';
import { showToast } from '@/components/ui/Toast';
import { ROLE_DASHBOARDS } from '@/constants/routes';
import { TURNSTILE_WAIT_TEXT, useTurnstileToken } from '@/hooks/use-turnstile-token';
import { authService } from '@/services/auth.service';

const mockRouter = { push: jest.fn(), replace: jest.fn(), prefetch: jest.fn() };
jest.mock('next/navigation', () => ({
  useRouter: () => mockRouter,
  usePathname: () => '/auth',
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
jest.mock('@/lib/firebase', () => ({ signOutFirebase: jest.fn() }));
jest.mock('@/lib/auth-channel', () => ({ broadcastLogin: jest.fn(), broadcastLogout: jest.fn() }));
jest.mock('@/lib/analytics/track', () => ({ analytics: { track: jest.fn() } }));
jest.mock('@/lib/analytics/funnel', () => ({
  errorCodeOf: () => 'ERROR',
  formFailed: jest.fn(),
  formSucceeded: jest.fn(),
  trackFunnelStep: jest.fn(),
  useFunnelStep: () => undefined,
}));
// No wait between codes: "Resend Code" is there at once
jest.mock('@/hooks/use-otp-config', () => ({
  useOtpConfig: () => ({ LENGTH: 6, RESEND_COOLDOWN: 0, EXPIRY: 600, MAX_RESEND_ATTEMPTS: 5 }),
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
const mockLogin = jest.fn();
jest.mock('@/hooks/use-auth', () => ({
  useAuth: () => ({ register: mockRegister, login: mockLogin }),
}));
jest.mock('@/services/webauthn.service', () => ({ webauthnService: {} }));
jest.mock('@simplewebauthn/browser', () => ({ startAuthentication: jest.fn() }));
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
    forgotPassword: jest.fn(),
    resetPassword: jest.fn(),
    verifyEmail: jest.fn(),
    resendEmailVerification: jest.fn(),
    logout: jest.fn(),
  },
}));
// The check: each widget made gives a new token at once, unless told to wait
let mockWidgets = 0;
let mockSolves = true;
jest.mock('@/components/auth/Turnstile', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    __esModule: true,
    TURNSTILE_ENABLED: true,
    default: function MockTurnstile({ onSuccess }: { onSuccess: (token: string) => void }) {
      useEffect(() => {
        if (!mockSolves) return;
        mockWidgets += 1;
        onSuccess(`captcha-${mockWidgets}`);
      }, [onSuccess]);
      return null;
    },
  };
});

const EMAIL = 'asha@example.com';
const PASSWORD = 'Str0ng!pass';
const ok = <T,>(data: T) => ({ status: 'success' as const, message: '', data });

const fill = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
/** Long enough for anything already on its way, and for a new check to give its token */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 30)));
/** The CAPTCHA token each call sent */
const tokensOf = (fn: jest.Mock) => fn.mock.calls.map((call) => call[1]);

beforeEach(() => {
  jest.clearAllMocks();
  sessionStorage.clear();
  mockWidgets = 0;
  mockSolves = true;
});

describe('a form’s check (useTurnstileToken)', () => {
  function Probe() {
    const captcha = useTurnstileToken();
    const [sent, setSent] = useState<string[]>([]);
    return (
      <div>
        {captcha.widget}
        <button
          type="button"
          onClick={() =>
            setSent((list) => [...list, captcha.ready ? (captcha.spend() ?? 'none') : 'wait'])
          }
        >
          send
        </button>
        <output>{sent.join(',')}</output>
      </div>
    );
  }

  it('spends each token once, and makes a fresh check for the next send', async () => {
    render(<Probe />);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'send' }));
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'send' }));
    expect(screen.getByRole('status')).toHaveTextContent('captcha-1,captcha-2');
  });

  it('isn’t ready until the check gives its token', async () => {
    mockSolves = false;
    render(<Probe />);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'send' }));
    expect(screen.getByRole('status')).toHaveTextContent('wait');
  });
});

describe('the sign-up form', () => {
  async function toThePassword() {
    render(<RoleRegisterForm role="CANDIDATE" />);
    fill(/^First Name/, 'Asha');
    fill(/^Last Name/, 'Rao');
    fill(/^Email Address/, EMAIL);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByLabelText(/^Confirm Password/);
    fill(/^Password/, PASSWORD);
    fill(/^Confirm Password/, PASSWORD);
    fireEvent.click(screen.getByRole('checkbox'));
    await settle();
  }

  it('tries again with a fresh check after a refusal', async () => {
    mockRegister
      .mockRejectedValueOnce({ message: 'Email already registered' })
      .mockResolvedValueOnce(ok({ user: { id: 'user-1' } }));
    await toThePassword();

    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }));
    await waitFor(() => expect(showToast.error).toHaveBeenCalledWith('Email already registered'));
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }));
    await screen.findByText('Verify Your Email');

    expect(tokensOf(mockRegister)).toEqual(['captcha-1', 'captcha-2']);
  });

  it('waits for the check before sending', async () => {
    mockSolves = false;
    await toThePassword();
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }));
    await settle();
    expect(showToast.info).toHaveBeenCalledWith(TURNSTILE_WAIT_TEXT);
    expect(mockRegister).not.toHaveBeenCalled();
  });
});

describe('a forgotten password', () => {
  it('sends each time with a fresh check: after a refusal, and for "Resend Code"', async () => {
    const forgot = jest.mocked(authService.forgotPassword);
    forgot
      .mockRejectedValueOnce({ message: 'Too many requests' })
      .mockResolvedValue(ok(null) as never);
    render(<ForgotPasswordPage />);
    fill(/^Email Address/, EMAIL);
    await settle();

    fireEvent.click(screen.getByRole('button', { name: 'Send Reset Code' }));
    await waitFor(() => expect(showToast.error).toHaveBeenCalledWith('Too many requests'));
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Send Reset Code' }));
    await screen.findByLabelText('Digit 1');
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Resend Code' }));
    await waitFor(() => expect(forgot).toHaveBeenCalledTimes(3));

    // Always to the same email, never without a check, never the same one twice
    expect(forgot.mock.calls.map((call) => call[0])).toEqual([
      { email: EMAIL },
      { email: EMAIL },
      { email: EMAIL },
    ]);
    const tokens = tokensOf(forgot as unknown as jest.Mock);
    expect(tokens.every((token) => typeof token === 'string' && token.startsWith('captcha-'))).toBe(
      true,
    );
    expect(new Set(tokens).size).toBe(3);
  });
});

describe('the staff portal', () => {
  it('signs in again with a fresh check after a wrong password', async () => {
    mockLogin
      .mockRejectedValueOnce({ message: 'Invalid email or password' })
      .mockResolvedValueOnce(ok({ user: { id: 'admin-1', role: 'ADMIN', email: EMAIL } }));
    render(<AdminLoginPage />);
    fill(/^Email Address/, EMAIL);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByLabelText(/^Password/);
    fill(/^Password/, PASSWORD);
    await settle();

    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
    await waitFor(() => expect(showToast.error).toHaveBeenCalledWith('Invalid email or password'));
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
    await waitFor(() => expect(mockLogin).toHaveBeenCalledTimes(2));

    expect(tokensOf(mockLogin)).toEqual(['captcha-1', 'captcha-2']);
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith(ROLE_DASHBOARDS.ADMIN));
  });
});
