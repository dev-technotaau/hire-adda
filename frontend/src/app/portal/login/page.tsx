'use client';

import OtpInput from '@/components/auth/OtpInput';
import Turnstile from '@/components/auth/Turnstile';
import { TURNSTILE_WAIT_TEXT, useTurnstileToken } from '@/hooks/use-turnstile-token';
import Logo from '@/components/common/Logo';
import Button from '@/components/ui/Button';
import Checkbox from '@/components/ui/Checkbox';
import Divider from '@/components/ui/Divider';
import Input from '@/components/ui/Input';
import Tooltip from '@/components/ui/Tooltip';
import { showToast } from '@/components/ui/Toast';
import { ROLE_DASHBOARDS, ROUTES } from '@/constants/routes';
import { useAuth } from '@/hooks/use-auth';
import { broadcastLogin, broadcastLogout } from '@/lib/auth-channel';
import { signOutFirebase } from '@/lib/firebase';
import { authService } from '@/services/auth.service';
import { webauthnService } from '@/services/webauthn.service';
import { useAuthStore } from '@/store/auth.store';
import type { ApiError } from '@/types/api';
import type { Role } from '@/types/auth';
import { loginSchema, type LoginFormData } from '@/validators/auth';
import { zodResolver } from '@hookform/resolvers/zod';
import { startAuthentication } from '@simplewebauthn/browser';
import { useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { Eye, EyeOff, Fingerprint, Lock, Mail, Shield } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { safeRedirectPath } from '@/lib/safe-redirect';
import { handOffAuthEmail } from '@/lib/auth-email-handoff';
import { authPageHref } from '@/lib/login-path';
import { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';

const ADMIN_ROLES: Role[] = ['ADMIN', 'SUPER_ADMIN'];

type Step = 'email' | 'password' | 'mfa' | 'mfa-recovery';

export default function AdminLoginPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // Only a page on this site: never bounce a signed-in admin elsewhere.
  const redirect = safeRedirectPath(searchParams.get('redirect'));
  const { login } = useAuth();
  const queryClient = useQueryClient();
  const storeLogin = useAuthStore((s) => s.login);
  const storeLogout = useAuthStore((s) => s.logout);

  const [step, setStep] = useState<Step>('email');
  const [showPassword, setShowPassword] = useState(false);
  const [mfaCode, setMfaCode] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [mfaRequired, setMfaRequired] = useState(false);
  const [passkeyLoading, setPasskeyLoading] = useState(false);
  // The password step's check, fresh for each try: a used token is refused (6 Dec 2026)
  const captcha = useTurnstileToken();
  // Account recovery's, made anew for each request (recoveryTurnstileKey)
  const [turnstileToken, setTurnstileToken] = useState('');
  const [mfaUserRole, setMfaUserRole] = useState<Role | null>(null);
  // Set while a passkey sign-in waits for the account's MFA code
  const [passkeyMfaToken, setPasskeyMfaToken] = useState<string | null>(null);
  const [useBackupCode, setUseBackupCode] = useState(false);
  // MFA recovery state
  const [recoveryStep, setRecoveryStep] = useState<'request' | 'verify'>('request');
  const [recoveryOtp, setRecoveryOtp] = useState('');
  const [recoveryLoading, setRecoveryLoading] = useState(false);
  const [resendTimer, setResendTimer] = useState(0);
  // A Turnstile token works once: each recovery request gets a fresh widget.
  const [recoveryTurnstileKey, setRecoveryTurnstileKey] = useState(0);

  const {
    register,
    handleSubmit,
    formState: { errors },
    getValues,
    setValue,
    trigger,
  } = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '', rememberMe: true },
  });

  const handleEmailNext = async () => {
    const valid = await trigger('email');
    if (valid) setStep('password');
  };

  /**
   * Turn away a non-admin account. When it's already signed in (the server
   * sets the session cookies as soon as it accepts the sign-in, before this
   * page sees the role), end that session too rather than only saying no.
   */
  const refuseNonAdmin = async (signedIn: boolean) => {
    if (signedIn) {
      await authService.logout().catch(() => {});
      signOutFirebase().catch(() => {});
      queryClient.clear();
      storeLogout();
      broadcastLogout();
    }
    showToast.error('Access denied. This portal is for administrators only.');
  };

  const onSubmit = async (data: LoginFormData) => {
    // The check hasn't given its token yet (a new one is made after every try).
    // The MFA retry needs none
    if (!mfaRequired && !captcha.ready) {
      showToast.info(TURNSTILE_WAIT_TEXT);
      return;
    }
    setIsLoading(true);
    try {
      const loginData = {
        ...data,
        ...(mfaRequired && { mfaCode }),
      };
      // Spent on this try, with a fresh check for the next (a wrong password)
      const res = await login(loginData, mfaRequired ? undefined : captcha.spend());

      // Handle MFA requirement — backend returns requireMfa flag with user data (incl. role)
      if (res.data.requireMfa) {
        const mfaRole = res.data.user?.role as Role | undefined;
        // Turn a non-admin away before asking for a code; nothing is signed in yet.
        if (mfaRole && !ADMIN_ROLES.includes(mfaRole)) {
          await refuseNonAdmin(false);
          return;
        }
        setMfaRequired(true);
        if (mfaRole) setMfaUserRole(mfaRole);
        setStep('mfa');
        return;
      }

      const role = res.data.user.role as Role;

      if (!ADMIN_ROLES.includes(role)) {
        await refuseNonAdmin(true);
        return;
      }

      showToast.success('Welcome back!');
      router.push(redirect || ROLE_DASHBOARDS[role]);
    } catch (err) {
      const error = err as ApiError;
      if (error.code === 'EMAIL_NOT_VERIFIED') {
        // A new staff account's email isn't confirmed yet: the API has just sent
        // it a code (6 Dec 2026), typed on the verify-email page, which leads
        // back here. The email goes by sessionStorage, never in the address
        handOffAuthEmail(data.email);
        router.push(authPageHref(ROUTES.AUTH.VERIFY_EMAIL, 'staff', redirect));
        return;
      }
      if (error.message?.includes('MFA') || error.message?.includes('mfa')) {
        setMfaRequired(true);
        setStep('mfa');
      } else {
        showToast.error(error.message || 'Login failed');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleMfaSubmit = () => {
    // Backup codes are 8-9 characters (XXXX-XXXX), authenticator codes 6
    if (mfaCode.length < (useBackupCode ? 8 : 6)) return;
    if (passkeyMfaToken) {
      void handlePasskeyMfaVerify();
      return;
    }
    handleSubmit(onSubmit)();
  };

  const handlePasskeyLogin = async () => {
    setPasskeyLoading(true);
    try {
      const optionsRes = await webauthnService.getAuthenticationOptions();
      const options = optionsRes.data;
      if (!options) throw new Error('Failed to get authentication options');

      const credential = await startAuthentication({ optionsJSON: options });
      const verifyRes = await webauthnService.verifyAuthentication(credential);
      const authData = verifyRes.data;
      if (!authData) throw new Error('Authentication failed');

      const role = authData.user.role as Role;
      if (!ADMIN_ROLES.includes(role)) {
        // Without MFA the account is already signed in; with it, nothing is yet.
        await refuseNonAdmin(!authData.requireMfa);
        return;
      }

      // The account also has MFA: nothing is signed in until the code checks out.
      if (authData.requireMfa) {
        if (!authData.mfaToken) throw new Error('Authentication failed');
        setPasskeyMfaToken(authData.mfaToken);
        // The account's email, for "Back to login" and authenticator recovery.
        setValue('email', authData.user.email);
        setMfaUserRole(role);
        setMfaCode('');
        setStep('mfa');
        return;
      }

      queryClient.clear();
      storeLogin(authData.user);
      broadcastLogin(authData.user);
      showToast.success('Welcome back!');
      router.push(redirect || ROLE_DASHBOARDS[role]);
    } catch (err) {
      const error = err as Error;
      if (error.name !== 'NotAllowedError') {
        showToast.error(error.message || 'Passkey authentication failed');
      }
    } finally {
      setPasskeyLoading(false);
    }
  };

  const handlePasskeyMfaVerify = async () => {
    if (!passkeyMfaToken) return;
    setIsLoading(true);
    try {
      const verifyRes = await webauthnService.verifyMfa(passkeyMfaToken, mfaCode);
      const authData = verifyRes.data;
      if (!authData) throw new Error('Authentication failed');

      queryClient.clear();
      storeLogin(authData.user);
      broadcastLogin(authData.user);
      showToast.success('Welcome back!');
      router.push(redirect || ROLE_DASHBOARDS[authData.user.role as Role]);
    } catch (err) {
      const error = err as ApiError;
      // Expired, or too many wrong codes: the passkey step has to be redone.
      if (error.code === 'MFA_SESSION_EXPIRED') {
        setPasskeyMfaToken(null);
        setUseBackupCode(false);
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
    const email = getValues('email');
    const password = getValues('password');
    if (!email) return;
    if (!password) {
      showToast.error('Please enter your password');
      return;
    }
    setRecoveryLoading(true);
    try {
      await authService.mfaRecoveryRequest({ email, password }, turnstileToken || undefined);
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
    const email = getValues('email');
    if (!email) return;
    setRecoveryLoading(true);
    try {
      const res = await authService.mfaRecoveryVerify({ email, otp: recoveryOtp });
      const user = res.data?.user;
      if (user) {
        const role = user.role as Role;
        if (!ADMIN_ROLES.includes(role)) {
          await refuseNonAdmin(true);
          return;
        }
        queryClient.clear();
        storeLogin(user);
        broadcastLogin(user);
        showToast.success('MFA has been disabled. You are now logged in.');
        router.push(redirect || ROLE_DASHBOARDS[role]);
      }
    } catch (err) {
      const error = err as ApiError;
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
            onClick={() => setShowPassword(!showPassword)}
            className="cursor-pointer text-[var(--text-muted)] hover:text-[var(--text)]"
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
    <div className="flex min-h-dvh flex-col bg-[var(--bg-secondary)]">
      {/* Centered content — logo sits directly above the auth card
          (instead of a top-left header) so the Hire Adda brand reads
          first, then the Admin Portal headline inside the card.
          Mirrors the AuthLayout structure used by the rest of /auth/*. */}
      <main className="flex flex-1 items-center justify-center px-4 py-8 sm:py-12">
        <div className="w-full max-w-md">
          <div className="mb-6 flex justify-center sm:mb-8">
            <Logo size="lg" robot="calm" />
          </div>
          <div className="rounded-2xl border border-[var(--border)] bg-white p-6 shadow-sm sm:p-8">
            {/* Admin Portal Header */}
            <div className="mb-6 text-center">
              <div className="bg-primary-light mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full">
                <Shield className="text-primary h-7 w-7" />
              </div>
              <h1 className="text-2xl font-bold text-[var(--text)]">Admin Portal</h1>
              <p className="mt-1 text-sm text-[var(--text-muted)]">
                Sign in to access the administration panel
              </p>
            </div>

            {/* Step-wise Form */}
            <form onSubmit={handleFormSubmit}>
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
                    <Input
                      label="Email Address"
                      type="email"
                      placeholder="Enter your admin email"
                      leftIcon={<Mail className="h-4 w-4" />}
                      error={errors.email?.message}
                      autoFocus
                      {...register('email')}
                    />
                    <Button type="submit" fullWidth className="mt-4" tooltip="Continue to password">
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
                      <Mail className="h-4 w-4 text-[var(--text-muted)]" />
                      <span className="text-sm text-[var(--text-secondary)]">
                        {getValues('email')}
                      </span>
                      <Tooltip content="Change email address">
                        <button
                          type="button"
                          onClick={() => setStep('email')}
                          className="text-primary hover:text-primary-hover ml-auto cursor-pointer text-xs"
                        >
                          Change
                        </button>
                      </Tooltip>
                    </div>

                    {passwordInput}

                    <div className="mt-3 flex items-center justify-between">
                      <Checkbox label="Remember me" {...register('rememberMe')} />
                      <p className="text-xs text-[var(--text-muted)]">
                        Forgot password? Contact a Super Admin.
                      </p>
                    </div>

                    {captcha.widget}

                    <Button
                      type="submit"
                      fullWidth
                      className="mt-4"
                      isLoading={isLoading}
                      tooltip="Sign in to admin portal"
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

                    <Button
                      type="submit"
                      fullWidth
                      className="mt-6"
                      isLoading={isLoading}
                      disabled={useBackupCode ? mfaCode.length < 8 : mfaCode.length !== 6}
                      tooltip="Verify MFA and sign in"
                    >
                      Verify & Sign In
                    </Button>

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
                        className="text-primary hover:text-primary-hover mt-3 w-full cursor-pointer text-center text-sm"
                      >
                        {useBackupCode ? 'Use authenticator code' : 'Use backup code'}
                      </button>
                    </Tooltip>

                    <Tooltip content="Return to login">
                      <button
                        type="button"
                        onClick={() => {
                          setStep('password');
                          setMfaRequired(false);
                          setMfaCode('');
                          setPasskeyMfaToken(null);
                          setUseBackupCode(false);
                        }}
                        className="mt-3 w-full cursor-pointer text-center text-sm text-[var(--text-muted)] hover:text-[var(--text)]"
                      >
                        Back to login
                      </button>
                    </Tooltip>

                    {/* Admin MFA is managed by Super Admin — only show recovery for Super Admin */}
                    {mfaUserRole !== 'ADMIN' && (
                      <Tooltip content="Recover MFA access">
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
                          className="mt-4 w-full cursor-pointer text-center text-sm text-[var(--text-muted)] hover:text-[var(--text)]"
                        >
                          Can&apos;t access authenticator?
                        </button>
                      </Tooltip>
                    )}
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
                          <h3 className="text-lg font-semibold text-[var(--text)]">
                            Account Recovery
                          </h3>
                          <p className="mt-1 text-sm text-[var(--text-muted)]">
                            Enter your password and we&apos;ll send a 6-digit recovery code to{' '}
                            <strong className="text-[var(--text-secondary)]">
                              {getValues('email')?.replace(/(.{2})(.*)(@.*)/, '$1***$3')}
                            </strong>
                          </p>
                        </div>

                        <p className="mb-4 rounded-lg bg-amber-50 p-3 text-xs text-stone-900">
                          This will <strong>disable two-factor authentication</strong> on your
                          account. You can re-enable it after signing in.
                        </p>

                        {passwordInput}

                        <p className="mt-2 text-right text-xs text-[var(--text-muted)]">
                          Forgot password? Contact a Super Admin.
                        </p>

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
                          tooltip="Send recovery code via email"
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
                          tooltip="Verify recovery code"
                        >
                          Verify & Sign In
                        </Button>

                        <Tooltip content="Resend recovery code">
                          <button
                            type="button"
                            onClick={() => {
                              // Back to the password and a fresh Turnstile: each send needs them.
                              setRecoveryStep('request');
                              setRecoveryOtp('');
                            }}
                            disabled={resendTimer > 0 || recoveryLoading}
                            className="mt-3 w-full cursor-pointer text-center text-sm text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-50"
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
                        className="mt-3 w-full cursor-pointer text-center text-sm text-[var(--text-muted)] hover:text-[var(--text)]"
                      >
                        Back to MFA
                      </button>
                    </Tooltip>
                  </motion.div>
                )}
              </AnimatePresence>
            </form>

            {/* Passkey Login. Not on the code steps: a passkey would only lead back to the code. */}
            {step !== 'mfa' && step !== 'mfa-recovery' && (
              <div className="mt-4">
                <Divider label="OR" className="my-4" />
                <Button
                  type="button"
                  variant="outline"
                  fullWidth
                  onClick={handlePasskeyLogin}
                  isLoading={passkeyLoading}
                  tooltip="Authenticate using your registered passkey"
                >
                  <Fingerprint className="mr-2 h-4 w-4" />
                  Sign in with Passkey
                </Button>
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Minimal footer */}
      <footer className="py-4 text-center text-sm text-[var(--text-muted)]">
        &copy; {new Date().getFullYear()} Hire Adda. All rights reserved.
      </footer>
    </div>
  );
}
