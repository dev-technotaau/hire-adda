'use client';

/**
 * Shared login form used by /auth/login/candidate and /auth/login/employer.
 * The role is locked at the page level — the form
 * itself has NO tab UI. Every other behaviour (steps, MFA, passkey, MFA
 * recovery, trusted device cookie, Turnstile, rememberMe, forgot-password,
 * resend timer, post-login redirect) is identical to the legacy combined
 * /auth/login page.
 *
 * The `role` prop only affects the "Sign Up" footer link target — the
 * login API authenticates by email/password and returns the user's actual
 * role. Post-auth navigation uses ROLE_DASHBOARDS[user.role].
 *
 * The first step names the account by its email or by its mobile number
 * (5 Dec 2026): one or the other, never both, so filling one blocks the
 * other. Only a verified number on a candidate's or an employer's account
 * signs in (the API's rule); the password and two-factor steps are the same.
 */

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Eye, EyeOff, Mail, Lock, Fingerprint, Smartphone } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import PhoneInput from '@/components/ui/PhoneInput';
import OtpInput from '@/components/auth/OtpInput';
import Checkbox from '@/components/ui/Checkbox';
import Divider from '@/components/ui/Divider';
import Turnstile from '@/components/auth/Turnstile';
import { showToast } from '@/components/ui/Toast';
import { useAuth } from '@/hooks/use-auth';
import { useAuthStore } from '@/store/auth.store';
import { authService } from '@/services/auth.service';
import { webauthnService } from '@/services/webauthn.service';
import { broadcastLogin } from '@/lib/auth-channel';
import { startAuthentication } from '@simplewebauthn/browser';
import { accountNamingIssue, roleLoginSchema, type RoleLoginFormData } from '@/validators/auth';
import { ROUTES, ROLE_DASHBOARDS } from '@/constants/routes';
import Tooltip from '@/components/ui/Tooltip';
import AuthSupportFooter from '@/components/support/AuthSupportFooter';
import AuthRoleTabs from '@/components/auth/AuthRoleTabs';
import type { Role } from '@/types/auth';
import type { ApiError } from '@/types/api';
import type { FaqAudience, FaqPageContext } from '@/data/faqs';
import { safeRedirectPath, withRedirect } from '@/lib/safe-redirect';
import { authPageHref } from '@/lib/login-path';
import { handOffAuthEmail, handOffAuthPhone } from '@/lib/auth-email-handoff';
import { analytics } from '@/lib/analytics/track';
import {
  errorCodeOf,
  formFailed,
  formSucceeded,
  trackFunnelStep,
  useFunnelStep,
} from '@/lib/analytics/funnel';
import { PRIVATE } from '@/lib/analytics/privacy';

/** Conversion tracking: a sign-in that went through (the API records it too) */
function signedIn(method: string, role: string): void {
  // A staff account signing in here isn't a conversion
  if (role === 'ADMIN' || role === 'SUPER_ADMIN') return;
  trackFunnelStep('login', 'success');
  formSucceeded('login');
  analytics.track({ name: 'login', props: { method, role } });
}

// 'email': the first step, which names the account by email or mobile number
type Step = 'email' | 'password' | 'mfa' | 'mfa-recovery';

/** How the account was named: its email, or its mobile number (never both) */
function namedAccount(
  email: string | undefined,
  mobileNumber: string | undefined,
): { email: string } | { mobileNumber: string } | null {
  const typedEmail = email?.trim();
  if (typedEmail) return { email: typedEmail };
  if (mobileNumber) return { mobileNumber };
  return null;
}

const TRUSTED_DEVICE_COOKIE = 'ha_mfa_trust';
const TRUSTED_DEVICE_DAYS = 30;

function getTrustedDeviceToken(): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const match = document.cookie.match(new RegExp(`(?:^|; )${TRUSTED_DEVICE_COOKIE}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : undefined;
}

function setTrustedDeviceCookie(token: string) {
  if (typeof document === 'undefined') return;
  const expires = new Date(Date.now() + TRUSTED_DEVICE_DAYS * 24 * 60 * 60 * 1000).toUTCString();
  document.cookie = `${TRUSTED_DEVICE_COOKIE}=${encodeURIComponent(token)}; expires=${expires}; path=/; SameSite=Strict; Secure`;
}

export type LoginFormRole = 'candidate' | 'employer';

const REGISTER_HREF: Record<LoginFormRole, string> = {
  candidate: ROUTES.AUTH.REGISTER_CANDIDATE,
  employer: ROUTES.AUTH.REGISTER_EMPLOYER,
};

const FAQ_PAGE_CONTEXT: Record<LoginFormRole, FaqPageContext> = {
  candidate: 'login-candidate',
  employer: 'login-employer',
};

const FAQ_AUDIENCE: Record<LoginFormRole, FaqAudience> = {
  candidate: 'candidate',
  employer: 'employer',
};

interface RoleLoginFormProps {
  role: LoginFormRole;
  /** Chrome toggles — default true (candidate pages unchanged). The employer
      auth pages set these false and render that chrome in their own shell. */
  showRoleTabs?: boolean;
  showCrossLinks?: boolean;
  showSupportFooter?: boolean;
}

export default function RoleLoginForm({
  role,
  // The Candidate/Employer role-switch pill is hidden everywhere by default —
  // the enhanced auth shells provide the cross-role link in their own header.
  // Pass showRoleTabs to explicitly opt back in.
  showRoleTabs = false,
  showCrossLinks = true,
  showSupportFooter = true,
}: RoleLoginFormProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  // Only a page on this site: `?redirect=https://…` must not bounce a
  // freshly signed-in user to another site.
  const redirect = safeRedirectPath(searchParams.get('redirect'));
  const { login } = useAuth();
  const queryClient = useQueryClient();
  const storeLogin = useAuthStore((s) => s.login);

  const [step, setStep] = useState<Step>('email');
  const [showPassword, setShowPassword] = useState(false);
  const [mfaCode, setMfaCode] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [mfaRequired, setMfaRequired] = useState(false);
  const [passkeyLoading, setPasskeyLoading] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [useBackupCode, setUseBackupCode] = useState(false);
  const [trustDevice, setTrustDevice] = useState(false);
  // Passkey + MFA flow state: the token that finishes the passkey sign-in
  const [passkeyMfaToken, setPasskeyMfaToken] = useState<string | null>(null);
  const [passkeyMfaRequired, setPasskeyMfaRequired] = useState(false);
  // MFA recovery state
  const [recoveryStep, setRecoveryStep] = useState<'request' | 'verify'>('request');
  const [recoveryOtp, setRecoveryOtp] = useState('');
  const [recoveryLoading, setRecoveryLoading] = useState(false);
  const [resendTimer, setResendTimer] = useState(0);
  // A Turnstile token works once: each recovery request gets a fresh widget.
  const [recoveryTurnstileKey, setRecoveryTurnstileKey] = useState(0);
  // Past the password or passkey only the code is left: another way in, or a new account, would
  // just lead back to it.
  const askingForCode = step === 'mfa' || step === 'mfa-recovery';
  // Conversion tracking: the form shown, the code asked for (src/tracking)
  useFunnelStep('login', 'form');
  useFunnelStep('login', step === 'mfa' ? 'mfa' : null);

  const {
    register,
    handleSubmit,
    formState: { errors },
    getValues,
    setValue,
    setError,
    clearErrors,
    trigger,
    control,
  } = useForm<RoleLoginFormData>({
    resolver: zodResolver(roleLoginSchema),
    defaultValues: { email: '', mobileNumber: '', password: '', rememberMe: true },
  });

  // Which way in is filled, as subscriptions, never `watch()` while drawing
  // (React Compiler; 3 Dec 2026): each one blocks the other
  const [emailValue, mobileValue] = useWatch({ control, name: ['email', 'mobileNumber'] });
  const typedEmail = emailValue?.trim() ?? '';
  const byMobile = !typedEmail && Boolean(mobileValue);

  // The first step: the account's email, or its mobile number, never both
  const handleEmailNext = async () => {
    const email = getValues('email')?.trim();
    const mobileNumber = getValues('mobileNumber');
    const issue = accountNamingIssue({ email, mobileNumber });
    if (issue) {
      setError(issue.path, { type: 'manual', message: issue.message });
      return;
    }
    const valid = await trigger(email ? 'email' : 'mobileNumber');
    if (valid) setStep('password');
  };

  /** Hands the email, or the mobile number, to the forgot-password page (never in its address) */
  const handOffAccount = () => {
    const named = namedAccount(getValues('email'), getValues('mobileNumber'));
    if (named && 'mobileNumber' in named) handOffAuthPhone(named.mobileNumber);
    else handOffAuthEmail(getValues('email'));
  };

  // `code`: the MFA code when the code box auto-submits, since this render's
  // `mfaCode` state is still missing its last digit. (react-hook-form passes
  // its submit event in this slot, hence `unknown`.)
  const onSubmit = async (data: RoleLoginFormData, code?: unknown) => {
    setIsLoading(true);
    trackFunnelStep('login', 'submitted');
    const { email, mobileNumber, ...rest } = data;
    // The account as the first step named it: one of the two, never both
    const named = namedAccount(email, mobileNumber);
    const way = named && 'mobileNumber' in named ? 'mobile' : 'email';
    try {
      const loginData = {
        ...rest,
        ...named,
        ...(mfaRequired && { mfaCode: typeof code === 'string' ? code : mfaCode, trustDevice }),
        trustDeviceToken: getTrustedDeviceToken(),
      };
      const res = await login(loginData, turnstileToken || undefined);

      // Handle MFA required response (success path, not error)
      if (res.data.requireMfa) {
        setMfaRequired(true);
        setStep('mfa');
        return;
      }

      // Store trusted device cookie if returned
      if (res.data.trustedDeviceToken) {
        setTrustedDeviceCookie(res.data.trustedDeviceToken);
      }

      showToast.success('Welcome back!');
      const userRole = res.data.user.role as Role;
      signedIn(mfaRequired ? `${way}_mfa` : way, userRole);
      // Replaced (22 Nov 2026): Back from where they land goes to the page
      // before signing in, not to the sign-in page (which sends a signed-in
      // user to their dashboard)
      router.replace(redirect || ROLE_DASHBOARDS[userRole]);
    } catch (err) {
      const error = err as ApiError;
      formFailed('login', errorCodeOf(err), { step: mfaRequired ? 'mfa' : 'password' });
      if (error.code === 'EMAIL_NOT_VERIFIED') {
        // The email goes by sessionStorage: an address is seen by the tags. Signed in
        // by number, the API says which email it is (only once the password was right)
        const accountEmail = (error.details as { email?: unknown } | undefined)?.email;
        handOffAuthEmail(typeof accountEmail === 'string' ? accountEmail : getValues('email'));
        router.push(authPageHref(ROUTES.AUTH.VERIFY_EMAIL, role, redirect));
        return;
      }
      showToast.error(error.message || 'Login failed');
    } finally {
      setIsLoading(false);
    }
  };

  const handleMfaSubmit = (completedCode?: string) => {
    const code = completedCode ?? mfaCode;
    // For passkey MFA flow
    if (passkeyMfaRequired && passkeyMfaToken) {
      handlePasskeyMfaVerify(code);
      return;
    }
    // For password MFA flow: backup codes are 8-9 chars, TOTP is 6
    const minLength = useBackupCode ? 8 : 6;
    if (code.length >= minLength) {
      handleSubmit((data) => onSubmit(data, code))();
    }
  };

  const handlePasskeyLogin = async () => {
    setPasskeyLoading(true);
    trackFunnelStep('login', 'submitted');
    try {
      const optionsRes = await webauthnService.getAuthenticationOptions();
      const options = optionsRes.data;
      if (!options) throw new Error('Failed to get authentication options');

      const credential = await startAuthentication({ optionsJSON: options });
      const verifyRes = await webauthnService.verifyAuthentication(credential);
      const authData = verifyRes.data;
      if (!authData) throw new Error('Authentication failed');

      // If MFA is required after passkey, show MFA step
      if (authData.requireMfa) {
        if (!authData.mfaToken) throw new Error('Authentication failed');
        setPasskeyMfaToken(authData.mfaToken);
        // The account's email, for "Back to login" and authenticator recovery, and
        // not a number typed before the passkey was used: never both
        setValue('email', authData.user.email);
        setValue('mobileNumber', '');
        setPasskeyMfaRequired(true);
        setMfaRequired(true);
        setStep('mfa');
        return;
      }

      queryClient.clear();
      storeLogin(authData.user);
      broadcastLogin(authData.user);
      showToast.success('Welcome back!');
      const userRole = authData.user.role as Role;
      signedIn('passkey', userRole);
      // Replaced (22 Nov 2026): Back from where they land goes to the page
      // before signing in, not to the sign-in page (which sends a signed-in
      // user to their dashboard)
      router.replace(redirect || ROLE_DASHBOARDS[userRole]);
    } catch (err) {
      const error = err as Error;
      if (error.name !== 'NotAllowedError') {
        formFailed('login', errorCodeOf(err), { step: 'passkey' });
        showToast.error(error.message || 'Passkey authentication failed');
      }
    } finally {
      setPasskeyLoading(false);
    }
  };

  const handlePasskeyMfaVerify = async (code: string = mfaCode) => {
    if (!passkeyMfaToken || !code) return;
    setIsLoading(true);
    try {
      const verifyRes = await webauthnService.verifyMfa(passkeyMfaToken, code);
      const authData = verifyRes.data;
      if (!authData) throw new Error('Authentication failed');

      queryClient.clear();
      storeLogin(authData.user);
      broadcastLogin(authData.user);
      showToast.success('Welcome back!');
      const userRole = authData.user.role as Role;
      signedIn('passkey_mfa', userRole);
      // Replaced (22 Nov 2026): Back from where they land goes to the page
      // before signing in, not to the sign-in page (which sends a signed-in
      // user to their dashboard)
      router.replace(redirect || ROLE_DASHBOARDS[userRole]);
    } catch (err) {
      const error = err as ApiError;
      formFailed('login', errorCodeOf(err), { step: 'mfa' });
      // Expired, or too many wrong codes: the passkey step has to be redone.
      if (error.code === 'MFA_SESSION_EXPIRED') {
        setPasskeyMfaRequired(false);
        setPasskeyMfaToken(null);
        setMfaRequired(false);
        setMfaCode('');
        setStep('email');
      }
      showToast.error(error.message || 'MFA verification failed');
    } finally {
      setIsLoading(false);
    }
  };

  // MFA Recovery: request OTP
  const handleRecoveryRequest = useCallback(async () => {
    // The account as the sign-in named it: by email or by mobile number. The code
    // goes to the account's email either way
    const named = namedAccount(getValues('email'), getValues('mobileNumber'));
    const password = getValues('password');
    if (!named) return;
    if (!password) {
      showToast.error('Please enter your password');
      return;
    }
    setRecoveryLoading(true);
    try {
      await authService.mfaRecoveryRequest({ ...named, password }, turnstileToken || undefined);
      showToast.success('Recovery code sent to your email.');
      setRecoveryStep('verify');
      setResendTimer(30);
    } catch (err) {
      const error = err as ApiError;
      showToast.error(error.message || 'Failed to send recovery code');
    } finally {
      setTurnstileToken('');
      setRecoveryTurnstileKey((k) => k + 1);
      setRecoveryLoading(false);
    }
  }, [getValues, turnstileToken]);

  // MFA Recovery: verify OTP → login
  const handleRecoveryVerify = async () => {
    if (recoveryOtp.length !== 6) return;
    const named = namedAccount(getValues('email'), getValues('mobileNumber'));
    if (!named) return;
    setRecoveryLoading(true);
    try {
      const res = await authService.mfaRecoveryVerify({ ...named, otp: recoveryOtp });
      const user = res.data?.user;
      if (user) {
        queryClient.clear();
        storeLogin(user);
        broadcastLogin(user);
        showToast.success('MFA has been disabled. You are now logged in.');
        const userRole = user.role as Role;
        signedIn('mfa_recovery', userRole);
        // Replaced (22 Nov 2026): Back from where they land goes to the page
        // before signing in, not to the sign-in page (which sends a signed-in
        // user to their dashboard)
        router.replace(redirect || ROLE_DASHBOARDS[userRole]);
      }
    } catch (err) {
      const error = err as ApiError;
      formFailed('login', errorCodeOf(err), { step: 'mfa_recovery' });
      showToast.error(error.message || 'Invalid or expired recovery code');
    } finally {
      setRecoveryLoading(false);
    }
  };

  // Resend timer countdown
  useEffect(() => {
    if (resendTimer <= 0) return;
    const timer = setTimeout(() => setResendTimer((t) => t - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendTimer]);

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (step === 'email') handleEmailNext();
    else if (step === 'password') handleSubmit(onSubmit)();
    else if (step === 'mfa') handleMfaSubmit();
    else if (step === 'mfa-recovery') {
      if (recoveryStep === 'request') handleRecoveryRequest();
      else handleRecoveryVerify();
    }
  };

  const slideVariants = {
    enter: { x: 20, opacity: 0 },
    center: { x: 0, opacity: 1 },
    exit: { x: -20, opacity: 0 },
  };

  // The sign-in step and MFA recovery ask for the password the same way.
  const passwordInput = (
    <Input
      label="Password"
      type={showPassword ? 'text' : 'password'}
      placeholder="Enter your password"
      leftIcon={<Lock className="h-4 w-4" />}
      rightIcon={
        <Tooltip content={showPassword ? 'Hide password' : 'Show password'}>
          <button
            type="button"
            tabIndex={-1}
            onClick={() => setShowPassword(!showPassword)}
            className="text-[var(--text-muted)] hover:text-[var(--text)]"
            aria-label={showPassword ? 'Hide password' : 'Show password'}
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </Tooltip>
      }
      error={errors.password?.message}
      autoFocus
      {...register('password')}
    />
  );

  return (
    <>
      <div className="rounded-2xl border border-[var(--border)] bg-white p-6 shadow-sm sm:p-8">
        {/* Candidate / Employer role tabs — same pill-toggle layout the
            pre-cutover unified /auth/login page used. */}
        {showRoleTabs && <AuthRoleTabs mode="login" active={role} />}
        <div className="mb-6 text-center">
          <h1 className="text-2xl font-bold text-[var(--text)]">Welcome Back</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Sign in to your account to continue
          </p>
        </div>

        {/* Social Login — temporarily disabled, uncomment when OAuth is configured */}
        {/* <SocialButtons mode="login" role={role === 'employer' ? 'EMPLOYER' : 'CANDIDATE'} /> */}
        {/* <Divider label="OR" className="my-6" /> */}

        {/* Step-wise Form */}
        <form onSubmit={handleFormSubmit} data-track-form="login">
          <AnimatePresence mode="wait">
            {step === 'email' && (
              <motion.div
                key="email"
                variants={slideVariants}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: 0.2 }}
              >
                {/* The email, or the mobile number: filling one blocks the other */}
                <Input
                  label="Email Address"
                  type="email"
                  placeholder="Enter your email"
                  leftIcon={<Mail className="h-4 w-4" />}
                  error={errors.email?.message}
                  disabled={byMobile}
                  helperText={
                    byMobile ? 'Clear the mobile number to sign in with your email' : undefined
                  }
                  autoFocus
                  {...register('email', {
                    onChange: () => clearErrors(['email', 'mobileNumber']),
                  })}
                />
                <Divider label="OR" className="my-4" />
                <PhoneInput
                  label="Mobile Number"
                  placeholder="9876xxxxxx"
                  error={errors.mobileNumber?.message}
                  helperText={
                    typedEmail
                      ? 'Clear the email to sign in with your mobile number'
                      : 'A verified mobile number'
                  }
                  disabled={Boolean(typedEmail)}
                  value={mobileValue ?? ''}
                  onValueChange={(value) => {
                    setValue('mobileNumber', value);
                    clearErrors(['email', 'mobileNumber']);
                  }}
                />
                <Button
                  type="submit"
                  fullWidth
                  className="mt-4"
                  tooltip="Continue to password step"
                >
                  Continue
                </Button>
              </motion.div>
            )}

            {step === 'password' && (
              <motion.div
                key="password"
                variants={slideVariants}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: 0.2 }}
              >
                <div className="mb-4 flex items-center gap-2 rounded-lg bg-[var(--bg-secondary)] px-3 py-2">
                  {byMobile ? (
                    <Smartphone className="h-4 w-4 text-[var(--text-muted)]" />
                  ) : (
                    <Mail className="h-4 w-4 text-[var(--text-muted)]" />
                  )}
                  <span className="text-sm text-[var(--text-secondary)]" {...PRIVATE}>
                    {byMobile ? mobileValue : typedEmail}
                  </span>
                  <Tooltip content={byMobile ? 'Change mobile number' : 'Change email address'}>
                    <button
                      type="button"
                      onClick={() => setStep('email')}
                      className="text-primary hover:text-primary-hover ml-auto text-xs"
                    >
                      Change
                    </button>
                  </Tooltip>
                </div>

                {passwordInput}

                <div className="mt-3 flex items-center justify-between">
                  <Checkbox label="Remember me" {...register('rememberMe')} />
                  <Tooltip content="Reset your password">
                    <Link
                      href={authPageHref(ROUTES.AUTH.FORGOT_PASSWORD, role, redirect)}
                      onClick={handOffAccount}
                      className="text-primary hover:text-primary-hover text-sm whitespace-nowrap"
                    >
                      Forgot password?
                    </Link>
                  </Tooltip>
                </div>

                <Turnstile onSuccess={setTurnstileToken} onExpire={() => setTurnstileToken('')} />

                <Button
                  type="submit"
                  fullWidth
                  className="mt-4"
                  isLoading={isLoading}
                  tooltip="Sign in to your account"
                >
                  Sign In
                </Button>
              </motion.div>
            )}

            {step === 'mfa' && (
              <motion.div
                key="mfa"
                variants={slideVariants}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: 0.2 }}
              >
                <div className="mb-6 text-center">
                  <h3 className="text-lg font-semibold text-[var(--text)]">
                    Two-Factor Authentication
                  </h3>
                  <p className="mt-1 text-sm text-[var(--text-muted)]">
                    {useBackupCode
                      ? 'Enter one of your backup codes (e.g. XXXX-XXXX)'
                      : 'Enter the 6-digit code from your authenticator app'}
                  </p>
                </div>

                {useBackupCode ? (
                  <Input
                    label="Backup Code"
                    type="text"
                    placeholder="XXXX-XXXX"
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value)}
                    maxLength={9}
                    autoFocus
                  />
                ) : (
                  <OtpInput
                    value={mfaCode}
                    onChange={setMfaCode}
                    onComplete={handleMfaSubmit}
                    autoFocus
                  />
                )}

                {/* Trust device checkbox */}
                {!passkeyMfaRequired && (
                  <div className="mt-4">
                    <Checkbox
                      label="Trust this device for 30 days"
                      checked={trustDevice}
                      onChange={(e) => setTrustDevice(e.target.checked)}
                    />
                  </div>
                )}

                <Button
                  type="submit"
                  fullWidth
                  className="mt-4"
                  isLoading={isLoading}
                  disabled={useBackupCode ? mfaCode.length < 8 : mfaCode.length !== 6}
                  tooltip="Verify MFA code and sign in"
                >
                  Verify & Sign In
                </Button>

                <div className="mt-3 flex items-center justify-between">
                  <Tooltip
                    content={
                      useBackupCode ? 'Switch to authenticator code' : 'Switch to backup code'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setUseBackupCode(!useBackupCode);
                        setMfaCode('');
                      }}
                      className="text-primary hover:text-primary-hover text-sm"
                    >
                      {useBackupCode ? 'Use authenticator code' : 'Use backup code'}
                    </button>
                  </Tooltip>
                  <Tooltip content="Go back to login">
                    <button
                      type="button"
                      onClick={() => {
                        setStep('password');
                        setMfaRequired(false);
                        setMfaCode('');
                        setPasskeyMfaRequired(false);
                        setPasskeyMfaToken(null);
                        setUseBackupCode(false);
                        setTrustDevice(false);
                      }}
                      className="text-sm text-[var(--text-muted)] hover:text-[var(--text)]"
                    >
                      Back to login
                    </button>
                  </Tooltip>
                </div>

                <Tooltip content="Recover your account without authenticator">
                  <button
                    type="button"
                    onClick={() => {
                      setStep('mfa-recovery');
                      setRecoveryStep('request');
                      setRecoveryOtp('');
                      setMfaCode('');
                      // The sign-in used up the one from the password step.
                      setTurnstileToken('');
                    }}
                    className="mt-4 w-full text-center text-sm text-[var(--text-muted)] hover:text-[var(--text)]"
                  >
                    Can&apos;t access authenticator?
                  </button>
                </Tooltip>
              </motion.div>
            )}

            {step === 'mfa-recovery' && (
              <motion.div
                key="mfa-recovery"
                variants={slideVariants}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: 0.2 }}
              >
                {recoveryStep === 'request' ? (
                  <>
                    <div className="mb-6 text-center">
                      <h3 className="text-lg font-semibold text-[var(--text)]">Account Recovery</h3>
                      <p className="mt-1 text-sm text-[var(--text-muted)]">
                        Enter your password and we&apos;ll send a 6-digit recovery code to{' '}
                        {byMobile ? (
                          // Signed in by number: the code still goes to the account's email
                          'your account’s email address'
                        ) : (
                          <strong className="text-[var(--text-secondary)]">
                            {typedEmail.replace(/(.{2})(.*)(@.*)/, '$1***$3')}
                          </strong>
                        )}
                      </p>
                    </div>

                    <p className="mb-4 rounded-lg bg-amber-50 p-3 text-xs text-stone-900">
                      This will <strong>disable two-factor authentication</strong> on your account.
                      You can re-enable it after signing in.
                    </p>

                    {passwordInput}

                    <div className="mt-2 text-right">
                      <Tooltip content="Reset your password">
                        <Link
                          href={authPageHref(ROUTES.AUTH.FORGOT_PASSWORD, role, redirect)}
                          onClick={handOffAccount}
                          className="text-primary hover:text-primary-hover text-sm whitespace-nowrap"
                        >
                          Forgot password?
                        </Link>
                      </Tooltip>
                    </div>

                    <Turnstile
                      key={recoveryTurnstileKey}
                      onSuccess={setTurnstileToken}
                      onExpire={() => setTurnstileToken('')}
                    />

                    <Button
                      type="button"
                      fullWidth
                      className="mt-4"
                      onClick={handleRecoveryRequest}
                      isLoading={recoveryLoading}
                      tooltip="Send a recovery code to your email"
                    >
                      Send Recovery Code
                    </Button>
                  </>
                ) : (
                  <>
                    <div className="mb-6 text-center">
                      <h3 className="text-lg font-semibold text-[var(--text)]">
                        Enter Recovery Code
                      </h3>
                      <p className="mt-1 text-sm text-[var(--text-muted)]">
                        Check your email for the 6-digit recovery code
                      </p>
                    </div>

                    <OtpInput
                      value={recoveryOtp}
                      onChange={setRecoveryOtp}
                      onComplete={handleRecoveryVerify}
                      autoFocus
                    />

                    <Button
                      type="submit"
                      fullWidth
                      className="mt-4"
                      isLoading={recoveryLoading}
                      disabled={recoveryOtp.length !== 6}
                      tooltip="Verify recovery code and sign in"
                    >
                      Verify & Sign In
                    </Button>

                    <Tooltip content="Resend the recovery code to your email">
                      <button
                        type="button"
                        onClick={() => {
                          // Back to the password and a fresh Turnstile: each send needs them.
                          setRecoveryStep('request');
                          setRecoveryOtp('');
                        }}
                        disabled={resendTimer > 0 || recoveryLoading}
                        className="mt-3 w-full text-center text-sm text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-50"
                      >
                        {resendTimer > 0 ? `Resend code in ${resendTimer}s` : 'Resend code'}
                      </button>
                    </Tooltip>
                  </>
                )}

                <Tooltip content="Return to MFA verification">
                  <button
                    type="button"
                    onClick={() => {
                      setStep('mfa');
                      setRecoveryStep('request');
                      setRecoveryOtp('');
                    }}
                    className="mt-3 w-full text-center text-sm text-[var(--text-muted)] hover:text-[var(--text)]"
                  >
                    Back to MFA
                  </button>
                </Tooltip>
              </motion.div>
            )}
          </AnimatePresence>
        </form>

        {!askingForCode && (
          <>
            {/* Passkey Login */}
            <div className="mt-4">
              <Divider label="OR" className="my-4" />
              <Button
                type="button"
                variant="outline"
                fullWidth
                onClick={handlePasskeyLogin}
                isLoading={passkeyLoading}
                tooltip="Authenticate using your passkey or biometrics"
              >
                <Fingerprint className="mr-2 h-4 w-4" />
                Sign in with Passkey
              </Button>
            </div>

            {/* Footer */}
            <p className="mt-6 text-center text-sm text-[var(--text-muted)]">
              Don&apos;t have an account?{' '}
              <Tooltip content="Create a new account" inline>
                <Link
                  href={withRedirect(REGISTER_HREF[role], redirect)}
                  className="text-primary hover:text-primary-hover font-medium"
                >
                  Sign Up
                </Link>
              </Tooltip>
            </p>
          </>
        )}

        {/* Switch role, for users on the wrong page: straight to the other
          role's sign-in (it was the chooser, which asked again), keeping
          where they were going. */}
        {showCrossLinks && (
          <p className="mt-2 text-center text-xs text-[var(--text-muted)]">
            {role === 'candidate' ? (
              <Link
                href={withRedirect(ROUTES.AUTH.LOGIN_EMPLOYER, redirect)}
                className="hover:text-[var(--text)] hover:underline"
              >
                Sign in as Employer →
              </Link>
            ) : (
              <Link
                href={withRedirect(ROUTES.AUTH.LOGIN_CANDIDATE, redirect)}
                className="hover:text-[var(--text)] hover:underline"
              >
                Sign in as Candidate →
              </Link>
            )}
          </p>
        )}
      </div>

      {showSupportFooter && (
        <AuthSupportFooter pageContext={FAQ_PAGE_CONTEXT[role]} audience={FAQ_AUDIENCE[role]} />
      )}
    </>
  );
}
