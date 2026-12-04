'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Skeleton from '@/components/ui/Skeleton';
import OtpInput from '@/components/auth/OtpInput';
import { showToast } from '@/components/ui/Toast';
import { sessionService } from '@/services/session.service';
import { useOtpConfig } from '@/hooks/use-otp-config';
import { QUERY_KEYS } from '@/constants/config';
import type { ApiError } from '@/types/api';
import type { ReauthMethod, ReauthProof } from '@/types/auth';

/**
 * Proof it's the account owner before a sensitive change (backend
 * services/reauth.service.ts): the password, a two-factor or backup code, or,
 * for an account with neither (signed up with Google), a code emailed to its
 * address. Revoking the other sessions and adding or changing the mobile
 * number both take it.
 *
 * `useReauthProof` keeps the state, `ReauthFields` draws the inputs, and the
 * caller sends `proof` with its request.
 */
export function useReauthProof({
  enabled,
  sendEmailCode,
  onAction,
}: {
  /** Load the account's methods only once the step is on screen */
  enabled: boolean;
  /** Emails the code for this purpose (each purpose has its own email and code) */
  sendEmailCode: () => Promise<unknown>;
  /** Switching method or asking for a code: the caller clears its own error */
  onAction?: () => void;
}) {
  const { LENGTH: emailCodeLength } = useOtpConfig();
  const {
    data,
    isLoading: loadingMethods,
    isError: methodsFailed,
    refetch,
  } = useQuery({
    queryKey: QUERY_KEYS.SESSIONS.REAUTH,
    queryFn: () => sessionService.getReauthMethods(),
    enabled,
    staleTime: 0,
  });
  const methods: ReauthMethod[] = data?.data?.methods ?? [];

  const [chosen, setChosen] = useState<ReauthMethod | null>(null);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [useBackupCode, setUseBackupCode] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const method = chosen && methods.includes(chosen) ? chosen : (methods[0] ?? null);

  const proof: ReauthProof | null =
    method === 'password' && password
      ? { password }
      : method === 'mfa' && code.length >= (useBackupCode ? 8 : 6)
        ? { mfaCode: code }
        : method === 'email' && code.length === emailCodeLength
          ? { emailCode: code }
          : null;

  const reset = () => {
    setChosen(null);
    setPassword('');
    setCode('');
    setUseBackupCode(false);
    setCodeSent(false);
    setSendError(null);
  };

  const switchTo = (next: ReauthMethod) => {
    setChosen(next);
    setPassword('');
    setCode('');
    setUseBackupCode(false);
    setSendError(null);
    onAction?.();
  };

  const toggleBackupCode = () => {
    setUseBackupCode((was) => !was);
    setCode('');
  };

  const sendCode = async () => {
    setSending(true);
    setSendError(null);
    onAction?.();
    try {
      await sendEmailCode();
      setCodeSent(true);
      setCode('');
      showToast.success('We emailed you a code.');
    } catch (err) {
      setSendError((err as ApiError).message || 'Could not send the code.');
    } finally {
      setSending(false);
    }
  };

  /** "To confirm it's you, <prompt>." */
  const prompt =
    method === 'password'
      ? 'enter your password'
      : method === 'mfa'
        ? useBackupCode
          ? 'enter one of your backup codes'
          : 'enter the 6-digit code from your authenticator app'
        : 'enter the code we email you';

  return {
    methods,
    loadingMethods,
    methodsFailed,
    retryMethods: () => void refetch(),
    method,
    password,
    setPassword,
    code,
    setCode,
    useBackupCode,
    toggleBackupCode,
    codeSent,
    sending,
    sendError,
    emailCodeLength,
    proof,
    prompt,
    reset,
    switchTo,
    sendCode,
  };
}

export type ReauthProofState = ReturnType<typeof useReauthProof>;

/** The inputs for the account's way of confirming it's them. */
export default function ReauthFields({
  reauth,
  autoFocus = true,
}: {
  reauth: ReauthProofState;
  /** In a dialog, the input takes focus; in a form with fields before it, it doesn't */
  autoFocus?: boolean;
}) {
  const r = reauth;
  return (
    <>
      {r.methodsFailed ? (
        <p className="text-error text-sm">
          Couldn&apos;t load your sign-in options.{' '}
          <button
            type="button"
            onClick={r.retryMethods}
            className="text-primary hover:text-primary-hover cursor-pointer underline"
          >
            Try again
          </button>
        </p>
      ) : r.loadingMethods || !r.method ? (
        <Skeleton variant="rect" height={44} />
      ) : r.method === 'password' ? (
        <Input
          type="password"
          label="Password"
          value={r.password}
          onChange={(e) => r.setPassword(e.target.value)}
          autoComplete="current-password"
          autoFocus={autoFocus}
        />
      ) : r.method === 'mfa' ? (
        <>
          {r.useBackupCode ? (
            <Input
              label="Backup Code"
              placeholder="XXXX-XXXX"
              value={r.code}
              onChange={(e) => r.setCode(e.target.value)}
              maxLength={9}
              autoFocus={autoFocus}
            />
          ) : (
            <OtpInput value={r.code} onChange={r.setCode} autoFocus={autoFocus} />
          )}
          <button
            type="button"
            onClick={r.toggleBackupCode}
            className="text-primary hover:text-primary-hover w-full cursor-pointer text-center text-sm"
          >
            {r.useBackupCode ? 'Use authenticator code' : 'Use backup code'}
          </button>
        </>
      ) : r.codeSent ? (
        <>
          <OtpInput
            length={r.emailCodeLength}
            value={r.code}
            onChange={r.setCode}
            autoFocus={autoFocus}
          />
          <button
            type="button"
            onClick={() => void r.sendCode()}
            disabled={r.sending}
            className="text-primary hover:text-primary-hover w-full cursor-pointer text-center text-sm disabled:opacity-50"
          >
            Send a new code
          </button>
        </>
      ) : (
        <Button
          variant="outline"
          fullWidth
          onClick={() => void r.sendCode()}
          isLoading={r.sending}
          tooltip="Email a one-time code to your account's address"
        >
          Email me a code
        </Button>
      )}

      {r.methods.length > 1 && r.method && (
        <button
          type="button"
          onClick={() => r.switchTo(r.method === 'password' ? 'mfa' : 'password')}
          className="text-primary hover:text-primary-hover w-full cursor-pointer text-center text-sm"
        >
          {r.method === 'password' ? 'Use a two-factor code instead' : 'Use your password instead'}
        </button>
      )}
    </>
  );
}
