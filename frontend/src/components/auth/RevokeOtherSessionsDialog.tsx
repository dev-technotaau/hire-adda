'use client';

import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import Modal from '@/components/ui/Modal';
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

interface RevokeOtherSessionsDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /** Called once the other sessions are revoked (the dialog has reset itself). */
  onRevoked: () => void;
}

/**
 * "Revoke All Other Sessions", confirmed with the password or a two-factor
 * code (an account with neither gets a code by email): someone who has taken
 * over one session mustn't be able to sign the owner out everywhere else.
 */
export default function RevokeOtherSessionsDialog({
  isOpen,
  onClose,
  onRevoked,
}: RevokeOtherSessionsDialogProps) {
  const { LENGTH: emailCodeLength } = useOtpConfig();
  const {
    data,
    isLoading: loadingMethods,
    isError: methodsFailed,
    refetch: retryMethods,
  } = useQuery({
    queryKey: QUERY_KEYS.SESSIONS.REAUTH,
    queryFn: () => sessionService.getReauthMethods(),
    enabled: isOpen,
    staleTime: 0,
  });
  const methods: ReauthMethod[] = data?.data?.methods ?? [];

  const [chosen, setChosen] = useState<ReauthMethod | null>(null);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [useBackupCode, setUseBackupCode] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const method = chosen && methods.includes(chosen) ? chosen : (methods[0] ?? null);

  const reset = () => {
    setChosen(null);
    setPassword('');
    setCode('');
    setUseBackupCode(false);
    setCodeSent(false);
    setError(null);
  };

  const close = () => {
    if (submitting) return;
    reset();
    onClose();
  };

  const switchTo = (next: ReauthMethod) => {
    setChosen(next);
    setPassword('');
    setCode('');
    setUseBackupCode(false);
    setError(null);
  };

  const proof: ReauthProof | null =
    method === 'password' && password
      ? { password }
      : method === 'mfa' && code.length >= (useBackupCode ? 8 : 6)
        ? { mfaCode: code }
        : method === 'email' && code.length === emailCodeLength
          ? { emailCode: code }
          : null;

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!proof || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await sessionService.revokeAllSessions(proof);
      reset();
      onRevoked();
    } catch (err) {
      setError((err as ApiError).message || 'Could not revoke your other sessions.');
    } finally {
      setSubmitting(false);
    }
  };

  const sendCode = async () => {
    setSending(true);
    setError(null);
    try {
      await sessionService.sendReauthEmailCode();
      setCodeSent(true);
      setCode('');
      showToast.success('We emailed you a code.');
    } catch (err) {
      setError((err as ApiError).message || 'Could not send the code.');
    } finally {
      setSending(false);
    }
  };

  const prompt =
    method === 'password'
      ? 'enter your password'
      : method === 'mfa'
        ? useBackupCode
          ? 'enter one of your backup codes'
          : 'enter the 6-digit code from your authenticator app'
        : 'enter the code we email you';

  return (
    <Modal
      isOpen={isOpen}
      onClose={close}
      title="Revoke All Other Sessions"
      size="sm"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={close} disabled={submitting}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={() => void submit()}
            isLoading={submitting}
            disabled={!proof}
            tooltip="Sign out every other device"
          >
            Revoke All
          </Button>
        </div>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-[var(--text-secondary)]">
          All your other devices will be signed out immediately. To confirm it&apos;s you, {prompt}.
        </p>

        {methodsFailed ? (
          <p className="text-sm text-[var(--error)]">
            Couldn&apos;t load your sign-in options.{' '}
            <button
              type="button"
              onClick={() => void retryMethods()}
              className="text-primary hover:text-primary-hover cursor-pointer underline"
            >
              Try again
            </button>
          </p>
        ) : loadingMethods || !method ? (
          <Skeleton variant="rect" height={44} />
        ) : method === 'password' ? (
          <Input
            type="password"
            label="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            autoFocus
          />
        ) : method === 'mfa' ? (
          <>
            {useBackupCode ? (
              <Input
                label="Backup Code"
                placeholder="XXXX-XXXX"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                maxLength={9}
                autoFocus
              />
            ) : (
              <OtpInput value={code} onChange={setCode} autoFocus />
            )}
            <button
              type="button"
              onClick={() => {
                setUseBackupCode(!useBackupCode);
                setCode('');
              }}
              className="text-primary hover:text-primary-hover w-full cursor-pointer text-center text-sm"
            >
              {useBackupCode ? 'Use authenticator code' : 'Use backup code'}
            </button>
          </>
        ) : codeSent ? (
          <>
            <OtpInput length={emailCodeLength} value={code} onChange={setCode} autoFocus />
            <button
              type="button"
              onClick={() => void sendCode()}
              disabled={sending}
              className="text-primary hover:text-primary-hover w-full cursor-pointer text-center text-sm disabled:opacity-50"
            >
              Send a new code
            </button>
          </>
        ) : (
          <Button
            variant="outline"
            fullWidth
            onClick={() => void sendCode()}
            isLoading={sending}
            tooltip="Email a one-time code to your account's address"
          >
            Email me a code
          </Button>
        )}

        {methods.length > 1 && method && (
          <button
            type="button"
            onClick={() => switchTo(method === 'password' ? 'mfa' : 'password')}
            className="text-primary hover:text-primary-hover w-full cursor-pointer text-center text-sm"
          >
            {method === 'password' ? 'Use a two-factor code instead' : 'Use your password instead'}
          </button>
        )}

        {error && <p className="text-sm text-[var(--error)]">{error}</p>}
      </form>
    </Modal>
  );
}
