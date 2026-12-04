/**
 * What the dashboard banner and the day-after-sign-up notice ask for
 * (services/contact-reminders.ts): one step at a time, the mobile number
 * first, then WhatsApp, never staff, and never WhatsApp after an opt-out.
 */
jest.mock('../../config/prisma', () => ({ prisma: {} }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../whatsapp-contact.service', () => ({ normalizeWaPhone: (raw: string) => raw }));

import { contactStepsFor } from '../contact-reminders';

const candidate = {
  role: 'CANDIDATE',
  mobileNumber: '+919876543210',
  isMobileVerified: true,
  isWhatsappVerified: true,
};

describe('contactStepsFor', () => {
  it('asks for a number when there is none', () => {
    expect(contactStepsFor({ ...candidate, mobileNumber: null }, false)).toEqual({
      mobile: 'add',
      whatsapp: null,
    });
    // Blank counts as none
    expect(contactStepsFor({ ...candidate, mobileNumber: '   ' }, false).mobile).toBe('add');
  });

  it('asks to verify a number that is not verified, and nothing about WhatsApp yet', () => {
    expect(
      contactStepsFor({ ...candidate, isMobileVerified: false, isWhatsappVerified: false }, false)
    ).toEqual({ mobile: 'verify', whatsapp: null });
  });

  it('asks for WhatsApp once the mobile number is verified', () => {
    expect(contactStepsFor({ ...candidate, isWhatsappVerified: false }, false)).toEqual({
      mobile: null,
      whatsapp: 'verify',
    });
  });

  it('asks nothing about WhatsApp after an opt-out', () => {
    expect(contactStepsFor({ ...candidate, isWhatsappVerified: false }, true)).toEqual({
      mobile: null,
      whatsapp: null,
    });
  });

  it('asks nothing when both are done', () => {
    expect(contactStepsFor(candidate, false)).toEqual({ mobile: null, whatsapp: null });
  });

  it('covers employers too', () => {
    expect(
      contactStepsFor({ ...candidate, role: 'EMPLOYER', mobileNumber: null }, false).mobile
    ).toBe('add');
  });

  it('never asks staff', () => {
    for (const role of ['ADMIN', 'SUPER_ADMIN']) {
      expect(contactStepsFor({ ...candidate, role, mobileNumber: null }, false)).toEqual({
        mobile: null,
        whatsapp: null,
      });
    }
  });
});
