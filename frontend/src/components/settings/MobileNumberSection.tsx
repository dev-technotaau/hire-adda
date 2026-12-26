'use client';

import { useEffect, useState } from 'react';
import { CheckCircle, Phone } from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import PhoneInput from '@/components/ui/PhoneInput';
import Tooltip from '@/components/ui/Tooltip';
import OtpInput from '@/components/auth/OtpInput';
import ReauthFields, { useReauthProof } from '@/components/auth/ReauthFields';
import { showToast } from '@/components/ui/Toast';
import { useAuth } from '@/hooks/use-auth';
import { useOtpConfig } from '@/hooks/use-otp-config';
import { useScrollIntoViewIfTargeted } from '@/hooks/use-scroll-into-view-if-targeted';
import { authService } from '@/services/auth.service';
import { CONTACT_SECTION_IDS } from '@/lib/contact-verification';
import type { ApiError } from '@/types/api';

/**
 * Settings → Account → Phone Number, for candidates and employers (one
 * component since 2 Dec 2026; the two pages had copies).
 *
 * - A number that isn't verified: a code is texted to it, then entered here.
 * - No number yet, or a new one: the number, then proof it's the owner (the
 *   password, a two-factor code, or a code emailed to an account with
 *   neither), then the code texted to the new number. A verified number can
 *   reset the password by text, so adding one takes the same proof as
 *   changing it. Before, "Add & Verify" sent its code to an account looked up
 *   by the number just typed, which had none: nothing was ever sent, while
 *   the page said it had been. And an account without a password could never
 *   add or change its number.
 *
 * The dashboard banner and the day-after-sign-up notice link here
 * (`#mobile-number`).
 */
export default function MobileNumberSection() {
  const { user } = useAuth();
  const otpConfig = useOtpConfig();
  const [step, setStep] = useState<'idle' | 'change' | 'otp'>('idle');
  const [mode, setMode] = useState<'verify' | 'change'>('verify');
  const [mobileNumber, setMobileNumber] = useState('');
  const [otp, setOtp] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [resendTimer, setResendTimer] = useState(0);
  const [isResending, setIsResending] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const reauth = useReauthProof({
    enabled: step === 'change',
    sendEmailCode: () => authService.sendChangeMobileEmailCode(),
    onAction: () => setErrors((prev) => ({ ...prev, proof: '' })),
  });

  useScrollIntoViewIfTargeted(CONTACT_SECTION_IDS.mobile);

  useEffect(() => {
    if (resendTimer <= 0) return;
    const interval = setInterval(() => setResendTimer((p) => p - 1), 1000);
    return () => clearInterval(interval);
  }, [resendTimer]);

  const hasMobile = Boolean(user?.mobileNumber);
  const isVerified = user?.isMobileVerified;

  // Verify the number already on the account (it was added at sign-up)
  const handleSendOtp = async () => {
    const number = user?.mobileNumber;
    if (!number) return;
    setIsLoading(true);
    try {
      await authService.resendMobileOtp({ mobileNumber: number });
      showToast.success('OTP sent to your mobile number');
      setMode('verify');
      setStep('otp');
      setResendTimer(otpConfig.RESEND_COOLDOWN);
    } catch (err) {
      const error = err as ApiError;
      showToast.error(error.message || 'Failed to send OTP');
    } finally {
      setIsLoading(false);
    }
  };

  const openChange = () => {
    setStep('change');
    setMobileNumber('');
    setErrors({});
    reauth.reset();
  };

  // Add a first number, or change it: proof it's the owner, then a code to the new number
  const handleInitiateChange = async (e: React.FormEvent) => {
    e.preventDefault();
    const newErrors: Record<string, string> = {};
    if (!mobileNumber) {
      newErrors.mobileNumber = hasMobile
        ? 'New mobile number is required'
        : 'Mobile number is required';
    } else if (mobileNumber === user?.mobileNumber) {
      newErrors.mobileNumber = 'New number must be different from current number';
    }
    if (!reauth.proof) newErrors.proof = `To confirm it's you, ${reauth.prompt}.`;
    setErrors(newErrors);
    if (Object.values(newErrors).some(Boolean) || !reauth.proof) return;

    setIsLoading(true);
    try {
      await authService.initiateChangeMobile({ newMobileNumber: mobileNumber, ...reauth.proof });
      showToast.success(
        hasMobile
          ? 'Verification code sent to your new number'
          : 'Verification code sent to your number',
      );
      setMode('change');
      setStep('otp');
      setResendTimer(otpConfig.RESEND_COOLDOWN);
      setErrors({});
      reauth.reset();
    } catch (err) {
      const error = err as ApiError;
      showToast.error(
        error.message ||
          (hasMobile ? 'Failed to initiate mobile change' : 'Failed to add the number'),
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleResend = async () => {
    setIsResending(true);
    try {
      if (mode === 'change') {
        await authService.resendChangeMobileOtp();
      } else {
        const number = user?.mobileNumber;
        if (!number) return;
        await authService.resendMobileOtp({ mobileNumber: number });
      }
      showToast.success('New OTP sent!');
      setResendTimer(otpConfig.RESEND_COOLDOWN);
      setOtp('');
    } catch (err) {
      const error = err as ApiError;
      showToast.error(error.message || 'Failed to resend OTP');
    } finally {
      setIsResending(false);
    }
  };

  const handleVerify = async () => {
    if (otp.length !== otpConfig.LENGTH) return;
    setIsLoading(true);
    try {
      if (mode === 'change') {
        await authService.confirmChangeMobile({ otp });
        showToast.success(
          hasMobile ? 'Mobile number changed successfully!' : 'Mobile number added and verified!',
        );
      } else {
        await authService.verifyMobile({ mobileNumber: user?.mobileNumber || '', otp });
        showToast.success('Mobile number verified successfully!');
      }
      setStep('idle');
      setOtp('');
      setMobileNumber('');
      window.location.reload();
    } catch (err) {
      const error = err as ApiError;
      showToast.error(error.message || 'Invalid or expired OTP');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCancel = () => {
    setStep('idle');
    setOtp('');
    setMobileNumber('');
    setErrors({});
    reauth.reset();
  };

  const proofError = errors.proof || reauth.sendError;

  return (
    <Card variant="bordered" id={CONTACT_SECTION_IDS.mobile} className="scroll-mt-24">
      <div className="mb-6 flex items-center gap-3">
        <div className="bg-primary-light flex h-10 w-10 items-center justify-center rounded-lg">
          <Phone className="text-primary h-5 w-5" />
        </div>
        <div>
          <h2 className="text-lg font-semibold text-[var(--text)]">Phone Number</h2>
          <p className="text-sm text-[var(--text-secondary)]">
            Verify your phone number for SMS notifications and account recovery
          </p>
        </div>
      </div>

      {hasMobile && step !== 'change' && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg bg-[var(--bg-secondary)] px-4 py-3">
          <div className="flex-1">
            <p className="text-sm text-[var(--text-muted)]">Current number</p>
            <p className="text-sm font-medium text-[var(--text)]">{user?.mobileNumber}</p>
          </div>
          {isVerified ? (
            <span className="text-success inline-flex items-center gap-1 rounded-full bg-[var(--success)]/10 px-3 py-1 text-xs font-medium">
              <CheckCircle className="h-3.5 w-3.5" /> Verified
            </span>
          ) : (
            <span className="text-warning inline-flex items-center gap-1 rounded-full bg-[var(--warning)]/10 px-3 py-1 text-xs font-medium">
              Not verified
            </span>
          )}
        </div>
      )}

      {step === 'idle' && (
        <div className="max-w-md space-y-4">
          {!hasMobile && (
            <p className="text-sm text-[var(--text-secondary)]">
              There&apos;s no mobile number on your account yet.
            </p>
          )}
          <div className="flex flex-wrap gap-3 pt-1">
            {hasMobile && !isVerified && (
              <Button
                isLoading={isLoading}
                onClick={handleSendOtp}
                tooltip="Send a verification code to your phone"
              >
                Verify Phone Number
              </Button>
            )}
            {hasMobile ? (
              <Button
                variant={isVerified ? 'primary' : 'outline'}
                onClick={openChange}
                tooltip="Change your phone number"
              >
                Change Number
              </Button>
            ) : (
              <Button onClick={openChange} tooltip="Add and verify a phone number">
                Add Mobile Number
              </Button>
            )}
          </div>
        </div>
      )}

      {step === 'change' && (
        <form onSubmit={handleInitiateChange} className="max-w-md space-y-4">
          <PhoneInput
            label={hasMobile ? 'New Mobile Number' : 'Mobile Number'}
            placeholder="9876xxxxxx"
            value={mobileNumber}
            onValueChange={setMobileNumber}
            error={errors.mobileNumber}
            required
          />
          <div className="space-y-3">
            <p className="text-sm text-[var(--text-secondary)]">
              To confirm it&apos;s you, {reauth.prompt}.
            </p>
            <ReauthFields reauth={reauth} autoFocus={false} />
            {proofError && <p className="text-error text-sm">{proofError}</p>}
          </div>
          {hasMobile && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
              <p className="text-sm text-amber-800">
                {user?.whatsappNumber
                  ? "Your separate WhatsApp number won't be affected by this change."
                  : 'WhatsApp verification will be reset when you change your mobile number.'}
              </p>
            </div>
          )}
          <div className="flex flex-wrap gap-3 pt-2">
            <Button
              type="submit"
              isLoading={isLoading}
              tooltip={hasMobile ? 'Submit new phone number' : 'Text a code to this number'}
            >
              {hasMobile ? 'Change Number' : 'Send Code'}
            </Button>
            <Button
              variant="outline"
              onClick={handleCancel}
              tooltip={hasMobile ? 'Cancel phone number change' : 'Cancel adding a number'}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}

      {step === 'otp' && (
        <div className="max-w-md space-y-4">
          <div className="rounded-lg bg-[var(--bg-secondary)] px-4 py-3">
            <p className="text-sm text-[var(--text-secondary)]">
              Enter the verification code sent to{' '}
              {mode === 'change' ? (
                <span className="font-medium text-[var(--text)]">{mobileNumber}</span>
              ) : (
                'your phone'
              )}
              .
            </p>
          </div>
          <OtpInput
            value={otp}
            onChange={setOtp}
            length={otpConfig.LENGTH}
            onComplete={handleVerify}
          />
          <div className="text-center">
            <p className="text-sm text-[var(--text-muted)]">
              Didn&apos;t receive the code?{' '}
              {resendTimer > 0 ? (
                <span className="text-[var(--text-secondary)]">Resend in {resendTimer}s</span>
              ) : (
                <Tooltip inline content="Resend verification code to your phone">
                  <button
                    type="button"
                    onClick={handleResend}
                    disabled={isResending}
                    className="text-primary cursor-pointer font-medium hover:underline disabled:opacity-50"
                  >
                    {isResending ? 'Sending...' : 'Resend Code'}
                  </button>
                </Tooltip>
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-3 pt-1">
            <Button
              isLoading={isLoading}
              onClick={handleVerify}
              disabled={otp.length !== otpConfig.LENGTH}
              tooltip="Verify phone number with OTP"
            >
              Verify
            </Button>
            <Button variant="outline" onClick={handleCancel} tooltip="Cancel phone verification">
              Cancel
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
