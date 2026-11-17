import type { ReactNode } from 'react';
import WaNotificationsProvider from '@/components/super-admin/whatsapp/WaNotificationsProvider';

/**
 * Mounts WaNotificationsProvider, the module-wide inbound alerting listener: it
 * belongs here rather than on the inbox page so an operator working on
 * campaigns, contacts or settings still hears about a new customer message.
 *
 * The section's pages scroll smoothly like every other page (Lenis, in
 * components/common/SmoothScroll.tsx). Until 17 Nov 2026 this wrapper carried
 * `data-lenis-prevent`, from when Lenis took every wheel event for the page and
 * the inbox's panels and the tables scrolled only by dragging their scrollbars.
 * Lenis has left boxes that scroll on their own to the browser since 12 Nov 2026
 * (`allowNestedScroll`), so the marker only switched smooth scrolling off for
 * every WhatsApp page.
 */
export default function WhatsappSectionLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <WaNotificationsProvider />
      {children}
    </>
  );
}
