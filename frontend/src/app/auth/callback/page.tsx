'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/auth.store';
import { authService } from '@/services/auth.service';
import { broadcastLogin } from '@/lib/auth-channel';
import { getQueryClient } from '@/lib/query-client';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import OtpInput from '@/components/auth/OtpInput';
import { showToast } from '@/components/ui/Toast';
import { ROLE_DASHBOARDS, ROUTES } from '@/constants/routes';
import type { ApiError } from '@/types/api';
import type { Role, User } from '@/types/auth';

/** Why the backend refused a sign-in (config/passport.ts, config/oauth-state.ts); anything else reads as a failure. */
const REFUSALS: Record<string, string> = {
  email_not_verified:
    'That provider has not verified your email address. Verify it there, or sign in with your password.',
  account_unavailable: 'This account is suspended or inactive. Please contact support.',
  state_mismatch: 'This sign-in could not be confirmed. Please start again from the sign-in page.',
};

/**
 * OAuth callback page.
 * After social login (Google/LinkedIn), the backend redirects here with
 * tokens in the URL hash fragment (never sent to servers or logged).
 * This page:
 *   1. Reads tokens from the hash
 *   2. Calls /api/auth/migrate to set first-party httpOnly cookies
 *   3. Fetches the user profile via /api/auth/me
 *   4. Redirects to the appropriate dashboard
 *
 * The hash can instead carry `mfa_token`: the account has MFA, so nothing is
 * signed in until the code entered here checks out. Or `error`, when the
 * backend refused the sign-in.
 */
export default function OAuthCallbackPage() {
  const router = useRouter();
  const storeLogin = useAuthStore((s) => s.login);
  const processedRef = useRef(false);
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [useBackupCode, setUseBackupCode] = useState(false);
  const [verifying, setVerifying] = useState(false);

  const signedIn = (user: User) => {
    getQueryClient().clear();
    storeLogin(user);
    broadcastLogin(user);

    showToast.success('Welcome!');
    const role = user.role as Role;
    router.push(ROLE_DASHBOARDS[role] || '/');
  };

  useEffect(() => {
    if (processedRef.current) return;
    processedRef.current = true;

    (async () => {
      try {
        // Read tokens from URL hash fragment
        const hash = window.location.hash.substring(1);
        const params = new URLSearchParams(hash);
        const accessToken = params.get('access_token');
        const refreshToken = params.get('refresh_token');

        // Immediately clear the hash to remove tokens from the URL
        window.history.replaceState(null, '', window.location.pathname);

        const refusal = params.get('error');
        if (refusal) {
          showToast.error(REFUSALS[refusal] ?? 'Authentication failed. Please try again.');
          router.push('/auth/login');
          return;
        }

        const challenge = params.get('mfa_token');
        if (challenge) {
          setMfaToken(challenge);
          return;
        }

        if (!accessToken || !refreshToken) {
          showToast.error('Authentication failed. Please try again.');
          router.push('/auth/login');
          return;
        }

        // Migrate tokens to httpOnly cookies via the BFF endpoint
        await fetch('/api/auth/migrate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ accessToken, refreshToken }),
        });

        // Fetch user profile (now using httpOnly cookies)
        const meRes = await authService.getMe();
        const payload = meRes.data as unknown as Record<string, unknown>;
        const user = (payload?.user as typeof meRes.data) ?? meRes.data;

        signedIn(user);
      } catch {
        showToast.error('Authentication failed. Please try again.');
        router.push('/auth/login');
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router, storeLogin]);

  // `completedCode` comes from the code box's auto-submit: this render's `code`
  // state is still missing the last digit.
  const verify = async (completedCode?: string) => {
    const value = completedCode ?? code;
    // Backup codes are 8-9 characters (XXXX-XXXX), authenticator codes 6
    if (!mfaToken || verifying || value.length < (useBackupCode ? 8 : 6)) return;
    setVerifying(true);
    try {
      const res = await authService.completeMfaChallenge(mfaToken, value);
      signedIn(res.data.user);
    } catch (err) {
      const error = err as ApiError;
      showToast.error(error.message || 'MFA verification failed');
      // Expired, or too many wrong codes: the first step has to be redone.
      if (error.code === 'MFA_SESSION_EXPIRED') {
        router.push('/auth/login');
        return;
      }
      setCode('');
    } finally {
      setVerifying(false);
    }
  };

  if (mfaToken) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-secondary)] px-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void verify();
          }}
          className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-white p-6 shadow-sm sm:p-8"
        >
          <div className="mb-6 text-center">
            <h1 className="text-lg font-semibold text-[var(--text)]">Two-Factor Authentication</h1>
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
              value={code}
              onChange={(e) => setCode(e.target.value)}
              maxLength={9}
              autoFocus
            />
          ) : (
            <OtpInput value={code} onChange={setCode} onComplete={verify} autoFocus />
          )}

          <Button
            type="submit"
            fullWidth
            className="mt-4"
            isLoading={verifying}
            disabled={useBackupCode ? code.length < 8 : code.length !== 6}
          >
            Verify & Sign In
          </Button>

          <div className="mt-3 flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                setUseBackupCode(!useBackupCode);
                setCode('');
              }}
              className="text-primary hover:text-primary-hover text-sm"
            >
              {useBackupCode ? 'Use authenticator code' : 'Use backup code'}
            </button>
            <Link
              href={ROUTES.AUTH.LOGIN}
              className="text-sm text-[var(--text-muted)] hover:text-[var(--text)]"
            >
              Back to login
            </Link>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--bg-secondary)]">
      <div className="text-center">
        <div className="mx-auto mb-4 h-8 w-8 animate-spin rounded-full border-4 border-[var(--border)] border-t-[var(--color-primary)]" />
        <p className="text-sm text-[var(--text-muted)]">Completing sign in...</p>
      </div>
    </div>
  );
}
