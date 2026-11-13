/**
 * A guest's details for applying to an external job (9 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Before a guest goes on to apply on the employer's site, they give their
 * name, email and (if they like) mobile number and location in a modal on the
 * job (ExternalApplyLeadModal). The details travel to /go/job/{id} in a cookie
 * that lives ten minutes and only that path sees: never in the URL. The /go
 * route passes them to the backend, which keeps them with the click
 * (backend ingest/apply-leads.ts) and the cookie is cleared once the guest is
 * sent on. A signed-in candidate is never asked: the backend reads theirs from
 * their account.
 *
 * The browser remembers the last details (localStorage), so the next apply
 * only needs a click to confirm.
 */

import { z } from 'zod';
import { phoneSchema } from '@/utils/validation';

export interface ApplyLeadDetails {
  name: string;
  email: string;
  location: string;
  /**
   * Optional (13 Nov 2026), from the sitewide PhoneInput: its country code and
   * number together ("+919876543210"), or '' when left empty
   */
  mobile: string;
}

/** The rule every optional phone field uses (the sign-up's mobile number: validators/auth.ts) */
const optionalPhone = phoneSchema.optional().or(z.literal(''));

/** The cookie /go/job/{id} reads (app/go/job/[id]/route.ts). */
export const APPLY_LEAD_COOKIE = 'ha_apply_lead';
const COOKIE_MAX_AGE_SECONDS = 600;
const REMEMBER_KEY = 'ha:apply-details';

export const APPLY_LEAD_LIMITS = { name: 100, email: 200, location: 120 } as const;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** What is wrong with the details, field by field (nothing when they are fine). */
export function applyLeadErrors(
  d: ApplyLeadDetails,
): Partial<Record<keyof ApplyLeadDetails, string>> {
  const errors: Partial<Record<keyof ApplyLeadDetails, string>> = {};
  const name = d.name.trim();
  if (name.length < 2) errors.name = 'Enter your name';
  else if (name.length > APPLY_LEAD_LIMITS.name) errors.name = 'That name is too long';
  const email = d.email.trim();
  if (!email) errors.email = 'Enter your email';
  else if (!EMAIL.test(email) || email.length > APPLY_LEAD_LIMITS.email) {
    errors.email = 'Enter a valid email';
  }
  if (d.location.trim().length > APPLY_LEAD_LIMITS.location) {
    errors.location = 'Keep the location shorter';
  }
  const mobile = optionalPhone.safeParse(d.mobile.trim());
  if (!mobile.success) {
    errors.mobile = mobile.error.issues[0]?.message ?? 'Please enter a valid phone number';
  }
  return errors;
}

/** UTF-8 text as base64url (names can be in any script). */
function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Hand the details to the next /go/job request (a cookie only that path sees). */
export function setApplyLeadCookie(d: ApplyLeadDetails): void {
  const value = toBase64Url(
    JSON.stringify({
      name: d.name.trim(),
      email: d.email.trim().toLowerCase(),
      location: d.location.trim() || null,
      mobile: d.mobile.trim() || null,
    }),
  );
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${APPLY_LEAD_COOKIE}=${value}; Path=/go; Max-Age=${COOKIE_MAX_AGE_SECONDS}; SameSite=Lax${secure}`;
}

/** The details given last time on this browser, to fill the form with. */
export function rememberedApplyLead(): ApplyLeadDetails {
  try {
    const raw = window.localStorage.getItem(REMEMBER_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<ApplyLeadDetails>;
      return {
        name: typeof saved.name === 'string' ? saved.name : '',
        email: typeof saved.email === 'string' ? saved.email : '',
        location: typeof saved.location === 'string' ? saved.location : '',
        mobile: typeof saved.mobile === 'string' ? saved.mobile : '',
      };
    }
  } catch {
    // Private mode or blocked storage: start empty
  }
  return { name: '', email: '', location: '', mobile: '' };
}

/** Remember the details for the next apply on this browser. */
export function rememberApplyLead(d: ApplyLeadDetails): void {
  try {
    window.localStorage.setItem(
      REMEMBER_KEY,
      JSON.stringify({
        name: d.name.trim(),
        email: d.email.trim(),
        location: d.location.trim(),
        mobile: d.mobile.trim(),
      }),
    );
  } catch {
    // Not kept: the form starts empty next time
  }
}
