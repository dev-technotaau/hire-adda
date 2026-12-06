'use client';

/**
 * Shared register form used by /auth/register/candidate and
 * /auth/register/employer. Role is locked at the page level — the form
 * itself has NO tab UI. Every other behaviour (info → password → verify →
 * success steps, OTP, resend timer, password strength, terms modal,
 * Turnstile, post-verify redirect) is identical to the legacy combined
 * /auth/register page.
 */

import OtpInput from '@/components/auth/OtpInput';
import PasswordStrength from '@/components/auth/PasswordStrength';
import CompanyMatchList from '@/components/company-integrity/CompanyMatchList';
import Textarea from '@/components/ui/Textarea';
import { companyIdentityService } from '@/services/company-integrity.service';
import { teamService } from '@/services/team.service';
import RoleBadge from '@/components/team/RoleBadge';
import {
  identityConflictOf,
  type IdentityCheckResult,
  type PublicIdentityMatch,
} from '@/types/company-integrity';
import Turnstile from '@/components/auth/Turnstile';
import AuthSupportFooter from '@/components/support/AuthSupportFooter';
import AuthRoleTabs from '@/components/auth/AuthRoleTabs';
import LegalModal from '@/components/common/LegalModal';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import PhoneInput from '@/components/ui/PhoneInput';
import { showToast } from '@/components/ui/Toast';
import Tooltip from '@/components/ui/Tooltip';
import { ROLE_DASHBOARDS, ROUTES } from '@/constants/routes';
import { useAuth } from '@/hooks/use-auth';
import { useOtpConfig } from '@/hooks/use-otp-config';
import { usePasswordRules } from '@/hooks/use-security-config';
import { cn } from '@/lib/utils';
import { authService } from '@/services/auth.service';
import { broadcastLogin } from '@/lib/auth-channel';
import { useAuthStore } from '@/store/auth.store';
import type { ApiError } from '@/types/api';
import type { Role } from '@/types/auth';
import { createRegisterSchema, type RegisterFormData } from '@/validators/auth';
import type { FaqAudience, FaqPageContext } from '@/data/faqs';
import { zodResolver } from '@hookform/resolvers/zod';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  Building2,
  CheckCircle,
  Eye,
  EyeOff,
  Lock,
  Mail,
  User,
  UserPlus,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { safeRedirectPath, withRedirect } from '@/lib/safe-redirect';
import { analytics } from '@/lib/analytics/track';
import { errorCodeOf, formFailed, formSucceeded, useFunnelStep } from '@/lib/analytics/funnel';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useQuery } from '@tanstack/react-query';
import { PRIVATE } from '@/lib/analytics/privacy';

/** `company`: the employer's company matches one already on Hire Adda (company integrity). */
type Step = 'info' | 'company' | 'password' | 'verify' | 'success';

export type RegisterFormRole = 'CANDIDATE' | 'EMPLOYER';

const LOGIN_HREF: Record<RegisterFormRole, string> = {
  CANDIDATE: ROUTES.AUTH.LOGIN_CANDIDATE,
  EMPLOYER: ROUTES.AUTH.LOGIN_EMPLOYER,
};

const FAQ_PAGE_CONTEXT: Record<RegisterFormRole, FaqPageContext> = {
  CANDIDATE: 'register-candidate',
  EMPLOYER: 'register-employer',
};

const FAQ_AUDIENCE: Record<RegisterFormRole, FaqAudience> = {
  CANDIDATE: 'candidate',
  EMPLOYER: 'employer',
};

interface RoleRegisterFormProps {
  role: RegisterFormRole;
  /** Chrome toggles — default true (candidate pages unchanged). The employer
      auth pages set these false and render that chrome in their own shell. */
  showRoleTabs?: boolean;
  showCrossLinks?: boolean;
  showSupportFooter?: boolean;
}

export default function RoleRegisterForm({
  role,
  // The Candidate/Employer role-switch pill is hidden everywhere by default —
  // the enhanced auth shells provide the cross-role link in their own header.
  // Pass showRoleTabs to explicitly opt back in.
  showRoleTabs = false,
  showCrossLinks = true,
  showSupportFooter = true,
}: RoleRegisterFormProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const otpConfig = useOtpConfig();
  const passwordRules = usePasswordRules();
  const { register: registerUser } = useAuth();
  const storeLogin = useAuthStore((s) => s.login);

  const [step, setStep] = useState<Step>('info');
  // Role is locked from props — no tab switching here. Kept as `activeTab`
  // internally to keep the form logic byte-identical to the legacy combined
  // page during extraction (just one less degree of freedom).
  const activeTab = role;
  // Conversion tracking: each step shown, and where people leave (src/tracking)
  const funnel = activeTab === 'EMPLOYER' ? 'register_employer' : 'register_candidate';
  useFunnelStep(funnel, step, {
    index: ['info', 'company', 'password', 'verify', 'success'].indexOf(step),
  });
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [legalModal, setLegalModal] = useState<'terms' | 'privacy' | null>(null);
  const [otp, setOtp] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [resendTimer, setResendTimer] = useState(0);
  const [isResending, setIsResending] = useState(false);

  // Company integrity: is the employer's company already on Hire Adda? The
  // check runs when they leave the first step; a match is answered here
  // (join its team, claim its page, or register a different business).
  const [identity, setIdentity] = useState<IdentityCheckResult | null>(null);
  const [checkingCompany, setCheckingCompany] = useState(false);
  const [intent, setIntent] = useState<'NEW' | 'JOIN' | null>(null);
  const [joinTarget, setJoinTarget] = useState<PublicIdentityMatch | null>(null);
  const [joinMessage, setJoinMessage] = useState('');
  const [joinTitle, setJoinTitle] = useState('');

  // Signing up from a team invitation (`?invite=<token>`, employers): the
  // account is made with the invited email and no company of its own; it
  // joins the inviting company's team once the email is confirmed.
  const inviteParam = role === 'EMPLOYER' ? (searchParams.get('invite') ?? '').trim() : '';
  const inviteToken = /^[a-f0-9]{16,128}$/i.test(inviteParam) ? inviteParam : '';
  const { data: invitation, isError: invitationBroken } = useQuery({
    queryKey: ['team-invitation', inviteToken, 'signup'],
    queryFn: () => teamService.previewInvitation(inviteToken),
    enabled: Boolean(inviteToken),
    retry: false,
    staleTime: 5 * 60 * 1000,
  });
  const inviteOpen = Boolean(inviteToken) && invitation?.status === 'PENDING';
  // The cursor starts in the first field. An invitation link starts it in
  // First Name: Company Name is hidden once an open invitation loads.
  const companyNameFirst = activeTab === 'EMPLOYER' && !inviteToken;
  const [differentBusiness, setDifferentBusiness] = useState(false);
  const [linkUnclaimedIds, setLinkUnclaimedIds] = useState<string[]>([]);

  const dynamicSchema = useMemo(() => createRegisterSchema(passwordRules), [passwordRules]);

  const {
    register,
    control,
    formState: { errors },
    getValues,
    trigger,
    setValue,
  } = useForm<RegisterFormData>({
    resolver: zodResolver(dynamicSchema),
    defaultValues: {
      firstName: '',
      lastName: '',
      email: '',
      password: '',
      confirmPassword: '',
      role,
      mobileNumber: '',
      companyName: '',
      acceptTerms: false,
    },
  });

  // Lock the form's role to the page-level role on mount and on prop change.
  useEffect(() => {
    setValue('role', role);
  }, [role, setValue]);

  // An open invitation fixes the email (it was sent there) and the company
  useEffect(() => {
    if (!inviteOpen || !invitation) return;
    setValue('email', invitation.email, { shouldValidate: true });
    setValue('companyName', invitation.company.name, { shouldValidate: true });
  }, [inviteOpen, invitation, setValue]);

  // What the form shows of its fields, as subscriptions, never `watch()` while
  // drawing: React Compiler may keep a `watch()` result from the first draw
  // (3 Dec 2026). Handlers read the values as they are (getValues).
  const [password, mobileNumber, companyName, email] = useWatch({
    control,
    name: ['password', 'mobileNumber', 'companyName', 'email'],
  });

  // Resend cooldown timer
  useEffect(() => {
    if (resendTimer <= 0) return;
    const interval = setInterval(() => {
      setResendTimer((prev) => prev - 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [resendTimer]);

  // A code works once, and it's sent as its last digit is typed: never again by
  // a click on the button at the same moment
  const codeSent = useRef(false);

  // The code box passes the code: this render's state lacks its last digit
  const handleOtpVerify = useCallback(
    async (typed?: string) => {
      const code = typeof typed === 'string' ? typed : otp;
      if (code.length !== otpConfig.LENGTH || codeSent.current) return;
      codeSent.current = true;
      setIsVerifying(true);
      try {
        // With whose code it is: a code alone doesn't say
        const res = await authService.verifyEmail({
          token: code,
          email: getValues('email').trim(),
        });
        const verifiedUser = res.data.user;
        // Confirmed, but not signed in (it isn't a new account): they sign in
        if (!verifiedUser) {
          formSucceeded(funnel);
          showToast.success('Email verified! Please sign in.');
          // This role's sign-in (it was the chooser, which asked again), then where they were going
          router.push(withRedirect(LOGIN_HREF[role], searchParams.get('redirect')));
          return;
        }
        showToast.success('Email verified! Taking you to your dashboard...');
        setStep('success');

        // Tokens are set as httpOnly cookies by the BFF — just store user
        // Conversion: the sign-up confirmed (the API records it too, same key)
        formSucceeded(funnel);
        analytics.track(
          { name: 'email_verified', props: { role: verifiedUser.role } },
          { dedupeKey: `email_verified:${verifiedUser.id}` },
        );
        storeLogin(verifiedUser);
        broadcastLogin(verifiedUser);
        const userRole = verifiedUser.role as Role;
        // Honor `?redirect=...` so flows like team-invite acceptance
        // (`/team/accept?token=`) auto-resume after signup. Default to the
        // role's dashboard when no redirect is specified.
        // A page on this site only ("//evil.com" also starts with "/").
        // An employer who asked to join a company waits for its answer there.
        // Joined by invitation: its page confirms the seat and opens the dashboard.
        const target =
          safeRedirectPath(searchParams.get('redirect')) ??
          (inviteOpen
            ? `/team/accept?token=${encodeURIComponent(inviteToken)}`
            : intent === 'JOIN'
              ? ROUTES.EMPLOYER.JOIN_REQUEST
              : ROLE_DASHBOARDS[userRole]);
        setTimeout(() => {
          router.push(target);
        }, 1500);
      } catch (err) {
        const error = err as ApiError;
        codeSent.current = false;
        formFailed(funnel, errorCodeOf(err), { step: 'verify' });
        showToast.error(error.message || 'Invalid or expired verification code.');
      } finally {
        setIsVerifying(false);
      }
    },
    [
      otp,
      otpConfig.LENGTH,
      getValues,
      storeLogin,
      router,
      searchParams,
      intent,
      inviteOpen,
      inviteToken,
      funnel,
    ],
  );

  const handleResendOtp = async () => {
    const address = getValues('email');
    if (!address) return;
    setIsResending(true);
    try {
      await authService.resendEmailVerification(address);
      showToast.success('Verification code resent!');
      setResendTimer(otpConfig.RESEND_COOLDOWN);
      setOtp('');
    } catch (err) {
      const error = err as ApiError;
      showToast.error(error.message || 'Failed to resend verification email');
    } finally {
      setIsResending(false);
    }
  };

  const handleInfoNext = async () => {
    const fields: Array<keyof RegisterFormData> = ['firstName', 'lastName', 'email'];
    if (activeTab === 'EMPLOYER') fields.push('companyName');
    const valid = await trigger(fields);
    if (!valid) {
      formFailed(funnel, 'VALIDATION', { step: 'info' });
      return;
    }
    if (activeTab !== 'EMPLOYER' || inviteOpen) {
      setStep('password');
      return;
    }
    // Company integrity: is this company already on Hire Adda?
    setCheckingCompany(true);
    try {
      const result = await companyIdentityService.check({
        companyName: getValues('companyName') ?? '',
        email: getValues('email'),
      });
      setIdentity(result);
      setJoinTarget(null);
      setDifferentBusiness(false);
      setLinkUnclaimedIds([]);
      if (result.matches.length === 0 && result.decision === 'ALLOW') {
        setIntent('NEW');
        setStep('password');
      } else {
        setIntent(null);
        setStep('company');
      }
    } catch {
      // The check only helps: registering checks again and says so
      setIdentity(null);
      setIntent('NEW');
      setStep('password');
    } finally {
      setCheckingCompany(false);
    }
  };

  /** From the company step: register this as a new company (a different business). */
  const continueAsNewCompany = () => {
    setJoinTarget(null);
    setIntent('NEW');
    setStep('password');
  };

  /** From the company step: ask to join the chosen company's team instead. */
  const continueAsJoin = () => {
    if (!joinTarget) return;
    setIntent('JOIN');
    setStep('password');
  };

  // A confirmation is given by "different business", or, for unclaimed pages,
  // by saying each of them is this company ("link it"): both go ahead held
  const confirmKeys = identity?.decision === 'CONFIRM' ? identity.confirmKeys : [];
  const linkedAll =
    confirmKeys.length > 0 && confirmKeys.every((k) => linkUnclaimedIds.includes(k));
  const confirmCovered = differentBusiness || linkedAll;
  // Held because of a known employer's unclaimed page (no verified company in it)
  const unclaimedHold =
    identity?.decision === 'CONFIRM' &&
    identity.matches.some((m) => m.decision === 'CONFIRM' && m.status === 'UNCLAIMED') &&
    !identity.matches.some((m) => m.decision === 'CONFIRM' && m.status !== 'UNCLAIMED');

  const handlePasswordNext = async () => {
    const valid = await trigger(['password', 'confirmPassword', 'acceptTerms']);
    if (valid) {
      onSubmit(getValues());
    } else {
      formFailed(funnel, 'VALIDATION', { step: 'password' });
    }
  };

  const onSubmit = async (data: RegisterFormData) => {
    setIsLoading(true);
    const joining = data.role === 'EMPLOYER' && intent === 'JOIN' && joinTarget;
    const byInvitation = data.role === 'EMPLOYER' && inviteOpen;
    try {
      const created = await registerUser(
        {
          firstName: data.firstName,
          lastName: data.lastName,
          email: data.email,
          password: data.password,
          role: data.role,
          mobileNumber: data.mobileNumber || undefined,
          companyName: data.companyName || undefined,
          // Company integrity: what the person chose on the company step
          ...(byInvitation
            ? { inviteToken }
            : joining
              ? {
                  companyIntent: 'JOIN' as const,
                  joinCompanyId: joinTarget.id,
                  joinMessage: joinMessage.trim() || undefined,
                  joinTitle: joinTitle.trim() || undefined,
                }
              : data.role === 'EMPLOYER'
                ? {
                    companyIntent: 'NEW' as const,
                    identityAcknowledged:
                      confirmCovered && identity?.confirmKeys.length
                        ? identity.confirmKeys
                        : undefined,
                    linkUnclaimedIds: linkUnclaimedIds.length ? linkUnclaimedIds : undefined,
                  }
                : {}),
        },
        turnstileToken || undefined,
      );
      // Conversion: the account is made (the API records it too, same key,
      // so the ad platforms count it once)
      const newUserId = created?.data?.user?.id;
      analytics.track(
        {
          name: 'sign_up',
          props: {
            method: 'email',
            role: data.role,
            ...(data.role === 'EMPLOYER'
              ? { intent: byInvitation ? 'INVITE' : joining ? 'JOIN' : 'NEW' }
              : {}),
          },
        },
        {
          ...(newUserId ? { dedupeKey: `sign_up:${newUserId}` } : {}),
          userData: { email: data.email, phone: data.mobileNumber || null },
        },
      );
      showToast.success(
        byInvitation && invitation
          ? `Account created! Confirm your email and you join ${invitation.company.name}.`
          : joining
            ? `Account created! Confirm your email and we'll send your request to ${joinTarget.companyName}.`
            : 'Account created! Please check your email for the verification code.',
      );
      setStep('verify');
      setResendTimer(otpConfig.RESEND_COOLDOWN);
    } catch (err) {
      const error = err as ApiError;
      // The company matched one already on Hire Adda since the first step
      // (or the first check couldn't run): show the choices again.
      const conflict = identityConflictOf(err);
      if (conflict) {
        setIdentity({
          decision:
            conflict.decision === 'BLOCK' || conflict.decision === 'CONFIRM'
              ? conflict.decision
              : 'FLAG',
          field: conflict.field,
          message: conflict.message,
          confirmKeys: conflict.confirmKeys,
          matches: conflict.matches,
        });
        setIntent(null);
        setDifferentBusiness(false);
        setStep('company');
      }
      formFailed(funnel, errorCodeOf(err), { step: 'password' });
      showToast.error(error.message || 'Registration failed');
    } finally {
      setIsLoading(false);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (step === 'info') handleInfoNext();
    else if (step === 'password') handlePasswordNext();
    else if (step === 'verify') handleOtpVerify();
    // The company step's choices are its own buttons
  };

  const slideVariants = {
    enter: { x: 20, opacity: 0 },
    center: { x: 0, opacity: 1 },
    exit: { x: -20, opacity: 0 },
  };

  return (
    <>
      <div className="rounded-2xl border border-[var(--border)] bg-white p-6 shadow-sm sm:p-8">
        {/* Candidate / Employer role tabs — same pill-toggle layout the
            pre-cutover unified /auth/register page used. */}
        {showRoleTabs && (
          <AuthRoleTabs mode="register" active={role === 'CANDIDATE' ? 'candidate' : 'employer'} />
        )}
        <div className="mb-6 text-center">
          <h1 className="text-2xl font-bold text-[var(--text)]">Create Account</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Join Hire Adda to find your perfect match
          </p>
        </div>

        {/* Step indicator */}
        {step !== 'success' && (
          <div className="mb-6 flex items-center justify-center gap-2">
            {(['info', 'password', 'verify'] as const).map((s, i) => {
              const stepOrder = ['info', 'password', 'verify', 'success'];
              // The company step is part of the first
              const shown = step === 'company' ? 'info' : step;
              const currentIdx = stepOrder.indexOf(shown);
              return (
                <div key={s} className="flex items-center gap-2">
                  <div
                    className={cn(
                      'flex h-7 w-7 items-center justify-center rounded-full text-xs font-medium transition-colors',
                      shown === s
                        ? 'bg-primary text-white'
                        : currentIdx > i
                          ? 'bg-success-dark text-white'
                          : 'bg-[var(--bg-tertiary)] text-[var(--text-muted)]',
                    )}
                  >
                    {i + 1}
                  </div>
                  {i < 2 && (
                    <div
                      className={cn(
                        'h-0.5 w-8',
                        currentIdx > i ? 'bg-success' : 'bg-[var(--border)]',
                      )}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}

        <form onSubmit={handleFormSubmit} data-track-form={funnel}>
          <AnimatePresence mode="wait">
            {step === 'info' && (
              <motion.div
                key="info"
                variants={slideVariants}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: 0.2 }}
                className="space-y-4"
              >
                {/* Social — temporarily disabled, uncomment when OAuth is configured */}
                {/* <SocialButtons mode="register" role={activeTab} /> */}
                {/* <Divider label="OR" /> */}

                {inviteOpen && invitation && (
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-4">
                    <p className="flex items-center gap-2 text-xs font-semibold tracking-wide text-[var(--text-muted)] uppercase">
                      <UserPlus className="h-3.5 w-3.5" /> Joining a team
                    </p>
                    <p className="mt-1 text-sm text-[var(--text)]">
                      <span className="font-semibold">{invitation.inviterName}</span> invited you to{' '}
                      <span className="font-semibold">{invitation.company.name}</span> as
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <RoleBadge role={invitation.role} />
                      {invitation.title && (
                        <span className="text-sm text-[var(--text-secondary)]">
                          {invitation.title}
                        </span>
                      )}
                    </div>
                    <p className="mt-2 text-xs text-[var(--text-muted)]">
                      Your account has no company of its own: you join this team once you confirm
                      your email.
                    </p>
                  </div>
                )}
                {inviteToken && (invitationBroken || (invitation && !inviteOpen)) && (
                  <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                    This invitation is no longer open, so you&apos;re creating an account of your
                    own. Ask the company to send a new invitation if you meant to join it.
                  </p>
                )}

                {activeTab === 'EMPLOYER' && !inviteOpen && (
                  <Input
                    label="Company Name"
                    placeholder="Your company or agency name"
                    leftIcon={<Building2 className="h-4 w-4" />}
                    error={errors.companyName?.message}
                    required
                    autoFocus={companyNameFirst}
                    {...register('companyName')}
                  />
                )}

                <div className="grid grid-cols-2 gap-3">
                  <Input
                    label="First Name"
                    placeholder="First name"
                    leftIcon={<User className="h-4 w-4" />}
                    error={errors.firstName?.message}
                    required
                    autoFocus={!companyNameFirst}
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
                  error={errors.email?.message}
                  required
                  readOnly={inviteOpen}
                  helperText={inviteOpen ? 'The invitation was sent to this address.' : undefined}
                  {...register('email')}
                />

                <PhoneInput
                  label="Phone Number"
                  placeholder="9876xxxxxx"
                  error={errors.mobileNumber?.message}
                  helperText="Optional, for OTP verification"
                  value={mobileNumber}
                  onValueChange={(val) => setValue('mobileNumber', val)}
                />

                <Button
                  type="submit"
                  fullWidth
                  isLoading={checkingCompany}
                  tooltip="Continue to password step"
                >
                  Continue
                </Button>
              </motion.div>
            )}

            {step === 'company' && identity && (
              <motion.div
                key="company"
                variants={slideVariants}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: 0.2 }}
                className="space-y-4"
              >
                <Tooltip content="Go back and change your details">
                  <button
                    type="button"
                    onClick={() => setStep('info')}
                    className="mb-2 flex items-center gap-1 text-sm text-[var(--text-muted)] hover:text-[var(--text)]"
                  >
                    <ArrowLeft className="h-4 w-4" /> Back
                  </button>
                </Tooltip>

                <div>
                  <h2 className="text-base font-semibold text-[var(--text)]">
                    {identity.decision === 'BLOCK'
                      ? 'Your company is already on Hire Adda'
                      : 'Is your company already here?'}
                  </h2>
                  <p className="mt-1 text-sm text-[var(--text-secondary)]">
                    {identity.message ??
                      'We found companies like yours on Hire Adda. Pick what fits, so your company ends up with one profile.'}
                  </p>
                </div>

                <CompanyMatchList
                  matches={identity.matches}
                  onJoin={(m) => setJoinTarget((cur) => (cur?.id === m.id ? null : m))}
                  joinSelectedId={joinTarget?.id ?? null}
                  showClaim
                  linkedIds={linkUnclaimedIds}
                  onToggleLink={(id) =>
                    setLinkUnclaimedIds((ids) =>
                      ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id],
                    )
                  }
                />

                {joinTarget ? (
                  <div className="space-y-3 rounded-lg border border-[var(--border)] p-3">
                    <p className="text-sm text-[var(--text-secondary)]">
                      We&apos;ll create your account without a company and ask{' '}
                      <span className="font-medium text-[var(--text)]">
                        {joinTarget.companyName}
                      </span>{' '}
                      to add you to its team once you confirm your email.
                    </p>
                    <Input
                      label="Your job title there (optional)"
                      placeholder="e.g. HR Manager"
                      value={joinTitle}
                      maxLength={80}
                      onChange={(e) => setJoinTitle(e.target.value)}
                    />
                    <Textarea
                      label="Message to the company (optional)"
                      placeholder="e.g. I'm the new HR lead for the Pune office"
                      value={joinMessage}
                      maxLength={500}
                      showCount
                      rows={2}
                      onChange={(e) => setJoinMessage(e.target.value)}
                    />
                    <Button type="button" fullWidth onClick={continueAsJoin}>
                      Continue and ask to join
                    </Button>
                  </div>
                ) : identity.decision === 'BLOCK' ? (
                  <p className="text-sm text-[var(--text-secondary)]">
                    One business has one company profile on Hire Adda. Ask to join the team above,
                    or go back and check your details. If you think someone is using your
                    company&apos;s details, write to{' '}
                    <a href="mailto:support@hireadda.in" className="text-primary hover:underline">
                      support@hireadda.in
                    </a>
                    .
                  </p>
                ) : linkedAll ||
                  (linkUnclaimedIds.length > 0 && identity.decision !== 'CONFIRM') ? (
                  <div className="space-y-3 rounded-lg border border-[var(--border)] p-3">
                    <p className="text-sm text-[var(--text-secondary)]">
                      We&apos;ll create your company and our team links the page to it.
                      {linkedAll && (
                        <>
                          {' '}
                          Until then, or until you verify your company (GST certificate or the
                          owner&apos;s ID), its jobs don&apos;t go live. Claiming the page instead
                          makes it yours and verified in one go.
                        </>
                      )}
                    </p>
                    <Button type="button" fullWidth onClick={continueAsNewCompany}>
                      Register {companyName || 'my company'} and link the page
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-3 rounded-lg border border-[var(--border)] p-3">
                    <p className="text-sm font-medium text-[var(--text)]">
                      None of these is my company
                    </p>
                    {unclaimedHold && (
                      <p className="text-sm text-[var(--text-secondary)]">
                        If that page is your company, claim it instead: once we approve the claim
                        it&apos;s yours, verified, with its job listings.
                      </p>
                    )}
                    {identity.decision === 'CONFIRM' && (
                      <label className="flex items-start gap-2 text-sm text-[var(--text-secondary)]">
                        <input
                          type="checkbox"
                          className="accent-primary mt-0.5 h-4 w-4"
                          checked={differentBusiness}
                          onChange={(e) => setDifferentBusiness(e.target.checked)}
                        />
                        <span>
                          My company is a different business. I understand Hire Adda checks it
                          before its jobs go live, and that verifying it (GST certificate or the
                          owner&apos;s ID) is the fastest way through.
                        </span>
                      </label>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      fullWidth
                      disabled={identity.decision === 'CONFIRM' && !confirmCovered}
                      onClick={continueAsNewCompany}
                    >
                      Register {companyName || 'my company'} as a new company
                    </Button>
                  </div>
                )}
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
                className="space-y-4"
              >
                <Tooltip content="Go back to personal information">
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
                  autoFocus
                  {...register('password')}
                />
                <PasswordStrength password={password || ''} />

                <Input
                  label="Confirm Password"
                  type={showConfirm ? 'text' : 'password'}
                  placeholder="Confirm your password"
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

                <Turnstile onSuccess={setTurnstileToken} onExpire={() => setTurnstileToken('')} />

                <Button
                  type="submit"
                  fullWidth
                  isLoading={isLoading}
                  tooltip="Create your new account"
                >
                  Create Account
                </Button>
              </motion.div>
            )}

            {step === 'verify' && (
              <motion.div
                key="verify"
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
                  <h3 className="text-lg font-semibold text-[var(--text)]">Verify Your Email</h3>
                  <p className="mt-2 text-sm text-[var(--text-secondary)]">
                    Enter the 6-digit code we sent to{' '}
                    <span className="font-medium text-[var(--text)]" {...PRIVATE}>
                      {email}
                    </span>
                  </p>
                </div>

                <div className="mt-6 space-y-6">
                  <OtpInput
                    value={otp}
                    onChange={setOtp}
                    onComplete={handleOtpVerify}
                    length={otpConfig.LENGTH}
                    autoFocus
                  />

                  <Button
                    type="submit"
                    fullWidth
                    isLoading={isVerifying}
                    disabled={otp.length !== otpConfig.LENGTH}
                    tooltip="Verify your email and continue"
                  >
                    Verify & Continue
                  </Button>

                  <div className="text-center">
                    <p className="text-sm text-[var(--text-muted)]">
                      Didn&apos;t receive the code?{' '}
                      {resendTimer > 0 ? (
                        <span className="text-[var(--text-secondary)]">
                          Resend in {resendTimer}s
                        </span>
                      ) : (
                        <Tooltip content="Resend verification code to your email" inline>
                          <button
                            type="button"
                            onClick={handleResendOtp}
                            disabled={isResending}
                            className="text-primary font-medium hover:underline disabled:opacity-50"
                          >
                            {isResending ? 'Sending...' : 'Resend Code'}
                          </button>
                        </Tooltip>
                      )}
                    </p>
                  </div>
                </div>
              </motion.div>
            )}

            {step === 'success' && (
              <motion.div
                key="success"
                variants={slideVariants}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: 0.2 }}
              >
                <div className="py-4 text-center">
                  <div className="bg-success-light mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full">
                    <CheckCircle className="text-success h-8 w-8" />
                  </div>
                  <h3 className="text-xl font-bold text-[var(--text)]">Registration Successful!</h3>
                  <p className="mt-2 text-sm text-[var(--text-secondary)]">
                    Taking you to your dashboard...
                  </p>
                  <div className="mt-4 flex justify-center">
                    <div className="h-1.5 w-48 overflow-hidden rounded-full bg-[var(--bg-tertiary)]">
                      <motion.div
                        className="bg-primary h-full rounded-full"
                        initial={{ width: '0%' }}
                        animate={{ width: '100%' }}
                        transition={{ duration: 1.5, ease: 'easeInOut' }}
                      />
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </form>

        {step !== 'verify' && step !== 'success' && (
          <>
            <p className="mt-6 text-center text-sm text-[var(--text-muted)]">
              Already have an account?{' '}
              <Tooltip content="Sign in to your existing account" inline>
                <Link
                  href={withRedirect(LOGIN_HREF[role], searchParams.get('redirect'))}
                  className="text-primary hover:text-primary-hover font-medium"
                >
                  Sign In
                </Link>
              </Tooltip>
            </p>

            {/* Switch role — fallback to chooser. */}
            {showCrossLinks && (
              <p className="mt-2 text-center text-xs text-[var(--text-muted)]">
                {role === 'CANDIDATE' ? (
                  <Link
                    href={ROUTES.AUTH.REGISTER}
                    className="hover:text-[var(--text)] hover:underline"
                  >
                    Register as Employer →
                  </Link>
                ) : (
                  <Link
                    href={ROUTES.AUTH.REGISTER}
                    className="hover:text-[var(--text)] hover:underline"
                  >
                    Register as Candidate →
                  </Link>
                )}
              </p>
            )}
          </>
        )}
      </div>

      <LegalModal
        isOpen={legalModal !== null}
        onClose={() => setLegalModal(null)}
        type={legalModal ?? 'terms'}
      />

      {showSupportFooter && (
        <AuthSupportFooter pageContext={FAQ_PAGE_CONTEXT[role]} audience={FAQ_AUDIENCE[role]} />
      )}
    </>
  );
}
