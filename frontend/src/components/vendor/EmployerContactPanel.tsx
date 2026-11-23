'use client';

import { Mail, Phone, UserRound } from 'lucide-react';
import BrandIcon from '@/components/common/BrandIcon';
import type { VendorJobContact } from '@/services/vendor.service';

/**
 * An employer's contact once a vendor company has connected with it (Vendor
 * Connect): the person, email, phone and a WhatsApp link. Shared by the
 * employer marketplace and the job board (22 Nov 2026; it was the job board's
 * own before).
 */
export default function EmployerContactPanel({
  contact,
  companyName,
}: {
  contact: VendorJobContact;
  companyName: string;
}) {
  const hasAny =
    contact.contactEmail ||
    contact.contactPhone ||
    contact.contactPersonName ||
    contact.contactPersonDesignation;
  if (!hasAny) {
    return (
      <p className="text-xs text-[var(--text-muted)]">
        {companyName} hasn&apos;t added contact details yet — reach them via their company page.
      </p>
    );
  }
  return (
    <div className="space-y-1.5">
      {contact.contactPersonName && (
        <p className="flex items-center gap-2 text-sm text-[var(--text)]">
          <UserRound className="h-3.5 w-3.5 flex-none text-[var(--text-muted)]" />
          <span className="font-medium">{contact.contactPersonName}</span>
          {contact.contactPersonDesignation && (
            <span className="text-xs text-[var(--text-muted)]">
              · {contact.contactPersonDesignation}
            </span>
          )}
        </p>
      )}
      {contact.contactEmail && (
        <p className="flex items-center gap-2 text-sm">
          <Mail className="h-3.5 w-3.5 flex-none text-[var(--text-muted)]" />
          <a
            href={`mailto:${contact.contactEmail}`}
            className="text-primary break-all hover:underline"
          >
            {contact.contactEmail}
          </a>
        </p>
      )}
      {contact.contactPhone && (
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <Phone className="h-3.5 w-3.5 flex-none text-[var(--text-muted)]" />
          <a href={`tel:${contact.contactPhone}`} className="text-primary hover:underline">
            {contact.contactPhone}
          </a>
          <a
            href={`https://wa.me/${contact.contactPhone.replace(/\D/g, '')}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs text-emerald-700 hover:underline"
          >
            <BrandIcon name="whatsapp" className="h-3.5 w-3.5" /> WhatsApp
          </a>
        </p>
      )}
    </div>
  );
}
