import { useSyncExternalStore } from 'react';

/**
 * The email typed on the sign-in form, handed to the forgot-password and
 * verify-email pages through this tab's sessionStorage instead of the page
 * address: an address is recorded by the analytics and ad tags (and kept in
 * history), an email must never be in one. Those pages still read `?email=`
 * from older links.
 */
const KEY = 'ha_auth_email';

export function handOffAuthEmail(email: string | null | undefined): void {
  try {
    const value = email?.trim();
    if (value) window.sessionStorage.setItem(KEY, value.slice(0, 254));
    else window.sessionStorage.removeItem(KEY);
  } catch {
    // Storage off: the page just starts empty
  }
}

export function readHandedOffEmail(): string {
  try {
    return window.sessionStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
}

const subscribe = () => () => undefined;

/** The handed-over email ('' on the server and when there is none) */
export function useHandedOffEmail(): string {
  return useSyncExternalStore(subscribe, readHandedOffEmail, () => '');
}
