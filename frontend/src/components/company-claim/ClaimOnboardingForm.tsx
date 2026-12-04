'use client';

/**
 * Account set-up for an approved company claim (the link in the approval
 * email). The same steps and fields as registering: details, password (with
 * the strength meter, terms and Turnstile), then the 6-digit code emailed to
 * the address, then the welcome screen and the employer dashboard. For a
 * registered company that wasn't verified, the company's existing account
 * takes these details; for an unclaimed profile, a new account is created.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  BadgeCheck,
  Building2,
  CheckCircle,
  Eye,
  EyeOff,
  Lock,
  Mail,
  User,
} from 'lucide-react';
import OtpInput from '@/components/auth/OtpInput';
import PasswordStrength from '@/components/auth/PasswordStrength';
import Turnstile from '@/components/auth/Turnstile';
import LegalModal from '@/components/common/LegalModal';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import PhoneInput from '@/components/ui/PhoneInput';
import Spinner from '@/components/ui/Spinner';
import { showToast } from '@/components/ui/Toast';
import Tooltip from '@/components/ui/Tooltip';
import { ROLE_DASHBOARDS } from '@/constants/routes';
import { useOtpConfig } from '@/hooks/use-otp-config';
import { usePasswordRules } from '@/hooks/use-security-config';
import { broadcastLogin } from '@/lib/auth-channel';
import { firstInvalidField, saveErrorMessage } from '@/lib/form-fields';
import { cn } from '@/lib/utils';
import { companyClaimService } from '@/services/company-claim.service';
import { useAuthStore } from '@/store/auth.store';
import type { ApiError } from '@/types/api';
import type { ClaimOnboardingContext } from '@/types/company-claim';
import { createPasswordSchema, emailSchema, nameSchema, phoneSchema } from '@/utils/validation';
import type { PasswordRules } from '@/constants/config';
import { SignedInNotice } from './claim-utils';
import { LinkProblem } from './ClaimInfoForm';
import { errorCodeOf, formFailed, formSucceeded } from '@/lib/analytics/funnel';

type Step = 'info' | 'password' | 'verify' | 'success';

function makeSchema(rules: PasswordRules) {
  return z
    .object({
      firstName: nameSchema.max(50, 'First name must be at most 50 characters'),
      lastName: nameSchema.max(50, 'Last name must be at most 50 characters'),
      email: emailSchema.max(254, 'Email must be at most 254 characters'),
      mobileNumber: phoneSchema.optional().or(z.literal('')),
      password: createPasswordSchema(rules),
      confirmPassword: z.string().min(1, 'Please confirm your password'),
      acceptTerms: z.boolean().refine((v) => v === true, {
        message: 'You must accept the terms and conditions',
      }),
    })
    .refine((d) => d.password === d.confirmPassword, {
      message: 'Passwords do not match',
      path: ['confirmPassword'],
    });
}

type FormValues = z.infer<ReturnType<typeof makeSchema>>;

export default function ClaimOnboardingForm({ token }: { token: string }) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const isHydrated = useAuthStore((s) => s.isHydrated);
  const [finished, setFinished] = useState(false);
  const { data, isLoading, error } = useQuery({
    queryKey: ['company-claim', 'onboarding', token],
    queryFn: () => companyClaimService.onboarding(token),
    retry: false,
    // Once the account exists the link is spent: don't refetch into an error.
    enabled: !finished,
  });

  if (isLoading) {
    return (
      <div className="flex justify-center py-20">
        <Spinner />
      </div>
    );
  }
  if (!finished && (error || !data)) return <LinkProblem error={error as ApiError | null} />;
  if (!finished && isHydrated && isAuthenticated) {
    return <SignedInNotice what="Setting up the company account" />;
  }
  return <OnboardingForm token={token} context={data!} onFinished={() => setFinished(true)} />;
}

function OnboardingForm({
  token,
  context,
  onFinished,
}: {
  token: string;
  context: ClaimOnboardingContext;
  onFinished: () => void;
}) {
  const router = useRouter();
  const otpConfig = useOtpConfig();
  const passwordRules = usePasswordRules();
  const storeLogin = useAuthStore((s) => s.login);
  const [step, setStep] = useState<Step>(context.otpPending ? 'verify' : 'info');
  const [codeSentTo, setCodeSentTo] = useState(context.pendingEmail ?? '');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileKey, setTurnstileKey] = useState(0);
  const [legalModal, setLegalModal] = useState<'terms' | 'privacy' | null>(null);
  const [otp, setOtp] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [resendTimer, setResendTimer] = useState(0);
  const [resending, setResending] = useState(false);

  const schema = useMemo(() => makeSchema(passwordRules), [passwordRules]);
  const {
    register,
    control,
    trigger,
    setValue,
    setError,
    getValues,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      firstName: context.prefill.firstName,
      lastName: context.prefill.lastName,
      email: context.prefill.email,
      mobileNumber: context.prefill.mobileNumber,
      password: '',
      confirmPassword: '',
      acceptTerms: false,
    },
  });
  // Subscriptions, never `watch()` while drawing: React Compiler may keep a
  // `watch()` result from the first draw (3 Dec 2026)
  const [password, mobileNumber] = useWatch({ control, name: ['password', 'mobileNumber'] });

  useEffect(() => {
    if (resendTimer <= 0) return;
    const t = setInterval(() => setResendTimer((s) => s - 1), 1000);
    return () => clearInterval(t);
  }, [resendTimer]);

  const handleInfoNext = async () => {
    if (await trigger(['firstName', 'lastName', 'email', 'mobileNumber'])) setStep('password');
  };

  const start = async () => {
    if (!(await trigger(['password', 'confirmPassword', 'acceptTerms']))) return;
    const v = getValues();
    setBusy(true);
    try {
      const res = await companyClaimService.startOnboarding(
        token,
        {
          firstName: v.firstName.trim(),
          lastName: v.lastName.trim(),
          email: v.email.trim(),
          mobileNumber: v.mobileNumber || undefined,
          password: v.password,
          acceptTerms: v.acceptTerms,
        },
        turnstileToken || undefined,
      );
      if (res.breachWarning) showToast.warning(res.breachWarning);
      showToast.success('We emailed you a verification code.');
      setCodeSentTo(res.email);
      setOtp('');
      setResendTimer(res.resendCooldown || otpConfig.RESEND_COOLDOWN);
      setStep('verify');
    } catch (err) {
      formFailed('claim_onboarding', errorCodeOf(err), { step: 'password' });
      const invalid = firstInvalidField(err);
      const field = invalid?.field as keyof FormValues | undefined;
      if (field && field in getValues()) {
        setError(field, { message: invalid!.message });
        if (
          field === 'email' ||
          field === 'firstName' ||
          field === 'lastName' ||
          field === 'mobileNumber'
        ) {
          setStep('info');
        }
      }
      showToast.error(saveErrorMessage(err, 'Something went wrong. Please try again.'));
    } finally {
      // A Turnstile token works once.
      setTurnstileToken('');
      setTurnstileKey((k) => k + 1);
      setBusy(false);
    }
  };

  const verify = useCallback(
    async (code: string) => {
      if (code.length !== otpConfig.LENGTH || verifying) return;
      setVerifying(true);
      try {
        const { user } = await companyClaimService.verify(token, code);
        onFinished();
        storeLogin(user);
        broadcastLogin(user);
        setStep('success');
        // The API records the sign-up itself (method company_claim)
        formSucceeded('claim_onboarding');
        showToast.success('Your company account is ready');
        setTimeout(() => router.push(ROLE_DASHBOARDS.EMPLOYER), 2200);
      } catch (err) {
        formFailed('claim_onboarding', errorCodeOf(err), { step: 'verify' });
        showToast.error((err as ApiError)?.message || 'Invalid or expired verification code.');
      } finally {
        setVerifying(false);
      }
    },
    [otpConfig.LENGTH, verifying, token, onFinished, storeLogin, router],
  );

  const resend = async () => {
    setResending(true);
    try {
      const res = await companyClaimService.resendOtp(token);
      showToast.success('Verification code resent!');
      setResendTimer(res.resendCooldown || otpConfig.RESEND_COOLDOWN);
      setOtp('');
    } catch (err) {
      showToast.error((err as ApiError)?.message || 'Failed to resend the code');
    } finally {
      setResending(false);
    }
  };

  const slide = {
    enter: { x: 20, opacity: 0 },
    center: { x: 0, opacity: 1 },
    exit: { x: -20, opacity: 0 },
  };

  return (
    <>
      <div className="rounded-2xl border border-[var(--border)] bg-white p-6 shadow-sm sm:p-8">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center overflow-hidden rounded-xl border border-[var(--border)] bg-white">
            {context.company.logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={context.company.logo} alt="" className="h-full w-full object-contain" />
            ) : (
              <Building2 className="h-7 w-7 text-[var(--text-muted)]" />
            )}
          </div>
          <h1 className="text-2xl font-bold text-[var(--text)]">
            Set up {context.company.companyName}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Your claim <span className="font-mono">{context.reference}</span> is approved.
          </p>
        </div>

        {step !== 'success' && (
          <div className="mb-6 flex items-center justify-center gap-2">
            {(['info', 'password', 'verify'] as const).map((s, i) => {
              const order = ['info', 'password', 'verify', 'success'];
              const current = order.indexOf(step);
              return (
                <div key={s} className="flex items-center gap-2">
                  <div
                    className={cn(
                      'flex h-7 w-7 items-center justify-center rounded-full text-xs font-medium transition-colors',
                      step === s
                        ? 'bg-primary text-white'
                        : current > i
                          ? 'bg-success-dark text-white'
                          : 'bg-[var(--bg-tertiary)] text-[var(--text-muted)]',
                    )}
                  >
                    {i + 1}
                  </div>
                  {i < 2 && (
                    <div
                      className={cn('h-0.5 w-8', current > i ? 'bg-success' : 'bg-[var(--border)]')}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}

        {context.subject === 'REGISTERED_ACCOUNT' && step === 'info' && (
          <p className="mb-5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
            {context.company.companyName} already has an account on Hire Adda. Setting up hands it
            to you: it will sign in with the email and password you choose here, and anyone signed
            in to it now will be signed out.
          </p>
        )}

        <form
          noValidate
          data-track-form="claim_onboarding"
          onSubmit={(e) => {
            e.preventDefault();
            if (step === 'info') void handleInfoNext();
            else if (step === 'password') void start();
            else if (step === 'verify') void verify(otp);
          }}
        >
          <AnimatePresence mode="wait">
            {step === 'info' && (
              <motion.div
                key="info"
                variants={slide}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: 0.2 }}
                className="space-y-4"
              >
                <Input
                  label="Company Name"
                  value={context.company.companyName}
                  leftIcon={<Building2 className="h-4 w-4" />}
                  disabled
                  readOnly
                />
                <div className="grid grid-cols-2 gap-3">
                  <Input
                    label="First Name"
                    placeholder="First name"
                    leftIcon={<User className="h-4 w-4" />}
                    error={errors.firstName?.message}
                    required
                    autoFocus
                    {...register('firstName')}
                  />
                  <Input
                    label="Last Name"
                    placeholder="Last name"
                    error={errors.lastName?.message}
                    required
                    {...register('lastName')}
                  />
                </div>
                <Input
                  label="Email Address"
                  type="email"
                  placeholder="Enter your email"
                  leftIcon={<Mail className="h-4 w-4" />}
                  helperText="The company signs in with this email. We send it a code to confirm it."
                  error={errors.email?.message}
                  required
                  {...register('email')}
                />
                <PhoneInput
                  label="Phone Number"
                  placeholder="9876xxxxxx"
                  error={errors.mobileNumber?.message}
                  helperText="Optional, for OTP verification"
                  value={mobileNumber}
                  onValueChange={(val) =>
                    setValue('mobileNumber', /^\+\d{1,4}$/.test(val) ? '' : val)
                  }
                />
                <Button type="submit" fullWidth tooltip="Continue to password step">
                  Continue
                </Button>
              </motion.div>
            )}

            {step === 'password' && (
              <motion.div
                key="password"
                variants={slide}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: 0.2 }}
                className="space-y-4"
              >
                <Tooltip content="Go back to your details">
                  <button
                    type="button"
                    onClick={() => setStep('info')}
                    className="mb-2 flex items-center gap-1 text-sm text-[var(--text-muted)] hover:text-[var(--text)]"
                  >
                    <ArrowLeft className="h-4 w-4" /> Back
                  </button>
                </Tooltip>
                <Input
                  label="Password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Create a password"
                  autoComplete="new-password"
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
                  error={errors.password?.message}
                  required
                  {...register('password')}
                />
                <PasswordStrength password={password || ''} />
                <Input
                  label="Confirm Password"
                  type={showConfirm ? 'text' : 'password'}
                  placeholder="Confirm your password"
                  autoComplete="new-password"
                  leftIcon={<Lock className="h-4 w-4" />}
                  rightIcon={
                    <Tooltip content={showConfirm ? 'Hide password' : 'Show password'}>
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={() => setShowConfirm(!showConfirm)}
                        aria-label={showConfirm ? 'Hide password' : 'Show password'}
                      >
                        {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </Tooltip>
                  }
                  error={errors.confirmPassword?.message}
                  required
                  {...register('confirmPassword')}
                />
                <label className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    className="text-primary mt-1 h-4 w-4 rounded border-[var(--border)]"
                    {...register('acceptTerms')}
                  />
                  <span className="text-sm text-[var(--text-secondary)]">
                    I agree to the{' '}
                    <Tooltip content="View Terms of Service" inline>
                      <button
                        type="button"
                        onClick={() => setLegalModal('terms')}
                        className="text-primary underline underline-offset-2"
                      >
                        Terms of Service
                      </button>
                    </Tooltip>{' '}
                    and{' '}
                    <Tooltip content="View Privacy Policy" inline>
                      <button
                        type="button"
                        onClick={() => setLegalModal('privacy')}
                        className="text-primary underline underline-offset-2"
                      >
                        Privacy Policy
                      </button>
                    </Tooltip>
                  </span>
                </label>
                {errors.acceptTerms && (
                  <p className="text-error text-sm">{errors.acceptTerms.message}</p>
                )}
                <Turnstile
                  key={turnstileKey}
                  onSuccess={setTurnstileToken}
                  onExpire={() => setTurnstileToken('')}
                />
                <Button
                  type="submit"
                  fullWidth
                  isLoading={busy}
                  tooltip="Send a code to confirm your email"
                >
                  Continue
                </Button>
              </motion.div>
            )}

            {step === 'verify' && (
              <motion.div
                key="verify"
                variants={slide}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: 0.2 }}
              >
                <div className="text-center">
                  <div className="bg-primary-light mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full">
                    <Mail className="text-primary h-7 w-7" />
                  </div>
                  <h3 className="text-lg font-semibold text-[var(--text)]">Verify Your Email</h3>
                  <p className="mt-2 text-sm text-[var(--text-secondary)]">
                    Enter the {otpConfig.LENGTH}-digit code we sent to{' '}
                    <span className="font-medium text-[var(--text)]">
                      {codeSentTo || getValues('email')}
                    </span>
                  </p>
                </div>
                <div className="mt-6 space-y-6">
                  <OtpInput
                    value={otp}
                    onChange={setOtp}
                    onComplete={(code) => void verify(code)}
                    length={otpConfig.LENGTH}
                    autoFocus
                  />
                  <Button
                    type="submit"
                    fullWidth
                    isLoading={verifying}
                    disabled={otp.length !== otpConfig.LENGTH}
                    tooltip="Verify your email and finish"
                  >
                    Verify & Continue
                  </Button>
                  <div className="text-center text-sm text-[var(--text-muted)]">
                    Didn&apos;t receive the code?{' '}
                    {resendTimer > 0 ? (
                      <span className="text-[var(--text-secondary)]">Resend in {resendTimer}s</span>
                    ) : (
                      <button
                        type="button"
                        onClick={resend}
                        disabled={resending}
                        className="text-primary font-medium hover:underline disabled:opacity-50"
                      >
                        {resending ? 'Sending...' : 'Resend Code'}
                      </button>
                    )}
                    <span className="mx-2">·</span>
                    <button
                      type="button"
                      onClick={() => setStep('info')}
                      className="text-primary font-medium hover:underline"
                    >
                      Change details
                    </button>
                  </div>
                </div>
              </motion.div>
            )}

            {step === 'success' && (
              <motion.div
                key="success"
                variants={slide}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: 0.2 }}
              >
                <div className="py-4 text-center">
                  <div className="bg-success-light mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full">
                    <CheckCircle className="text-success h-8 w-8" />
                  </div>
                  <h3 className="text-xl font-bold text-[var(--text)]">Welcome to Hire Adda!</h3>
                  <p className="mt-2 text-sm text-[var(--text-secondary)]">
                    {context.company.companyName} is now yours and shows the{' '}
                    <span className="inline-flex items-center gap-0.5 font-medium text-[var(--success-dark)]">
                      <BadgeCheck className="h-4 w-4" /> Verified
                    </span>{' '}
                    badge. Taking you to your dashboard...
                  </p>
                  <div className="mt-4 flex justify-center">
                    <div className="h-1.5 w-48 overflow-hidden rounded-full bg-[var(--bg-tertiary)]">
                      <motion.div
                        className="bg-primary h-full rounded-full"
                        initial={{ width: '0%' }}
                        animate={{ width: '100%' }}
                        transition={{ duration: 2.2, ease: 'easeInOut' }}
                      />
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </form>
      </div>
      <LegalModal
        isOpen={legalModal !== null}
        onClose={() => setLegalModal(null)}
        type={legalModal ?? 'terms'}
      />
    </>
  );
}
