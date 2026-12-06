import { useSyncExternalStore } from 'react';

/**
 * The email typed on the sign-in form, handed to the forgot-password and
 * verify-email pages through this tab's sessionStorage instead of the page
 * address: an address is recorded by the analytics and ad tags (and kept in
 * history), an email must never be in one. Those pages still read `?email=`
 * from older links.
 *
 * Or the mobile number, when the sign-in named the account by number (5 Dec
 * 2026): the same way, never in the address. One or the other is kept, so the
 * next page never gets both.
 */
const KEY = 'ha_auth_email';
const PHONE_KEY = 'ha_auth_phone';

export function handOffAuthEmail(email: string | null | undefined): void {
  try {
    const value = email?.trim();
    window.sessionStorage.removeItem(PHONE_KEY);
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

/** The mobile number (with its country code) instead of the email */
export function handOffAuthPhone(phone: string | null | undefined): void {
  try {
    const value = phone?.trim();
    window.sessionStorage.removeItem(KEY);
    if (value) window.sessionStorage.setItem(PHONE_KEY, value.slice(0, 20));
    else window.sessionStorage.removeItem(PHONE_KEY);
  } catch {
    // Storage off: the page just starts empty
  }
}

export function readHandedOffPhone(): string {
  try {
    return window.sessionStorage.getItem(PHONE_KEY) ?? '';
  } catch {
    return '';
  }
}

const subscribe = () => () => undefined;

/** The handed-over email ('' on the server and when there is none) */
export function useHandedOffEmail(): string {
  return useSyncExternalStore(subscribe, readHandedOffEmail, () => '');
}
