'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Mail, CheckCircle, AlertTriangle, RefreshCw } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import AuthLayout from '@/components/layout/AuthLayout';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import OtpInput from '@/components/auth/OtpInput';
import { showToast } from '@/components/ui/Toast';
import { authService } from '@/services/auth.service';
import Tooltip from '@/components/ui/Tooltip';
import { ROUTES } from '@/constants/routes';
import { useOtpConfig } from '@/hooks/use-otp-config';
import { useHandedOffEmail } from '@/lib/auth-email-handoff';
import { loginHrefFrom } from '@/lib/login-path';
import { errorCodeOf, formFailed, formSucceeded } from '@/lib/analytics/funnel';
import { emailSchema } from '@/utils/validation';
import type { ApiError } from '@/types/api';
import { PRIVATE } from '@/lib/analytics/privacy';

type Status = 'pending' | 'verifying' | 'success' | 'error';

export default function VerifyEmailPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // Back to the sign-in they came from (`?role=`: the sign-in or sign-up form, or the
  // email's button), not the chooser
  const loginHref = loginHrefFrom(searchParams);
  const otpConfig = useOtpConfig();
  const token = searchParams.get('token');
  // The email's button says whose code it carries: a code alone doesn't
  const account = searchParams.get('account');
  // From older links' ?email=, else what the sign-in form handed over
  const handedOff = useHandedOffEmail();
  const knownEmail = searchParams.get('email') || handedOff;
  // Asked for when nothing else says which email it is
  const [typedEmail, setTypedEmail] = useState('');
  const email = knownEmail || typedEmail.trim();
  const emailReady = emailSchema.safeParse(email).success;

  const [status, setStatus] = useState<Status>('pending');
  // A link without the account (from before it was added) still fills its code in
  const [otp, setOtp] = useState(() => (token && !account && /^\d+$/.test(token) ? token : ''));
  const [errorMessage, setErrorMessage] = useState('');
  const [resendTimer, setResendTimer] = useState(0);
  const [isResending, setIsResending] = useState(false);
  // A code works once, and it's sent as its last digit is typed: never again
  // by a click on the button at the same moment
  const sending = useRef(false);

  const verify = useCallback(
    async (code: string, whose: { email: string } | { account: string }, via: 'link' | 'code') => {
      if (sending.current) return;
      sending.current = true;
      setStatus('verifying');
      try {
        await authService.verifyEmail({ token: code, ...whose });
        setStatus('success');
        // The API records the confirmation itself (email_verified)
        formSucceeded('verify_email', { via });
        showToast.success('Email verified successfully!');
      } catch (err) {
        const error = err as ApiError;
        sending.current = false;
        formFailed('verify_email', errorCodeOf(err), { via });
        setStatus('error');
        setErrorMessage(error.message || 'Verification failed. The code may have expired.');
      }
    },
    [],
  );

  // Opened from the email: confirmed straight away, once, when it's clear
  // whose code it is. Otherwise the code is filled in and the email asked for
  const opened = useRef(false);
  useEffect(() => {
    if (!token || opened.current) return;
    if (account) {
      opened.current = true;
      queueMicrotask(() => void verify(token, { account }, 'link'));
    } else if (knownEmail) {
      opened.current = true;
      queueMicrotask(() => void verify(token, { email: knownEmail }, 'link'));
    }
  }, [token, account, knownEmail, verify]);

  // Resend countdown
  useEffect(() => {
    if (resendTimer <= 0) return;
    const interval = setInterval(() => {
      setResendTimer((prev) => prev - 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [resendTimer]);

  // Whose code is being typed: the email on this page, else the link's account
  const whose = emailReady ? { email } : account ? { account } : null;

  // The code box passes the code: this render's state lacks its last digit
  const handleOtpSubmit = (typed?: string) => {
    const code = typed ?? otp;
    if (code.length !== otpConfig.LENGTH || !whose) return;
    void verify(code, whose, 'code');
  };

  const handleTryAgain = () => {
    setOtp('');
    setErrorMessage('');
    setStatus('pending');
  };

  const handleResend = async () => {
    if (!emailReady) {
      showToast.error('Enter your email address to get a new code.');
      return;
    }
    setIsResending(true);
    try {
      await authService.resendEmailVerification(email);
      showToast.success('Verification code resent!');
      setResendTimer(otpConfig.RESEND_COOLDOWN);
      setStatus('pending');
      setOtp('');
      setErrorMessage('');
    } catch (err) {
      const error = err as ApiError;
      showToast.error(error.message || 'Failed to resend verification email');
    } finally {
      setIsResending(false);
    }
  };

  const handleContinue = () => {
    router.push(loginHref);
  };

  const slideVariants = {
    enter: { y: 10, opacity: 0 },
    center: { y: 0, opacity: 1 },
    exit: { y: -10, opacity: 0 },
  };

  return (
    <AuthLayout>
      <div className="rounded-2xl border border-[var(--border)] bg-white p-6 shadow-sm sm:p-8">
        <AnimatePresence mode="wait">
          {/* Verifying state */}
          {status === 'verifying' && (
            <motion.div
              key="verifying"
              variants={slideVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={{ duration: 0.2 }}
            >
              <div className="py-8 text-center">
                <div className="bg-primary-light mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full">
                  <RefreshCw className="text-primary h-8 w-8 animate-spin" />
                </div>
                <h2 className="text-lg font-semibold text-[var(--text)]">
                  Verifying Your Email...
                </h2>
                <p className="mt-2 text-sm text-[var(--text-muted)]">
                  Please wait while we verify your email address.
                </p>
              </div>
            </motion.div>
          )}

          {/* Pending — OTP input */}
          {status === 'pending' && (
            <motion.div
              key="pending"
              variants={slideVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={{ duration: 0.2 }}
            >
              <div className="text-center">
                <div className="bg-primary-light mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full">
                  <Mail className="text-primary h-7 w-7" />
                </div>
                <h1 className="text-2xl font-bold text-[var(--text)]">Verify Your Email</h1>
                <p className="mt-2 text-sm text-[var(--text-muted)]">
                  {knownEmail || account
                    ? 'Enter the 6-digit code we sent to your email.'
                    : 'Enter your email address and the 6-digit code we sent to it.'}
                  {knownEmail && (
                    <span className="mt-1 block font-medium text-[var(--text)]" {...PRIVATE}>
                      {knownEmail}
                    </span>
                  )}
                </p>
              </div>

              <form
                data-track-form="verify_email"
                onSubmit={(e) => {
                  e.preventDefault();
                  handleOtpSubmit();
                }}
                className="mt-6 space-y-6"
              >
                {!knownEmail && (
                  <Input
                    label="Email Address"
                    type="email"
                    autoComplete="email"
                    placeholder="The email you signed up with"
                    leftIcon={<Mail className="h-4 w-4" />}
                    value={typedEmail}
                    onChange={(e) => setTypedEmail(e.target.value)}
                    // The link says whose code it is; the email is for a new code
                    required={!account}
                    autoFocus={!account}
                  />
                )}

                <OtpInput
                  value={otp}
                  onChange={setOtp}
                  onComplete={handleOtpSubmit}
                  length={otpConfig.LENGTH}
                  autoFocus={Boolean(knownEmail || account)}
                />

                <Button
                  type="submit"
                  fullWidth
                  disabled={otp.length !== otpConfig.LENGTH || !whose}
                  tooltip="Verify your email address"
                >
                  Verify Email
                </Button>

                <div className="text-center">
                  <p className="text-sm text-[var(--text-muted)]">
                    Didn&apos;t receive the code?{' '}
                    {resendTimer > 0 ? (
                      <span className="text-[var(--text-secondary)]">Resend in {resendTimer}s</span>
                    ) : (
                      <Tooltip content="Resend verification code to your email" inline>
                        <button
                          type="button"
                          onClick={handleResend}
                          disabled={isResending || !emailReady}
                          className="text-primary font-medium hover:underline disabled:opacity-50"
                        >
                          {isResending ? 'Sending...' : 'Resend Code'}
                        </button>
                      </Tooltip>
                    )}
                  </p>
                  <p className="mt-2 text-sm text-[var(--text-muted)]">
                    Wrong email?{' '}
                    <Link
                      href={ROUTES.AUTH.REGISTER}
                      className="text-primary font-medium hover:underline"
                    >
                      Change email & re-register
                    </Link>
                  </p>
                </div>
              </form>
            </motion.div>
          )}

          {/* Success */}
          {status === 'success' && (
            <motion.div
              key="success"
              variants={slideVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={{ duration: 0.2 }}
            >
              <div className="text-center">
                <div className="bg-success-light mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full">
                  <CheckCircle className="text-success h-8 w-8" />
                </div>
                <h2 className="text-xl font-bold text-[var(--text)]">Email Verified!</h2>
                <p className="mt-2 text-sm text-[var(--text-secondary)]">
                  Your email has been successfully verified. You can now log in to your account.
                </p>
                <Button
                  fullWidth
                  className="mt-6"
                  onClick={handleContinue}
                  tooltip="Go to the login page"
                >
                  Continue to Login
                </Button>
              </div>
            </motion.div>
          )}

          {/* Error */}
          {status === 'error' && (
            <motion.div
              key="error"
              variants={slideVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={{ duration: 0.2 }}
            >
              <div className="text-center">
                <div className="bg-error-light mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full">
                  <AlertTriangle className="text-error h-8 w-8" />
                </div>
                <h2 className="text-xl font-bold text-[var(--text)]">Verification Failed</h2>
                <p className="mt-2 text-sm text-[var(--text-secondary)]">{errorMessage}</p>
                <div className="mt-6 space-y-3">
                  <Button
                    fullWidth
                    onClick={handleTryAgain}
                    tooltip="Go back and enter the code again"
                  >
                    Enter the Code Again
                  </Button>
                  {emailReady && (
                    <Button
                      fullWidth
                      variant="outline"
                      onClick={handleResend}
                      isLoading={isResending}
                      tooltip="Resend verification code to your email"
                    >
                      Resend Verification Code
                    </Button>
                  )}
                  <Link href={loginHref}>
                    <Button variant="outline" fullWidth tooltip="Go back to login">
                      Back to Login
                    </Button>
                  </Link>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </AuthLayout>
  );
}
