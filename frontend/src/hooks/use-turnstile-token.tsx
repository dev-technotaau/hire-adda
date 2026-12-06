'use client';

import { useState, type ReactNode } from 'react';
import Turnstile, { TURNSTILE_ENABLED } from '@/components/auth/Turnstile';

/** What a form says when it's sent before the check has given its token */
export const TURNSTILE_WAIT_TEXT = 'Just a moment: we’re checking you’re not a robot. Then try again.';

/**
 * The Turnstile check of a form that may send more than once (6 Dec 2026).
 *
 * A Turnstile token works once: the API refuses one it has seen. And a widget
 * that has given a token keeps showing it as solved, so a form that kept the
 * token sent the spent one again on its next try (a wrong password, an email
 * already taken, a code asked for again) and was told "Invalid CAPTCHA
 * challenge" for up to 5 minutes. `spend()` hands the token over for one
 * request and makes the widget anew, so the next send has a fresh one.
 *
 * Show `widget` where the check belongs. Until `ready`, don't send: say
 * TURNSTILE_WAIT_TEXT. The sign-in, sign-up, forgotten-password and staff
 * portal forms use it.
 */
export function useTurnstileToken(): {
  /** The check has given its token, or there's no check here (a developer's computer) */
  ready: boolean;
  /** The token for one request, if there is one, and a fresh widget for the next */
  spend: () => string | undefined;
  widget: ReactNode;
} {
  const [token, setToken] = useState('');
  // A new key makes a new widget, which runs the check again
  const [round, setRound] = useState(0);

  const spend = () => {
    setToken('');
    setRound((r) => r + 1);
    return token || undefined;
  };

  return {
    ready: !TURNSTILE_ENABLED || token !== '',
    spend,
    widget: <Turnstile key={round} onSuccess={setToken} onExpire={() => setToken('')} />,
  };
}
