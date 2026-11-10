'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { MessageCircle, Radio, X } from 'lucide-react';
import BrandIcon from '@/components/common/BrandIcon';
import { showsWhatsAppChannel } from '@/components/common/whatsapp-channel';
import { cn } from '@/lib/utils';

/**
 * WhatsAppMobileFab — the MOBILE-ONLY (`< md`) WhatsApp control.
 *
 * WHY THIS EXISTS AT ALL
 * On phones the bottom-left `WhatsAppChannelCta` drawer is 19.5rem wide and
 * clamps to `calc(100vw - 3rem)`, so on a 390px screen it runs to x=366 while
 * BackToTop sits at x=322..366 — the two literally overlap and the up-arrow
 * lands on top of the drawer. Rather than shrink the drawer, the whole thing
 * folds into the floating button that is already in that corner: one control
 * column instead of two widgets fighting over the same 44px.
 *
 * SO, BELOW `md`:
 *   · `WhatsAppChannelCta` is hidden (`hidden md:block` on its root).
 *   · The floating button stops being a bare link to the chat and becomes a
 *     menu offering BOTH destinations — join the channel, or chat.
 *   · The drawer's "look at me" moment survives as a pill that slides out of
 *     the button's LEFT side after 5s and retracts 5s later.
 *
 * WHERE (owner decision, 9 Nov 2026; whatsapp-channel.ts)
 *   The menu and the teaser are the channel invite, so they show only where
 *   it belongs: the candidate sign-in and registration pages and the public
 *   candidate pricing page. Everywhere else this is a plain link to chat with
 *   us, the same as the desktop button (WhatsAppFloatingButton).
 *
 * AT `md` AND ABOVE NOTHING HERE RENDERS. The desktop/tablet experience —
 * the bottom-left drawer plus a direct-link floating button — is byte-for-byte
 * what it always was; see WhatsAppFloatingButton.
 *
 * WHY THE MODULE-LEVEL `teaserPlayed` FLAG
 * Same reasoning as `introPlayed` in WhatsAppChannelCta, and deliberately
 * consistent with it: the teaser must play once per page LOAD. This component
 * lives in PublicLayout, so it survives client navigation between marketing
 * pages but unmounts on any dashboard/auth route — a module-scoped flag rides
 * through that unmount and still resets on a real reload. It is only ever
 * written from a timer on the client, and its initial value is identical on
 * server and client, so first paint hydrates cleanly.
 */
let teaserPlayed = false;

/** Direct chat. Same number the desktop floating button uses. */
const WHATSAPP_URL = 'https://wa.me/918054050551';
/** Broadcast channel. Same URL the desktop drawer's CTA points at. */
const CHANNEL_URL = 'https://whatsapp.com/channel/0029Vb7CVhWLdQebO4oa5G2G';

/** Idle before the teaser pill slides out, then how long it stays. */
const TEASER_DELAY_MS = 5_000;
const TEASER_VISIBLE_MS = 5_000;

function ChannelFab() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [teasing, setTeasing] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  /* Teaser: out at 5s, back in at 10s. Both timers are cleared on unmount, and
     the flag is set as soon as the sequence starts so a route change mid-teaser
     cannot restart it. */
  useEffect(() => {
    if (teaserPlayed) return;
    // Both timers are scheduled up front rather than nesting the second inside
    // the first, so a single cleanup can cancel either one — a nested timer
    // would outlive unmount and fire against a dead component.
    const show = window.setTimeout(() => {
      teaserPlayed = true;
      setTeasing(true);
    }, TEASER_DELAY_MS);
    const hide = window.setTimeout(() => setTeasing(false), TEASER_DELAY_MS + TEASER_VISIBLE_MS);
    return () => {
      window.clearTimeout(show);
      window.clearTimeout(hide);
    };
  }, []);

  // Close on navigation. `queueMicrotask` matches Header's mobile-menu closer —
  // setting state synchronously in this effect trips react-hooks/set-state-in-effect.
  useEffect(() => {
    queueMicrotask(() => setOpen(false));
  }, [pathname]);

  // Escape + outside tap. Only wired while open, so there is no idle listener
  // on every public page.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  const toggle = useCallback(() => {
    setTeasing(false); // opening the menu supersedes the nudge
    setOpen((v) => !v);
  }, []);

  return (
    <div
      ref={rootRef}
      /* Same corner and inset as the desktop button (`fab-right fab-bottom-2`,
         1.5rem in and 5rem up), so it continues to stack 0.75rem above
         BackToTop's `fab-bottom`; both rise together above a bar along the
         bottom and the home indicator. `md:hidden` is what keeps tablet and
         desktop on the original control. */
      className="fab-right fab-bottom-2 fixed z-50 md:hidden print:hidden"
    >
      {/* ── Menu. Anchored bottom-right so it grows UP and LEFT, away from
             both viewport edges — it can never push the document wider. ── */}
      <div
        id="wa-fab-menu"
        role="menu"
        aria-label="WhatsApp options"
        aria-hidden={!open}
        className={cn(
          'absolute right-0 bottom-full mb-3 w-60 origin-bottom-right overflow-hidden rounded-2xl bg-white shadow-[0_12px_40px_-8px_rgba(15,23,42,0.35)] ring-1 ring-[#cbe9d7] transition-all duration-200 ease-out motion-reduce:transition-none',
          open
            ? 'pointer-events-auto scale-100 opacity-100'
            : 'pointer-events-none scale-95 opacity-0',
        )}
      >
        <p className="border-b border-[#dcf0e5] bg-gradient-to-r from-[#f2fbf6] to-white px-4 py-2.5 text-[11px] font-bold tracking-wide text-[#0b4a3f] uppercase">
          Hire Adda on WhatsApp
        </p>

        <a
          href={CHANNEL_URL}
          target="_blank"
          rel="noopener noreferrer"
          role="menuitem"
          tabIndex={open ? 0 : -1}
          onClick={() => setOpen(false)}
          className="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-[#f2fbf6] focus-visible:bg-[#f2fbf6] focus-visible:outline-none"
        >
          <span className="mt-0.5 flex h-8 w-8 flex-none items-center justify-center rounded-full bg-[#25D366]">
            <Radio className="h-4 w-4 text-white" aria-hidden="true" />
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-bold text-[var(--text)]">
              Join WhatsApp Channel
            </span>
            <span className="mt-0.5 block text-xs leading-snug text-[var(--text-secondary)]">
              Fresh jobs the moment they go live
            </span>
          </span>
        </a>

        <a
          href={WHATSAPP_URL}
          target="_blank"
          rel="noopener noreferrer"
          role="menuitem"
          tabIndex={open ? 0 : -1}
          onClick={() => setOpen(false)}
          className="flex items-start gap-3 border-t border-[#eef6f1] px-4 py-3 transition-colors hover:bg-[#f2fbf6] focus-visible:bg-[#f2fbf6] focus-visible:outline-none"
        >
          <span className="mt-0.5 flex h-8 w-8 flex-none items-center justify-center rounded-full bg-[#128C7E]">
            <MessageCircle className="h-4 w-4 text-white" aria-hidden="true" />
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-bold text-[var(--text)]">Chat on WhatsApp</span>
            <span className="mt-0.5 block text-xs leading-snug text-[var(--text-secondary)]">
              Talk to our team directly
            </span>
          </span>
        </a>
      </div>

      {/* ── Teaser pill. Slides out of the button's LEFT edge, vertically
             centred on it, and is purely additive — the button never moves.
             `right-full` + `mr-3` anchors it to the button rather than the
             viewport, so it cannot widen the document; `max-w` keeps it inside
             even on a 320px screen. Hidden from AT entirely: it is a duplicate
             of the menu's first item, which is always reachable. ── */}
      <a
        href={CHANNEL_URL}
        target="_blank"
        rel="noopener noreferrer"
        aria-hidden="true"
        tabIndex={-1}
        className={cn(
          'absolute top-1/2 right-full mr-3 flex max-w-[calc(100vw-7rem)] -translate-y-1/2 items-center gap-2 rounded-full bg-white py-2 pr-3.5 pl-2 whitespace-nowrap shadow-[0_6px_20px_-4px_rgba(15,23,42,0.3)] ring-1 ring-[#cbe9d7] transition-all duration-300 ease-out motion-reduce:transition-none',
          teasing && !open
            ? 'pointer-events-auto translate-x-0 opacity-100'
            : 'pointer-events-none translate-x-3 opacity-0',
        )}
      >
        <span className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-[#25D366]">
          <BrandIcon name="whatsapp" size={14} className="text-white" title="WhatsApp" />
        </span>
        <span className="truncate text-xs font-bold text-[#0b4a3f]">Join WhatsApp Channel</span>
      </a>

      {/* ── The button itself. Same 44x44 green disc as the desktop link, so the
             control column looks identical; only the behaviour differs. ── */}
      <button
        type="button"
        onClick={toggle}
        aria-label={open ? 'Close WhatsApp options' : 'WhatsApp options'}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls="wa-fab-menu"
        className="flex h-11 w-11 items-center justify-center rounded-full bg-[#25D366] shadow-lg transition-transform duration-200 focus-visible:ring-2 focus-visible:ring-[#25D366]/50 focus-visible:ring-offset-2 focus-visible:outline-none active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100"
      >
        {open ? (
          <X className="h-5 w-5 text-white" aria-hidden="true" />
        ) : (
          <BrandIcon name="whatsapp" className="h-5.5 w-5.5 text-white" />
        )}
      </button>
    </div>
  );
}

/**
 * Below md, off the channel invite's pages: the same green disc as the desktop
 * button, in the same corner, linking straight to the chat.
 */
function ChatLink() {
  return (
    <a
      href={WHATSAPP_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Chat with us on WhatsApp"
      className="fab-right fab-bottom-2 fixed z-50 flex h-11 w-11 items-center justify-center rounded-full bg-[#25D366] shadow-lg transition-transform duration-200 focus-visible:ring-2 focus-visible:ring-[#25D366]/50 focus-visible:ring-offset-2 focus-visible:outline-none active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100 md:hidden print:hidden"
    >
      <BrandIcon name="whatsapp" className="h-5.5 w-5.5 text-white" />
    </a>
  );
}

/**
 * The phone control: the channel menu where the invite belongs, a chat link
 * everywhere else. Only ever mounted in PublicLayout's public chrome and the
 * sign-in shells (WhatsAppFloatingButton), so the public chrome is on screen
 * wherever this renders.
 */
export default function WhatsAppMobileFab() {
  const pathname = usePathname();
  return showsWhatsAppChannel(pathname, true) ? <ChannelFab /> : <ChatLink />;
}
