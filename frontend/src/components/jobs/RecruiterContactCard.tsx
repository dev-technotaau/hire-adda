import { Lock, Mail, Phone, UserRound } from 'lucide-react';
import { SiWhatsapp } from 'react-icons/si';
import Card from '@/components/ui/Card';
import PremiumContactCta from '@/components/jobs/PremiumContactCta';
import { FEATURE_KEYS } from '@/types/entitlement';
import type { RecruiterContact } from '@/types/job';
import { PRIVATE } from '@/lib/analytics/privacy';

interface RecruiterContactCardProps {
  contact: RecruiterContact;
  jobTitle?: string;
}

/**
 * The recruiter's contact inside a candidate's own application, present once
 * the employer has shortlisted them or moved them further. It is shown only
 * here, never in a notification, email or WhatsApp message.
 */
export default function RecruiterContactCard({ contact, jobTitle }: RecruiterContactCardProps) {
  const telHref = contact.phone ? `tel:${contact.phoneE164 ?? contact.phone}` : null;
  const waText = jobTitle
    ? `Hi, I'm following up on my application for "${jobTitle}" on Hire Adda.`
    : "Hi, I'm following up on my application on Hire Adda.";
  const waHref = contact.whatsappNumber
    ? `https://wa.me/${contact.whatsappNumber}?text=${encodeURIComponent(waText)}`
    : null;

  return (
    <Card>
      {/* A recruiter's name, email and number: a placeholder in recordings */}
      <div className="p-6" {...PRIVATE}>
        <h3 className="mb-1 text-sm font-semibold text-[var(--text)]">Recruiter contact</h3>
        <p className="mb-4 text-xs text-[var(--text-muted)]">
          You&apos;ve been moved forward, so you can reach the recruiter directly.
        </p>

        {contact.name && (
          <div className="mb-4 flex items-center gap-3">
            <div className="bg-primary-light text-primary flex h-10 w-10 shrink-0 items-center justify-center rounded-full">
              <UserRound className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="truncate font-medium text-[var(--text)]">{contact.name}</p>
              {contact.designation && (
                <p className="truncate text-sm text-[var(--text-muted)]">{contact.designation}</p>
              )}
            </div>
          </div>
        )}

        <div className="space-y-2 text-sm">
          {contact.email && (
            <a
              data-track-target="hr"
              href={`mailto:${contact.email}`}
              className="hover:text-primary flex items-center gap-2 break-all text-[var(--text-secondary)]"
            >
              <Mail className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
              {contact.email}
            </a>
          )}
          {contact.phone && telHref && (
            <a
              data-track-target="hr"
              href={telHref}
              className="hover:text-primary flex items-center gap-2 text-[var(--text-secondary)]"
            >
              <Phone className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
              {contact.phone}
            </a>
          )}
          {waHref && (
            <a
              data-track-target="hr"
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-primary flex items-center gap-2 text-[var(--text-secondary)]"
            >
              <SiWhatsapp className="h-4 w-4 shrink-0 text-[#25D366]" />
              Message on WhatsApp
            </a>
          )}
        </div>
      </div>
    </Card>
  );
}

/**
 * The same place for a candidate on the free plan: the contact is there, but it
 * comes with Candidate Premium. The API sends none of its details here.
 */
export function RecruiterContactLockedCard() {
  return (
    <Card>
      {/* A recruiter's name, email and number: a placeholder in recordings */}
      <div className="p-6" {...PRIVATE}>
        <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
          <Lock className="h-4 w-4 text-[var(--text-muted)]" />
          Recruiter contact
        </h3>
        <p className="mb-4 text-xs text-[var(--text-muted)]">
          You&apos;ve been moved forward. The recruiter&apos;s name, designation, email and phone
          are ready for you, so you can reach them directly.
        </p>
        <PremiumContactCta feature={FEATURE_KEYS.RECRUITER_CONTACT} fullWidth />
      </div>
    </Card>
  );
}
