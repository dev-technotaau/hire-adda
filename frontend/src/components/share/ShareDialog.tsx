'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Copy, Mail, MoreHorizontal, X, type LucideIcon } from 'lucide-react';
import BrandIcon, { type BrandIconName } from '@/components/common/BrandIcon';
import { lockPageScroll } from '@/lib/scroll-lock';
import { cn } from '@/lib/utils';

/**
 * The share dialog's layout, for jobs (components/jobs/JobShareDialog) and
 * community posts (components/community/PostShareDialog). Each makes its own
 * links and counts its own shares.
 *
 * Above everything a page can open, the map included; Escape closes only it,
 * not a dialog underneath (the job alerts' matches); never counted as
 * opening a search result (data-result-ignore).
 */

export type ShareChannel =
  | 'WHATSAPP'
  | 'LINKEDIN'
  | 'X'
  | 'FACEBOOK'
  | 'TELEGRAM'
  | 'EMAIL'
  | 'COPY_LINK'
  | 'NATIVE';

type Option = {
  channel: ShareChannel;
  label: string;
} & ({ brand: BrandIconName; icon?: never } | { icon: LucideIcon; brand?: never });

const OPTIONS: Option[] = [
  { channel: 'WHATSAPP', label: 'WhatsApp', brand: 'whatsapp' },
  { channel: 'LINKEDIN', label: 'LinkedIn', brand: 'linkedin' },
  { channel: 'X', label: 'X', brand: 'x' },
  { channel: 'FACEBOOK', label: 'Facebook', brand: 'facebook' },
  { channel: 'TELEGRAM', label: 'Telegram', brand: 'telegram' },
  { channel: 'EMAIL', label: 'Email', icon: Mail },
  { channel: 'COPY_LINK', label: 'Copy link', icon: Copy },
];
const MORE: Option = { channel: 'NATIVE', label: 'More', icon: MoreHorizontal };

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

interface ShareDialogProps {
  open: boolean;
  title: string;
  /** What's being shared, under the title */
  about: ReactNode;
  /** Offer the phone's own share sheet too */
  sheet: boolean;
  note: string;
  /** The link has been copied: Copy link shows a tick */
  copied?: boolean;
  onPick: (channel: ShareChannel) => void;
  /** Escape, the backdrop and the close button. Keep it the same between renders. */
  onClose: () => void;
}

export default function ShareDialog({
  open,
  title,
  about,
  sheet,
  note,
  copied = false,
  onPick,
  onClose,
}: ShareDialogProps) {
  const id = useId();
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const returnFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // Before any other dialog's handler: only this one closes
        e.stopPropagation();
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const items = dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE);
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    // Counted, so another dialog's hold on the page outlasts this one (lib/scroll-lock.ts)
    const unlockScroll = lockPageScroll();
    const frame = requestAnimationFrame(() =>
      dialogRef.current
        ?.querySelector<HTMLElement>('[data-share-first]')
        ?.focus({ preventScroll: true }),
    );
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKey, true);
      unlockScroll();
      returnFocus?.focus?.({ preventScroll: true });
    };
  }, [open, onClose]);

  if (typeof document === 'undefined') return null;

  const options = sheet ? [...OPTIONS, MORE] : OPTIONS;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div
          className="overlay-safe fixed inset-0 z-[1100] flex items-center justify-center"
          data-result-ignore
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="absolute inset-0 bg-black/50"
            onClick={onClose}
            aria-hidden="true"
          />
          <motion.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${id}-title`}
            aria-describedby={`${id}-about`}
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.15, ease: [0.4, 0, 0.2, 1] }}
            className="relative flex max-h-full w-full max-w-md flex-col overflow-y-auto rounded-xl bg-white p-4 shadow-[var(--shadow-xl)] sm:p-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 id={`${id}-title`} className="text-lg font-semibold text-[var(--text)]">
                  {title}
                </h2>
                <div id={`${id}-about`} className="mt-0.5 min-w-0">
                  {about}
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="shrink-0 rounded-lg p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2 min-[360px]:grid-cols-4">
              {options.map((o, i) => {
                const done = copied && o.channel === 'COPY_LINK';
                const Icon = done ? Check : o.icon;
                return (
                  <button
                    key={o.channel}
                    type="button"
                    onClick={() => onPick(o.channel)}
                    {...(i === 0 ? { 'data-share-first': '' } : {})}
                    className="group focus-visible:ring-primary/40 flex min-w-0 flex-col items-center gap-1.5 rounded-lg px-1 py-2 text-[var(--text-secondary)] transition-colors outline-none hover:bg-[var(--bg-secondary)] focus-visible:ring-2"
                  >
                    <span
                      className={cn(
                        'flex h-11 w-11 items-center justify-center rounded-full transition-colors',
                        done
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-[var(--bg-tertiary)] group-hover:bg-white',
                      )}
                    >
                      {o.brand ? (
                        <BrandIcon name={o.brand} brandColor className="h-5 w-5" />
                      ) : Icon ? (
                        <Icon
                          key={done ? 'done' : 'icon'}
                          className={cn('h-5 w-5', done && 'community-pop')}
                          aria-hidden
                        />
                      ) : null}
                    </span>
                    <span className="w-full truncate text-center text-xs">
                      {done ? 'Copied' : o.label}
                    </span>
                  </button>
                );
              })}
            </div>

            <p className="mt-3 text-[11px] leading-snug text-[var(--text-muted)]">{note}</p>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
