'use client';

/**
 * ContactModal — the help desk form in a pop-up, opened from the auth
 * headers and banners, the support strip under auth, pricing and
 * onboarding forms, and the employer support card.
 *
 * The form itself is the shared SupportRequestForm (the /contact page and
 * the help centres use it too): signed-in people get a ticket on their
 * account, guests a guest ticket with its own link; every submission
 * records which page and which pop-up it came from (`pageContext`).
 *
 * `audience` decides the topics on offer. Employer and role-neutral pages
 * also offer the hiring enquiry form, which `mode="hiring"` opens straight
 * away (the employer "Request callback" banner); candidate pages never do.
 * The full /contact page stays one click away.
 */

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Mail, Phone } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import { SUPPORT_EMAIL, resolveEmployerHelpline } from '@/constants/support';
import TollFreeBadge from '@/components/support/TollFreeBadge';
import SupportRequestForm from './SupportRequestForm';
import HiringEnquiryForm from './HiringEnquiryForm';
import type { TicketCategory } from '@/types/ticket';

interface ContactModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Pre-selected category — useful for context-aware triggers. */
  defaultCategory?: TicketCategory;
  /** Page-scoped title override. Default: "Contact Support". */
  title?: string;
  /** When true, surfaces the employer helpline alongside the form. */
  showEmployerHelpline?: boolean;
  /**
   * Who the page is for. Candidate pages get candidate topics and never the
   * hiring enquiry; employer pages get employer topics; "all" (default)
   * is a role-neutral page.
   */
  audience?: 'candidate' | 'employer' | 'all';
  /** The page this opens from (FAQ page context), recorded on the ticket. */
  pageContext?: string;
  /** "callback": phone first; "hiring": open on the hiring enquiry form. */
  mode?: 'contact' | 'callback' | 'hiring';
}

export default function ContactModal({
  isOpen,
  onClose,
  defaultCategory = 'GENERAL',
  title = 'Contact Support',
  showEmployerHelpline = false,
  audience = 'all',
  pageContext,
  mode = 'contact',
}: ContactModalProps) {
  // Dedicated employer helpline only on signed-in employer surfaces; every
  // other caller gets the shared toll-free number.
  const contactPhone = resolveEmployerHelpline(showEmployerHelpline);
  const hiringAllowed = audience !== 'candidate';
  const [view, setView] = useState<'support' | 'hiring'>(
    mode === 'hiring' && hiringAllowed ? 'hiring' : 'support',
  );
  // A fresh form each time it opens
  const [openCount, setOpenCount] = useState(0);

  useEffect(() => {
    if (!isOpen) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setView(mode === 'hiring' && hiringAllowed ? 'hiring' : 'support');
    setOpenCount((n) => n + 1);
  }, [isOpen, mode, hiringAllowed]);

  // Screen capture: hide the pop-up (and its backdrop) for the one frame
  const hideForCapture = useCallback(() => {
    document.body.setAttribute('data-support-capturing', '');
  }, []);
  const showAfterCapture = useCallback(() => {
    document.body.removeAttribute('data-support-capturing');
  }, []);
  useEffect(() => showAfterCapture, [showAfterCapture]);

  const heading =
    view === 'hiring'
      ? mode === 'hiring' && title !== 'Contact Support'
        ? title
        : 'Talk to our hiring team'
      : mode === 'callback'
        ? title === 'Contact Support'
          ? 'Request a callback'
          : title
        : title;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={heading}
      size="lg"
      className="support-capture-hide"
      // Visitor analytics: which window, opened by what (Entry points)
      trackOpen={
        mode === 'hiring' && hiringAllowed
          ? 'hiring_enquiry'
          : mode === 'callback'
            ? 'callback'
            : 'contact'
      }
    >
      {/* Quick-contact strip — same channels as /contact */}
      <div className="-mt-2 mb-4 grid gap-2 sm:grid-cols-2">
        <a
          href={`mailto:${SUPPORT_EMAIL}`}
          className="hover:border-primary/40 flex items-center gap-3 rounded-lg border border-[var(--border)] bg-white px-3 py-2 transition-colors"
        >
          <div className="bg-primary-light flex h-9 w-9 shrink-0 items-center justify-center rounded-lg">
            <Mail className="text-primary h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs text-[var(--text-muted)]">Email</p>
            <p className="text-sm font-medium text-[var(--text)]">{SUPPORT_EMAIL}</p>
          </div>
        </a>
        <a
          href={contactPhone.href}
          className="hover:border-primary/40 flex items-center gap-3 rounded-lg border border-[var(--border)] bg-white px-3 py-2 transition-colors"
        >
          <div className="bg-primary-light flex h-9 w-9 shrink-0 items-center justify-center rounded-lg">
            <Phone className="text-primary h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs text-[var(--text-muted)]">
              {showEmployerHelpline ? 'Employer helpline' : 'Phone'}
            </p>
            <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-[var(--text)]">
              {contactPhone.display}
              {contactPhone.tollFree && <TollFreeBadge size="xs" />}
            </p>
          </div>
        </a>
      </div>

      {view === 'hiring' ? (
        <HiringEnquiryForm
          key={`hiring-${openCount}`}
          surface="hiring-enquiry-modal"
          pageContext={pageContext}
          callbackFocus={mode === 'hiring'}
          onBack={mode === 'hiring' ? undefined : () => setView('support')}
          onClose={onClose}
        />
      ) : (
        <SupportRequestForm
          key={`support-${openCount}`}
          surface="contact-modal"
          pageContext={pageContext}
          audience={audience}
          mode={mode === 'callback' ? 'callback' : 'contact'}
          defaultCategory={defaultCategory}
          allowHiringEnquiry={hiringAllowed}
          onChooseHiringEnquiry={() => setView('hiring')}
          onCaptureStart={hideForCapture}
          onCaptureEnd={showAfterCapture}
          onClose={onClose}
        />
      )}

      <div className="mt-4 border-t border-[var(--border)] pt-3 text-right">
        <Link
          href="/contact"
          onClick={onClose}
          className="text-xs text-[var(--text-muted)] hover:text-[var(--text)]"
        >
          Open full Contact page →
        </Link>
      </div>
    </Modal>
  );
}
