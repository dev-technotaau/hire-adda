'use client';

import type { ReactNode } from 'react';
import { Mail, Smartphone } from 'lucide-react';
import Button from '@/components/ui/Button';
import OtpInput from '@/components/auth/OtpInput';
import Tooltip from '@/components/ui/Tooltip';
import { PRIVATE } from '@/lib/analytics/privacy';

/**
 * Verifying an email or a mobile number with the code sent to it (6 Dec 2026).
 * One look wherever a code is asked for in a form: the sign-up form's email,
 * and the sign-in that waits for the email or the number it signs in with
 * (RoleLoginForm). The mobile number's is the email's, word for word but for
 * what the code went to.
 */

export type CodeChannel = 'email' | 'mobile';

const TEXT: Record<CodeChannel, { title: string; verifyTip: string; resendTip: string }> = {
  email: {
    title: 'Verify Your Email',
    verifyTip: 'Verify your email and continue',
    resendTip: 'Resend verification code to your email',
  },
  mobile: {
    title: 'Verify Your Mobile Number',
    verifyTip: 'Verify your mobile number and continue',
    resendTip: 'Resend verification code to your mobile number',
  },
};

/** "60s" as the countdown always read; a long wait (too many codes sent) in minutes */
export function resendWaitText(seconds: number): string {
  return seconds > 99 ? `${Math.ceil(seconds / 60)} min` : `${seconds}s`;
}

interface CodeVerifyStepProps {
  /** Where the code went */
  channel: CodeChannel;
  /** The email or the number, as shown */
  sentTo: string;
  value: string;
  onChange: (code: string) => void;
  /** The code box passes the whole code as its last digit is typed */
  onComplete: (code: string) => void;
  length: number;
  isVerifying: boolean;
  /** Seconds until another code may be sent */
  resendIn: number;
  isResending: boolean;
  onResend: () => void;
  /** Under the resend line: a way back, where there is one */
  footer?: ReactNode;
}

export default function CodeVerifyStep({
  channel,
  sentTo,
  value,
  onChange,
  onComplete,
  length,
  isVerifying,
  resendIn,
  isResending,
  onResend,
  footer,
}: CodeVerifyStepProps) {
  const text = TEXT[channel];
  const Icon = channel === 'mobile' ? Smartphone : Mail;

  return (
    <>
      <div className="text-center">
        <div className="bg-primary-light mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full">
          <Icon className="text-primary h-7 w-7" />
        </div>
        <h3 className="text-lg font-semibold text-[var(--text)]">{text.title}</h3>
        <p className="mt-2 text-sm text-[var(--text-secondary)]">
          Enter the {length}-digit code we sent to{' '}
          <span className="font-medium text-[var(--text)]" {...PRIVATE}>
            {sentTo}
          </span>
        </p>
      </div>

      <div className="mt-6 space-y-6">
        <OtpInput value={value} onChange={onChange} onComplete={onComplete} length={length} autoFocus />

        <Button
          type="submit"
          fullWidth
          isLoading={isVerifying}
          disabled={value.length !== length}
          tooltip={text.verifyTip}
        >
          Verify & Continue
        </Button>

        <div className="text-center">
          <p className="text-sm text-[var(--text-muted)]">
            Didn&apos;t receive the code?{' '}
            {resendIn > 0 ? (
              <span className="text-[var(--text-secondary)]">
                Resend in {resendWaitText(resendIn)}
              </span>
            ) : (
              <Tooltip content={text.resendTip} inline>
                <button
                  type="button"
                  onClick={onResend}
                  disabled={isResending}
                  className="text-primary font-medium hover:underline disabled:opacity-50"
                >
                  {isResending ? 'Sending...' : 'Resend Code'}
                </button>
              </Tooltip>
            )}
          </p>
          {footer}
        </div>
      </div>
    </>
  );
}
