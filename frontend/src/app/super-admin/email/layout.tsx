import type { ReactNode } from 'react';
import EmailAlertListener from '@/components/super-admin/email/EmailAlertListener';

/**
 * Mounts the deliverability-alert toast listener once for the whole email
 * section.
 *
 * The section's pages scroll smoothly like every other page (Lenis, in
 * components/common/SmoothScroll.tsx). Until 17 Nov 2026 this wrapper carried
 * `data-lenis-prevent`, from before Lenis left boxes that scroll on their own
 * (the inbox list, the thread, tables) to the browser (`allowNestedScroll`,
 * 12 Nov 2026), and that switched smooth scrolling off for every email page.
 */
export default function EmailSectionLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <EmailAlertListener />
      {children}
    </>
  );
}
