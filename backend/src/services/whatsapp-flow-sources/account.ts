import { prisma } from '../../config/prisma';

/**
 * The Hire Adda account behind a WhatsApp contact, but only when that account has
 * PROVEN it owns this number.
 *
 * A contact is linked to a user by number alone (whatsapp-contact.service
 * resolveLinkableUserId), and nobody has to verify a number to type it into a
 * profile. Showing applications on that link would hand one person's job hunt to
 * whoever owns the number they mistyped. So the WhatsApp number has to match and
 * be verified; when the account has no separate WhatsApp number, its verified
 * mobile number stands in, the way the platform's own WhatsApp messages treat it.
 */
export interface VerifiedAccount {
  id: string;
  role: string;
  firstName: string | null;
  lastName: string | null;
  email: string;
  candidateProfileId: string | null;
}

const digits = (value: string | null | undefined) => (value ?? '').replace(/\D/g, '');

export async function verifiedAccountFor(contactId: string): Promise<VerifiedAccount | null> {
  const contact = await prisma.waContact.findUnique({
    where: { id: contactId },
    select: { phone: true, userId: true },
  });
  if (!contact?.userId) return null;
  const user = await prisma.user.findUnique({
    where: { id: contact.userId },
    select: {
      id: true,
      role: true,
      isActive: true,
      firstName: true,
      lastName: true,
      email: true,
      whatsappNumber: true,
      isWhatsappVerified: true,
      mobileNumber: true,
      isMobileVerified: true,
      candidateProfile: { select: { id: true } },
    },
  });
  if (!user || !user.isActive) return null;
  const phone = digits(contact.phone);
  if (!phone) return null;
  const viaWhatsapp =
    !!user.whatsappNumber && user.isWhatsappVerified && digits(user.whatsappNumber) === phone;
  const viaMobile =
    !user.whatsappNumber &&
    !!user.mobileNumber &&
    user.isMobileVerified &&
    digits(user.mobileNumber) === phone;
  if (!viaWhatsapp && !viaMobile) return null;
  return {
    id: user.id,
    role: user.role,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    candidateProfileId: user.candidateProfile?.id ?? null,
  };
}
