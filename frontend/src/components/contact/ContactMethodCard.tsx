'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowUpRight, Check, Copy, type Mail } from 'lucide-react';
import BrandIcon, { type BrandIconName } from '@/components/common/BrandIcon';
import { showToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';
import Tooltip from '@/components/ui/Tooltip';

/**
 * ContactMethodCard — one card in the Contact page's "how to reach us" rail.
 *
 * WHAT WAS WRONG WITH THE FLAT VERSION. The cards were not merely undecorated,
 * they were TELLING A LIE. All four rendered their detail line in
 * `text-primary` — the site's universal "this is a link" colour — but only one
 * of the four (Call Us) actually had an `href`. Email, Visit and Office Hours
 * looked clickable, invited a click, and did nothing. A false affordance is
 * worse than a plain one, and it is the real reason the rail reads as dead.
 * On top of that: no hover state anywhere, no focus state, and the only hit
 * target was a short run of text rather than the card.
 *
 * THE FIX IS AFFORDANCE-FIRST, NOT DECORATION-FIRST.
 *   1. Every card that CAN act now does, and the whole card is the target
 *      (stretched link, below) rather than a few words of text.
 *   2. The value people actually want off a contact card — the address itself
 *      — is one tap away via a copy control sitting right beside it.
 *   3. Cards are no longer all the same KIND. Three are actions and one is
 *      status, so they are styled as two different things: actions lift, tint
 *      their border, invert their icon tile and carry an arrow; the status card
 *      stays deliberately calm and instead carries the one thing none of the
 *      others can — live state.
 *
 * THE STRETCHED-LINK PATTERN. The card is `relative`; the primary link is an
 * absolutely-positioned overlay covering it at `z-0`, and the copy button sits
 * at `z-10` above that. This is the only way to get "whole card is clickable"
 * plus a second control without nesting a <button> inside an <a>, which is
 * invalid HTML and breaks keyboard and screen-reader behaviour. The known cost
 * is that the overlay blocks text selection — which is exactly why the copy
 * control exists, so nothing is actually lost.
 *
 * DEGRADES TO THE OLD CARD. Every added field is optional. A card with no
 * `href`, no `copyValue` and no `live` renders as the plain card always did.
 */

/** Business hours, matching the copy shown on the Office Hours card. */
const IST = 'Asia/Kolkata';
const OPEN_HOUR = 9;
const CLOSE_HOUR = 18;

export interface ContactMethod {
  icon?: typeof Mail;
  /** Brand-icon slug (e.g. 'whatsapp') — takes precedence over `icon`. */
  brand?: BrandIconName;
  title: string;
  detail: string;
  description: string;
  href?: string;
  /**
   * Text placed on the clipboard by the copy control. Omit for cards where
   * there is nothing worth copying.
   */
  copyValue?: string;
  /**
   * What activating the card does, e.g. "Get directions". Announced to screen
   * readers on the overlay link — the arrow glyph alone says nothing.
   */
  actionLabel?: string;
  /** Opt in to the live open/closed badge. Only the Office Hours card uses it. */
  live?: boolean;
}

/**
 * Are we inside business hours in India, right now?
 *
 * `null` means "cannot say" — during SSR, and in any runtime whose ICU data
 * lacks the zone. The caller renders no badge at all in that case, which is the
 * whole point: a contact card that confidently says "Open now" at 3am because
 * it fell back to the visitor's own clock is worse than one that says nothing.
 *
 * Deliberately reads the zone rather than the visitor's locale — the office is
 * in Chandigarh regardless of where the reader is sitting.
 */
function readOfficeOpen(): boolean | null {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: IST,
      weekday: 'short',
      hour: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date());
    const weekday = parts.find((p) => p.type === 'weekday')?.value;
    const hour = Number(parts.find((p) => p.type === 'hour')?.value);
    if (!weekday || !Number.isFinite(hour)) return null;
    const weekend = weekday === 'Sat' || weekday === 'Sun';
    return !weekend && hour >= OPEN_HOUR && hour < CLOSE_HOUR;
  } catch {
    return null;
  }
}

/**
 * `useSyncExternalStore` rather than useState + useEffect: it is this repo's
 * blessed way to read a live external source (see TestimonialCarousel), it
 * gives an explicit server snapshot so SSR and first client render agree, and
 * it avoids setState-inside-an-effect, which this project's lint config
 * rejects outright. Re-reads once a minute so the badge cannot go stale while
 * someone sits on the page across 9:00 or 18:00. The snapshot is a primitive,
 * so React's Object.is check makes an unchanged minute a no-op.
 */
function useOfficeOpen(): boolean | null {
  const subscribe = useCallback((onChange: () => void) => {
    const id = window.setInterval(onChange, 60_000);
    return () => window.clearInterval(id);
  }, []);
  return useSyncExternalStore(subscribe, readOfficeOpen, () => null);
}

export default function ContactMethodCard({
  icon: Icon,
  brand,
  title,
  detail,
  description,
  href,
  copyValue,
  actionLabel,
  live,
}: ContactMethod) {
  const [copied, setCopied] = useState(false);
  const resetRef = useRef<number | undefined>(undefined);
  const officeOpen = useOfficeOpen();

  // Only cleanup — nothing is scheduled on mount, so this never fights the
  // set-state-in-effect rule.
  useEffect(() => () => window.clearTimeout(resetRef.current), []);

  const onCopy = useCallback(async () => {
    if (!copyValue) return;
    try {
      await navigator.clipboard.writeText(copyValue);
      setCopied(true);
      window.clearTimeout(resetRef.current);
      resetRef.current = window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard is blocked on insecure origins and by some mobile browsers.
      // Say so rather than showing a tick for something that did not happen.
      showToast.error('Could not copy', 'Please select and copy manually');
    }
  }, [copyValue]);

  const actionable = Boolean(href);

  return (
    <div
      className={cn(
        // On a phone the padding, the gap and the arrow (moved to the corner)
        // give their room to the address, so it stays whole
        'group relative rounded-xl border border-[var(--border)] bg-white p-4 transition-all duration-200 motion-reduce:transition-none sm:p-6',
        // Focus-WITHIN, not focus: the thing that actually receives focus is the
        // overlay link, so the ring has to be drawn by the card around it.
        'focus-within:ring-primary/40 focus-within:border-primary/40 focus-within:ring-2',
        actionable &&
          'hover:border-primary/40 hover:shadow-primary/5 cursor-pointer hover:-translate-y-0.5 hover:shadow-lg motion-reduce:hover:translate-y-0',
      )}
    >
      <div className="flex items-start gap-3 sm:gap-4">
        <div
          className={cn(
            'bg-primary-light text-primary flex h-11 w-11 shrink-0 items-center justify-center rounded-lg transition-colors duration-200 motion-reduce:transition-none',
            actionable && 'group-hover:bg-primary group-hover:text-white',
          )}
        >
          {brand ? (
            <BrandIcon name={brand} className="h-5 w-5" title={title} />
          ) : (
            Icon && <Icon className="h-5 w-5" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <h3 className={cn('font-semibold text-[var(--text)]', actionable && 'max-sm:pr-6')}>
            {title}
          </h3>

          {/* Wraps on the narrowest phones: the Copy button drops under the
              address rather than splitting it */}
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <span
              className={cn(
                // min-w-0 + anywhere: an address longer than the whole row
                // still breaks instead of widening the card (and the stacked
                // page column with it) past the screen
                'text-primary min-w-0 font-medium wrap-anywhere',
                actionable && 'group-hover:underline',
              )}
            >
              {detail}
            </span>

            {copyValue && (
              /* z-10 lifts it above the stretched link, so this stays a real
                 button rather than a dead patch of the card's link. Visible at
                 60% rather than hover-revealed: on touch there is no hover, and
                 a control that only exists on hover does not exist on a phone. */
              <Tooltip content={copied ? 'Copied' : 'Copy'} inline>
                <button
                  type="button"
                  onClick={onCopy}
                  aria-label={copied ? `${title} copied` : `Copy ${detail}`}
                  className="hover:bg-primary-light text-primary relative z-10 -my-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md opacity-60 transition-all group-hover:opacity-100 hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-[var(--primary)]/40 focus-visible:outline-none motion-reduce:transition-none"
                >
                  {copied ? (
                    <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Copy className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </Tooltip>
            )}
          </div>

          <p className="mt-0.5 text-sm text-[var(--text-muted)]">{description}</p>

          {/* Live status — the one thing the non-actionable card can do that no
              other card can, which is why it earns its place in the rail rather
              than repeating the hours already printed on the Call Us card.
              Rendered only once we actually know; see readOfficeOpen. */}
          {live && officeOpen !== null && (
            <span
              className={cn(
                'mt-2.5 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold',
                officeOpen ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600',
              )}
            >
              <span className="relative flex h-2 w-2">
                {officeOpen && (
                  <span
                    aria-hidden="true"
                    className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75 motion-reduce:hidden"
                  />
                )}
                <span
                  className={cn(
                    'relative inline-flex h-2 w-2 rounded-full',
                    officeOpen ? 'bg-emerald-500' : 'bg-slate-400',
                  )}
                />
              </span>
              {officeOpen ? 'Open now' : 'Closed right now'}
            </span>
          )}
        </div>

        {actionable && (
          <ArrowUpRight
            aria-hidden="true"
            className="text-primary mt-0.5 h-5 w-5 shrink-0 opacity-40 transition-all duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100 motion-reduce:transition-none motion-reduce:group-hover:translate-x-0 motion-reduce:group-hover:translate-y-0 max-sm:absolute max-sm:top-4 max-sm:right-4 max-sm:mt-0"
          />
        )}
      </div>

      {/* The stretched link. Last in the DOM and explicitly z-0 so it sits over
          the static text (making the whole card the hit target) but under the
          copy button at z-10. The label carries the ACTION, because "arrow
          up-right" announces nothing useful. */}
      {href && (
        <a
          href={href}
          target={href.startsWith('http') ? '_blank' : undefined}
          rel={href.startsWith('http') ? 'noopener noreferrer' : undefined}
          className="absolute inset-0 z-0 rounded-xl focus:outline-none"
        >
          <span className="sr-only">{actionLabel ?? `${title}: ${detail}`}</span>
        </a>
      )}
    </div>
  );
}
