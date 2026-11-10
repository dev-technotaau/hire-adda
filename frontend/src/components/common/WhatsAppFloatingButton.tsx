import BrandIcon from '@/components/common/BrandIcon';
import WhatsAppMobileFab from '@/components/common/WhatsAppMobileFab';
import Tooltip from '@/components/ui/Tooltip';

/**
 * Sitewide floating WhatsApp button.
 *
 * Sits directly above `BackToTop` in the bottom-right stack and is
 * deliberately the same 44×44 (`h-11 w-11`) size, so the two read as one
 * control column. The only behavioural difference is visibility:
 * BackToTop fades in past 400px of scroll, this one is always visible.
 *
 * Positioning: BackToTop is `bottom-6` (1.5rem) and 2.75rem tall, so it
 * occupies 1.5rem→4.25rem from the bottom. `bottom-20` (5rem) leaves a
 * 0.75rem gap between them and keeps both clear of the viewport edge.
 *
 * Mounted in `PublicLayout`'s `PublicChrome` — NOT in the root layout
 * where BackToTop lives. That placement is what scopes it to public
 * marketing pages: `InAppChrome` (the dashboard-chrome swap that
 * PublicLayout performs for logged-in candidates/employers on /pricing,
 * /vendors and company-detail routes) never renders it, and neither does
 * DashboardLayout.
 *
 * Not a client component: the link below is static external markup with no
 * state. `Tooltip` carries its own `'use client'`, and so does the mobile
 * variant, so those boundaries start inside them.
 *
 * THE LINK IS `md:` AND UP ONLY. Below md the bottom-left
 * `WhatsAppChannelCta` drawer overlaps BackToTop — it clamps to
 * `calc(100vw - 3rem)`, which on a 390px screen runs right under the
 * up-arrow — so phones get `WhatsAppMobileFab` instead, which folds the
 * drawer into this same corner as a menu offering both the channel and the
 * chat. The two are mutually exclusive (`hidden md:flex` here, `md:hidden`
 * there), so exactly one WhatsApp control exists at every width, and tablet
 * and desktop render exactly as they did before. The channel menu shows only
 * where the channel invite belongs (whatsapp-channel.ts, 9 Nov 2026); on every
 * other page the phone control is a plain chat link, like this one.
 */

/** Same destination as the contact page's WhatsApp card used to point at. */
const WHATSAPP_URL = 'https://wa.me/918054050551';

export default function WhatsAppFloatingButton() {
  return (
    <>
      <Tooltip content="Chat with us on WhatsApp">
        <a
          href={WHATSAPP_URL}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Chat with us on WhatsApp"
          // `#25D366` is WhatsApp's official brand green — the same value
          // BrandIcon's BRAND_COLOURS registry holds for this slug. Hard-coded
          // rather than themed: a brand button that changes colour with our
          // palette stops being recognisable as WhatsApp.
          className="fab-right fab-bottom-2 fixed z-50 hidden h-11 w-11 items-center justify-center rounded-full bg-[#25D366] shadow-lg transition-transform duration-200 hover:scale-105 focus-visible:ring-2 focus-visible:ring-[#25D366]/50 focus-visible:ring-offset-2 focus-visible:outline-none motion-reduce:transition-none motion-reduce:hover:scale-100 md:flex"
        >
          <BrandIcon name="whatsapp" className="h-5.5 w-5.5 text-white" />
        </a>
      </Tooltip>

      <WhatsAppMobileFab />
    </>
  );
}
