import { ROUTES } from '@/constants/routes';
import type { Role } from '@/types/auth';

/**
 * The two Settings sections that verify the mobile number and WhatsApp, which
 * the dashboard banner and the day-after-sign-up notice link to. The backend's
 * notice (services/notification.service.ts notifyContactVerification) writes
 * the same ids into its link: change both together.
 */
export const CONTACT_SECTION_IDS = {
  mobile: 'mobile-number',
  whatsapp: 'whatsapp-number',
} as const;

export type ContactSection = keyof typeof CONTACT_SECTION_IDS;

/** That section of the reader's own Settings (both are on the Account tab). */
export function contactSettingsHref(role: Role | undefined, section: ContactSection): string {
  const base = role === 'EMPLOYER' ? ROUTES.EMPLOYER.SETTINGS : ROUTES.CANDIDATE.SETTINGS;
  return `${base}?tab=account#${CONTACT_SECTION_IDS[section]}`;
}
