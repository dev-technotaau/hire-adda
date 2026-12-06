'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Mail, ArrowLeft, Lock, Eye, EyeOff, CheckCircle } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import AuthLayout from '@/components/layout/AuthLayout';
import JsonLd from '@/components/seo/JsonLd';
import { breadcrumbSchema, graph, webPageSchema } from '@/lib/json-ld';
import Button from '@/components/ui/Button';
import Divider from '@/components/ui/Divider';
import Input from '@/components/ui/Input';
import PhoneInput from '@/components/ui/PhoneInput';
import OtpInput from '@/components/auth/OtpInput';
import PasswordStrength from '@/components/auth/PasswordStrength';
import { TURNSTILE_WAIT_TEXT, useTurnstileToken } from '@/hooks/use-turnstile-token';
import { showToast } from '@/components/ui/Toast';
import { authService } from '@/services/auth.service';
import { forgotPasswordSchema, type ForgotPasswordFormData } from '@/validators/auth';
import Tooltip from '@/components/ui/Tooltip';
import { useOtpConfig } from '@/hooks/use-otp-config';
import { readHandedOffEmail, readHandedOffPhone } from '@/lib/auth-email-handoff';
import { loginHrefFrom } from '@/lib/login-path';
import { errorCodeOf, formFailed, formSucceeded } from '@/lib/analytics/funnel';
import type { ApiError } from '@/types/api';
import type { ForgotPasswordRequest } from '@/types/auth';
import { PRIVATE } from '@/lib/analytics/privacy';

// 'email': the first step, which names the account by email or mobile number
type Step = 'email' | 'otp' | 'success';

const forgotPasswordJsonLd = graph(
  webPageSchema({
    url: '/auth/forgot-password',
    name: 'Forgot Password — Hire Adda',
    description:
      'Reset your Hire Adda account password. Enter your email or mobile number to receive a reset code.',
  }),
  breadcrumbSchema([
    { name: 'Home', url: '/' },
    { name: 'Sign In', url: '/auth/login' },
    { name: 'Forgot Password', url: '/auth/forgot-password' },
  ]),
);

export default function ForgotPasswordPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // Back to the sign-in they came from (`?role=`, kept with its `?redirect=`), not the chooser
  const loginHref = loginHrefFrom(searchParams);
  const otpConfig = useOtpConfig();
  const [step, setStep] = useState<Step>('email');
  const [isLoading, setIsLoading] = useState(false);
  // Where the code went: the email, or the mobile number (5 Dec 2026)
  const [submittedTo, setSubmittedTo] = useState<ForgotPasswordRequest | null>(null);
  // Every send takes a check of its own, the first and each "Resend": the API
  // asks for one, and a used token is refused (6 Dec 2026: "Resend" sent none,
  // and a second try sent the spent one)
  const captcha = useTurnstileToken();

  // OTP step state
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [resendTimer, setResendTimer] = useState(0);
  const [isResending, setIsResending] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
    getValues,
    setValue,
    clearErrors,
    control,
  } = useForm<ForgotPasswordFormData>({
    resolver: zodResolver(forgotPasswordSchema),
    // From older links' ?email=; what the sign-in form handed over is read below
    defaultValues: { email: searchParams.get('email') ?? '', mobileNumber: '' },
  });

  // The email, or the mobile number: filling one blocks the other. As
  // subscriptions, never `watch()` while drawing (React Compiler)
  const [emailValue, mobileValue] = useWatch({ control, name: ['email', 'mobileNumber'] });
  const typedEmail = emailValue?.trim() ?? '';
  const byMobile = !typedEmail && Boolean(mobileValue);

  // What the sign-in form handed over (its email, or its mobile number), read
  // once this page is in the browser: sessionStorage isn't on the server, and
  // what's filled decides which field is blocked
  useEffect(() => {
    if (getValues('email')) return;
    const email = readHandedOffEmail();
    const phone = readHandedOffPhone();
    if (email) setValue('email', email);
    else if (phone) setValue('mobileNumber', phone);
  }, [getValues, setValue]);

  // Resend countdown
  useEffect(() => {
    if (resendTimer <= 0) return;
    const interval = setInterval(() => {
      setResendTimer((prev) => prev - 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [resendTimer]);

  const onSubmitEmail = async (data: ForgotPasswordFormData) => {
    // One of the two, never both (the schema makes sure)
    const named: ForgotPasswordRequest = data.email
      ? { email: data.email }
      : { mobileNumber: data.mobileNumber ?? '' };
    if (!captcha.ready) {
      showToast.info(TURNSTILE_WAIT_TEXT);
      return;
    }
    setIsLoading(true);
    try {
      await authService.forgotPassword(named, captcha.spend());
      setSubmittedTo(named);
      setResendTimer(otpConfig.RESEND_COOLDOWN);
      setStep('otp');
    } catch (err) {
      const error = err as ApiError;
      formFailed('forgot_password', errorCodeOf(err), { step: 'email' });
      showToast.error(error.message || 'Failed to send reset code');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResend = async () => {
    if (!submittedTo) return;
    if (!captcha.ready) {
      showToast.info(TURNSTILE_WAIT_TEXT);
      return;
    }
    setIsResending(true);
    try {
      await authService.forgotPassword(submittedTo, captcha.spend());
      showToast.success('New verification code sent!');
      setResendTimer(otpConfig.RESEND_COOLDOWN);
      setOtp('');
    } catch (err) {
      const error = err as ApiError;
      showToast.error(error.message || 'Failed to resend code');
    } finally {
      setIsResending(false);
    }
  };

  const handleResetPassword = async () => {
    if (otp.length !== otpConfig.LENGTH) {
      formFailed('forgot_password', 'VALIDATION', { step: 'code' });
      showToast.error('Please enter the 6-digit verification code');
      return;
    }
    if (!newPassword) {
      formFailed('forgot_password', 'VALIDATION', { step: 'code' });
      showToast.error('Please enter a new password');
      return;
    }
    if (newPassword !== confirmPassword) {
      formFailed('forgot_password', 'VALIDATION', { step: 'code' });
      showToast.error('Passwords do not match');
      return;
    }

    if (!submittedTo) return;
    setIsLoading(true);
    try {
      await authService.resetPassword({
        token: otp,
        // Whose code it is (the email, or the mobile number): a code alone doesn't say
        ...submittedTo,
        password: newPassword,
        confirmPassword,
      });
      setStep('success');
      formSucceeded('forgot_password');
      showToast.success('Password reset successfully!');
    } catch (err) {
      const error = err as ApiError;
      formFailed('forgot_password', errorCodeOf(err), { step: 'code' });
      showToast.error(error.message || 'Failed to reset password. The code may have expired.');
    } finally {
      setIsLoading(false);
    }
  };

  const slideVariants = {
    enter: { x: 20, opacity: 0 },
    center: { x: 0, opacity: 1 },
    exit: { x: -20, opacity: 0 },
  };

  return (
    <AuthLayout>
      <JsonLd id="jsonld-forgot-password" data={forgotPasswordJsonLd} />
      <div className="rounded-2xl border border-[var(--border)] bg-white p-6 shadow-sm sm:p-8">
        <AnimatePresence mode="wait">
          {/* Step 1: Enter Email */}
          {step === 'email' && (
            <motion.div
              key="email"
              variants={slideVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={{ duration: 0.2 }}
            >
              <Tooltip content="Go back to login">
                <Link
                  href={loginHref}
                  className="mb-6 inline-flex items-center gap-1 text-sm text-[var(--text-muted)] hover:text-[var(--text)]"
                >
                  <ArrowLeft className="h-4 w-4" /> Back to Login
                </Link>
              </Tooltip>

              <div className="mb-6 text-center">
                <div className="bg-primary-light mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full">
                  <Mail className="text-primary h-7 w-7" />
                </div>
                <h1 className="text-2xl font-bold text-[var(--text)]">Forgot Password?</h1>
                <p className="mt-2 text-sm text-[var(--text-muted)]">
                  No worries, we&apos;ll send you a reset code.
                </p>
              </div>

              <form
                onSubmit={handleSubmit(onSubmitEmail)}
                className="space-y-4"
                data-track-form="forgot_password"
              >
                {/* The email, or the mobile number: filling one blocks the other */}
                <Input
                  label="Email Address"
                  type="email"
                  placeholder="Enter your registered email"
                  leftIcon={<Mail className="h-4 w-4" />}
                  error={errors.email?.message}
                  disabled={byMobile}
                  helperText={
                    byMobile ? 'Clear the mobile number to get the code by email' : undefined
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
                      ? 'Clear the email to get the code by text'
                      : 'A verified mobile number: the code comes by text'
                  }
                  disabled={Boolean(typedEmail)}
                  value={mobileValue ?? ''}
                  onValueChange={(value) => {
                    setValue('mobileNumber', value);
                    clearErrors(['email', 'mobileNumber']);
                  }}
                />

                {captcha.widget}

                <Button
                  type="submit"
                  fullWidth
                  isLoading={isLoading}
                  tooltip={
                    byMobile
                      ? 'Text a password reset code to your mobile number'
                      : 'Send password reset code to your email'
                  }
                >
                  Send Reset Code
                </Button>
              </form>
            </motion.div>
          )}

          {/* Step 2: Enter OTP + New Password */}
          {step === 'otp' && (
            <motion.div
              key="otp"
              variants={slideVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={{ duration: 0.2 }}
            >
              <Tooltip content="Go back to the first step">
                <button
                  type="button"
                  onClick={() => {
                    setStep('email');
                    setOtp('');
                  }}
                  className="mb-6 inline-flex items-center gap-1 text-sm text-[var(--text-muted)] hover:text-[var(--text)]"
                >
                  <ArrowLeft className="h-4 w-4" /> Back
                </button>
              </Tooltip>

              <div className="mb-6 text-center">
                <div className="bg-primary-light mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full">
                  <Lock className="text-primary h-7 w-7" />
                </div>
                <h1 className="text-2xl font-bold text-[var(--text)]">Reset Password</h1>
                <p className="mt-2 text-sm text-[var(--text-muted)]">
                  {submittedTo && 'mobileNumber' in submittedTo
                    ? 'Enter the 6-digit code texted to '
                    : 'Enter the 6-digit code sent to '}
                  <span className="font-medium text-[var(--text)]" {...PRIVATE}>
                    {submittedTo &&
                      ('mobileNumber' in submittedTo
                        ? submittedTo.mobileNumber
                        : submittedTo.email)}
                  </span>
                </p>
                {submittedTo && 'mobileNumber' in submittedTo && (
                  // The same page whether or not the number names an account: say when none comes
                  <p className="mt-2 text-xs text-[var(--text-muted)]">
                    A code is texted only to a verified mobile number. If yours isn&apos;t verified,
                    go back and use your email.
                  </p>
                )}
              </div>

              <form
                data-track-form="forgot_password"
                onSubmit={(e) => {
                  e.preventDefault();
                  handleResetPassword();
                }}
                className="space-y-5"
              >
                <OtpInput value={otp} onChange={setOtp} length={otpConfig.LENGTH} autoFocus />

                {/* Timer + Resend */}
                <div className="text-center">
                  <p className="text-sm text-[var(--text-muted)]">
                    Didn&apos;t receive the code?{' '}
                    {resendTimer > 0 ? (
                      <span className="text-[var(--text-secondary)]">Resend in {resendTimer}s</span>
                    ) : (
                      <Tooltip
                        content={
                          submittedTo && 'mobileNumber' in submittedTo
                            ? 'Text the code to your mobile number again'
                            : 'Resend verification code to your email'
                        }
                        inline
                      >
                        <button
                          type="button"
                          onClick={handleResend}
                          disabled={isResending}
                          className="text-primary font-medium hover:underline disabled:opacity-50"
                        >
                          {isResending ? 'Sending...' : 'Resend Code'}
                        </button>
                      </Tooltip>
                    )}
                  </p>
                  {/* "Resend Code"'s own check */}
                  {captcha.widget}
                </div>

                {/* New password fields */}
                <div className="space-y-4 pt-2">
                  <Input
                    label="New Password"
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Enter new password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    leftIcon={<Lock className="h-4 w-4" />}
                    rightIcon={
                      <Tooltip content={showPassword ? 'Hide password' : 'Show password'}>
                        <button
                          type="button"
                          tabIndex={-1}
                          onClick={() => setShowPassword(!showPassword)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                        >
                          {showPassword ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </Tooltip>
                    }
                    required
                  />
                  <PasswordStrength password={newPassword} />

                  <Input
                    label="Confirm Password"
                    type={showConfirm ? 'text' : 'password'}
                    placeholder="Confirm new password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    leftIcon={<Lock className="h-4 w-4" />}
                    rightIcon={
                      <Tooltip content={showConfirm ? 'Hide password' : 'Show password'}>
                        <button
                          type="button"
                          tabIndex={-1}
                          onClick={() => setShowConfirm(!showConfirm)}
                          aria-label={showConfirm ? 'Hide password' : 'Show password'}
                        >
                          {showConfirm ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </Tooltip>
                    }
                    required
                  />
                </div>

                <Button
                  type="submit"
                  fullWidth
                  isLoading={isLoading}
                  disabled={otp.length !== otpConfig.LENGTH || !newPassword || !confirmPassword}
                  tooltip="Reset your password"
                >
                  Reset Password
                </Button>
              </form>
            </motion.div>
          )}

          {/* Step 3: Success */}
          {step === 'success' && (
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
                <h2 className="text-xl font-bold text-[var(--text)]">Password Reset!</h2>
                <p className="mt-2 text-sm text-[var(--text-secondary)]">
                  Your password has been successfully reset. You can now log in with your new
                  password.
                </p>
                <Button
                  fullWidth
                  className="mt-6"
                  onClick={() => router.push(loginHref)}
                  tooltip="Go back to login"
                >
                  Go to Login
                </Button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </AuthLayout>
  );
}
